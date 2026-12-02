import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureBroadcastSchema,saveDraft,collectMessage,confirmBroadcast,drainBroadcast,getBroadcast,enableParallelBroadcast} from '../src/broadcast/store.js';
import {broadcastCommand} from '../src/broadcast/admin.js';
import {deliveryGate} from '../src/broadcast/parallel.js';
let calls,override,active,peak,queries;
const owner='6923823275',json=x=>new Response(JSON.stringify(x));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
beforeEach(()=>{
  calls=[];override=null;active=0;peak=0;queries=[];
  globalThis.fetch=async(url,init={})=>{
    const method=String(url).split('/').pop(),body=JSON.parse(init.body||'{}');calls.push({method,body});
    if(override){const result=await override(method,body);if(result)return result;}
    if(method==='getChatMember')return json({ok:true,result:{status:'member'}});
    if(method==='forwardMessages'){
      active++;peak=Math.max(peak,active);await wait(4);active--;
      return json({ok:true,result:body.message_ids.map((_,i)=>({message_id:100+i}))});
    }
    return json({ok:true,result:{message_id:100,type:'private'}});
  };
});
function env(count=4){
  const raw=new DatabaseSync(':memory:');raw.exec('CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,blocked_at TEXT);CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);');
  for(let i=0;i<count;i++)raw.prepare('INSERT INTO user_state VALUES (?,NULL)').run(String(10000+i));
  const DB={raw,prepare(sql){let args=[];return{bind(...a){args=a;return this},_run(){queries.push(sql);return{meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}},async run(){return this._run()},async first(){queries.push(sql);return raw.prepare(sql).get(...args)||null},async all(){queries.push(sql);return{results:raw.prepare(sql).all(...args)}}}},async batch(statements){raw.exec('BEGIN');try{const result=statements.map(s=>s._run());raw.exec('COMMIT');return result;}catch(e){raw.exec('ROLLBACK');throw e;}}};
  return{DB,BOT_TOKEN:'123456:unit'};
}
async function running(e,mixed=false){
  await broadcastCommand({env:e,from:{id:Number(owner)},chat:{id:Number(owner),type:'private'},reply:async()=>{}});let j;
  for(let i=0;i<3;i++)j=await collectMessage(e,owner,mixed&&i!==1?{text:'part'+i}:{from_chat_id:'-100123',message_id:i+1},i+1);
  await confirmBroadcast(e,j.id,owner,3);return j;
}
const delivered=()=>calls.filter(c=>c.method==='forwardMessages');
await test('two recipients overlap while serialized snapshots retain every outcome',async()=>{
  const e=env(4),j=await running(e);const result=await drainBroadcast(e,{concurrency:2,paceMs:0});
  assert.equal(peak,2);assert.equal(result.done,false);assert.equal(result.sent,3);assert.equal(result.messages_sent,9);
  const final=await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(final.done,true);assert.equal(final.sent,4);assert.equal(final.messages_sent,12);assert.equal(delivered().length,4);assert.equal(new Set(delivered().map(c=>c.body.chat_id)).size,4);
  const rows=JSON.parse(e.DB.raw.prepare('SELECT payload FROM telegram_broadcast_chunks').get().payload);assert.ok(rows.every(r=>r.status==='sent'&&r.parts.length===3&&r.parts.every(p=>p.status==='sent')));
});
await test('eight shards plus a legacy client never repeat historical or newly delivered recipients',async()=>{
  const e=env(192),j=await running(e);const first=e.DB.raw.prepare('SELECT * FROM telegram_broadcast_chunks WHERE chunk_no=0').get();const rows=JSON.parse(first.payload);
  for(const r of rows.slice(0,10)){r.status='sent';r.parts=[1,2,3].map(i=>({status:'sent',message_id:i}));}
  e.DB.raw.prepare('UPDATE telegram_broadcast_chunks SET payload=?,accounted=? WHERE chunk_no=0').run(JSON.stringify(rows),JSON.stringify({sent:10,messages_sent:30}));e.DB.raw.prepare('UPDATE telegram_broadcasts SET sent=10,messages_sent=30 WHERE id=?').run(j.id);
  for(let turn=0;turn<12;turn++){
    const results=await Promise.all([...Array.from({length:8},(_,shard)=>drainBroadcast(e,{shards:8,shard,concurrency:3,paceMs:0})),drainBroadcast(e,{paceMs:0})]);
    if((await getBroadcast(e,j.id)).status==='completed')break;
  }
  const result=await getBroadcast(e,j.id);assert.equal(result.sent,192);assert.equal(result.messages_sent,576);assert.equal(result.uncertain,0);
  assert.equal(delivered().length,182);assert.equal(new Set(delivered().map(c=>c.body.chat_id)).size,182);assert.ok(!delivered().some(c=>Number(c.body.chat_id)<10010));
});
await test('two requests for one shard cannot own the same chunk',async()=>{
  const e=env(4);await running(e);const results=await Promise.all([drainBroadcast(e,{concurrency:2,paceMs:0}),drainBroadcast(e,{concurrency:2,paceMs:0})]);
  assert.equal(delivered().length,3);assert.equal(new Set(delivered().map(c=>c.body.chat_id)).size,3);assert.ok(results.some(r=>r.retry_after===1));
  await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(delivered().length,4);assert.equal(new Set(delivered().map(c=>c.body.chat_id)).size,4);
});
await test('activation waits for old serial lease and does not reset an already active rate clock',async()=>{
  const e=env(),j=await running(e);e.DB.raw.prepare('UPDATE telegram_broadcasts SET fast_mode=0,lease_until=? WHERE id=?').run(Date.now()+10000,j.id);
  assert.equal((await enableParallelBroadcast(e)).enabled,false);assert.equal((await drainBroadcast(e,{paceMs:0})).handoff,true);assert.equal(delivered().length,0);
  e.DB.raw.exec('UPDATE telegram_broadcasts SET lease_until=0');assert.equal((await enableParallelBroadcast(e)).activated,true);
  e.DB.raw.exec("INSERT INTO bot_config(key,value) VALUES('telegram_delivery_next_at','9999999999999')");assert.equal((await enableParallelBroadcast(e)).activated,false);assert.equal(Number(e.DB.raw.prepare("SELECT value FROM bot_config WHERE key='telegram_delivery_next_at'").get().value),9999999999999);
});
await test('all workers reserve one atomic rate clock using full three-message cost',async()=>{
  const e=env(),j=await running(e),initial=Date.now()+120;e.DB.raw.prepare("INSERT INTO bot_config(key,value) VALUES('telegram_delivery_next_at',?)").run(String(initial));
  e.DB.raw.prepare('UPDATE telegram_broadcast_chunks SET lease=?,lease_until=?').run('slot-owner',Date.now()+10000);
  const result=await Promise.all(Array.from({length:4},()=>deliveryGate(e,{...j,lease:'slot-owner'},{chunk_no:0},3,10,{readConfig:async()=>0})));
  assert.ok(result.every(r=>r===null));assert.equal(Number(e.DB.raw.prepare("SELECT value FROM bot_config WHERE key='telegram_delivery_next_at'").get().value),initial+120);
});
await test('long flood wait wins over a shorter concurrent wait and pending users remain untouched',async()=>{
  const e=env(4),j=await running(e);let count=0,release;const barrier=new Promise(r=>{release=r});
  override=async(method,body)=>{
    if(method!=='forwardMessages')return null;
    count++;if(count===2)release();await barrier;await wait(body.chat_id==='10000'?1:4);
    return json({ok:false,error_code:429,parameters:{retry_after:body.chat_id==='10000'?30:5}});
  };
  const result=await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(result.sent,0);assert.ok(result.retry_after>=29);
  const job=await getBroadcast(e,j.id);assert.ok(job.cooldown_until>Date.now()+28000);assert.ok(Number(e.DB.raw.prepare("SELECT value FROM bot_config WHERE key='econ_telegram_cooldown_until'").get().value)>Date.now()+28000);
  const before=delivered().length;await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(delivered().length,before);
  assert.ok(JSON.parse(e.DB.raw.prepare('SELECT payload FROM telegram_broadcast_chunks').get().payload).every(r=>r.status==='pending'));
});
await test('pause while another operation waits for its slot prevents that delivery',async()=>{
  const e=env(3),j=await running(e);let first=true;
  override=async method=>{if(method==='forwardMessages'&&first){first=false;e.DB.raw.prepare("UPDATE telegram_broadcasts SET status='paused',reason='' WHERE id=?").run(j.id);}return null;};
  await drainBroadcast(e,{concurrency:2,paceMs:20});assert.equal(delivered().length,1);const job=await getBroadcast(e,j.id);assert.equal(job.status,'paused');assert.equal(job.sent,1);assert.equal(job.uncertain,0);
});
await test('nonmembers consume no send slot and never receive a grouped forward',async()=>{
  const e=env(2),j=await running(e);override=async(method,body)=>method==='getChatMember'&&body.user_id==='10001'?json({ok:true,result:{status:'left'}}):null;
  queries=[];await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(delivered().length,1);assert.equal((await getBroadcast(e,j.id)).skipped,1);assert.equal(queries.filter(q=>q.includes("VALUES('telegram_delivery_next_at'")).length,1);
});
await test('parallel grouped and mixed batches respect the cold-isolate D1 query ceiling',async()=>{
  for(const mixed of [false,true]){
    const e=env(4);await running(e,mixed);e.DB={...e.DB};queries=[];const result=await drainBroadcast(e,{concurrency:2,paceMs:0});
    assert.ok(queries.length<=50,`mixed=${mixed},queries=${queries.length}`);assert.equal(result.sent,mixed?1:3);
  }
});
await test('membership is checked again after a long reserved-slot wait',async()=>{
  const e=env(1),j=await running(e);e.DB.raw.prepare("INSERT INTO bot_config(key,value) VALUES('telegram_delivery_next_at',?)").run(String(Date.now()+300));let checks=0;
  override=async(method,body)=>method==='getChatMember'&&body.user_id==='10000'?json({ok:true,result:{status:++checks===1?'member':'left'}}):null;
  await drainBroadcast(e,{concurrency:2,paceMs:0});assert.equal(checks,2);assert.equal(delivered().length,0);assert.equal((await getBroadcast(e,j.id)).skipped,1);
});
await test('cold grouped batch with long slot waits still fits the D1 query ceiling',async()=>{
  const e=env(4);await running(e);e.DB={...e.DB};e.DB.raw.prepare("INSERT INTO bot_config(key,value) VALUES('telegram_delivery_next_at',?)").run(String(Date.now()+300));queries=[];
  const result=await drainBroadcast(e,{concurrency:2,paceMs:0});assert.ok(queries.length<=50,'queries='+queries.length);assert.equal(result.sent,3);
});
await test('operator activation is authenticated and cannot arm drafts or resume a manual pause',async()=>{
  const {default:worker}=await import('../src/worker.js');const e=env(1);e.ADMIN_KEY='test-admin';await ensureBroadcastSchema(e);
  for(const method of ['GET','POST'])assert.equal((await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast-fast-enable',{method}),e)).status,401);
  assert.equal((await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast-fast-enable',{headers:{'x-admin-key':'test-admin'}}),e)).status,405);
  const draft=await saveDraft(e,owner,{text:'not approved'});const r=await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast-fast-enable',{method:'POST',headers:{'x-admin-key':'test-admin'}}),e);assert.equal((await r.json()).enabled,false);assert.equal((await getBroadcast(e,draft.id)).status,'draft');assert.equal(delivered().length,0);
});
await test('production three-recipient wave overlaps and keeps its cold query budget',async()=>{
  const e=env(3);await running(e);e.DB={...e.DB};queries=[];
  const result=await drainBroadcast(e,{concurrency:3,paceMs:0});assert.equal(peak,3);assert.equal(result.sent,3);assert.equal(result.messages_sent,9);assert.ok(queries.length<=50,'queries='+queries.length);
});
