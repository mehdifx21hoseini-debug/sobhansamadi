import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureBroadcastSchema,saveDraft,confirmBroadcast,drainBroadcast,getBroadcast,changeBroadcast,remaining} from '../src/broadcast/store.js';
import {broadcastInput,broadcastCallback,broadcastCommand} from '../src/broadcast/admin.js';
let calls,answer,members;
const owner='6923823275';
function environment(users=[11,12,13]) {
  const raw=new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE user_state (telegram_user_id TEXT PRIMARY KEY, blocked_at TEXT); CREATE TABLE bot_config (key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);');
  for(const id of users)raw.prepare('INSERT INTO user_state VALUES (?,NULL)').run(String(id));
  const DB={raw,prepare(sql){let args=[];return{bind(...a){args=a;return this},async first(){return raw.prepare(sql).get(...args)||null},async all(){return{results:raw.prepare(sql).all(...args)}},async run(){return{meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}}}},batch:async statements=>{
    raw.exec('BEGIN');try{const r=[];for(const x of statements)r.push(await x.run());raw.exec('COMMIT');return r;}catch(e){raw.exec('ROLLBACK');throw e;}
  }};
  return {DB,BOT_TOKEN:'123456:test'};
}
const response=(x,status=200)=>new Response(JSON.stringify(x),{status});
beforeEach(()=>{
  calls=[];answer=null;members=new Map();
  globalThis.fetch=async(url,init={})=>{
    const method=String(url).split('/').pop();const b=JSON.parse(init.body||'{}');calls.push({method,body:b});
    if(method==='getChatMember')return response({ok:true,result:{status:members.get(String(b.user_id))||'member'}});
    if(method==='forwardMessage'&&answer)return answer(b);
    return response({ok:true,result:{message_id:42}});
  };
});
const forwarded=()=>calls.filter(x=>x.method==='forwardMessage');
async function running(env){const d=await saveDraft(env,owner,{from_chat_id:'-100123',message_id:1848});await confirmBroadcast(env,d.id,owner);return d;}
function ctx(env,id=owner){const replies=[];return{env,from:{id:Number(id)},chat:{id:Number(id),type:'private'},replies,reply:async(...args)=>replies.push(args),answerCallbackQuery:async()=>{},editMessageReplyMarkup:async()=>{},api:{getMe:async()=>({id:99}),getChat:async()=>({id:-100123,type:'channel'}),getChatMember:async()=>({status:'administrator'}),forwardMessage:async(...args)=>{replies.push(['preview',...args]);return{message_id:7}}}};}
await test('draft never sends; only owner confirmation snapshots recipients once',async()=>{
  const env=environment();const j=await saveDraft(env,owner,{from_chat_id:'@channel',message_id:1});
  assert.equal((await drainBroadcast(env)).idle,true);assert.equal(forwarded().length,0);
  assert.equal((await confirmBroadcast(env,j.id,'9')).started,false);
  assert.equal((await confirmBroadcast(env,j.id,owner)).started,true);
  env.DB.raw.prepare('INSERT INTO user_state VALUES (?,NULL)').run('99');
  assert.equal((await confirmBroadcast(env,j.id,owner)).started,false);
  assert.equal((await getBroadcast(env,j.id)).total,3);
});
await test('one active campaign; running and paused jobs cannot be displaced',async()=>{
  const env=environment();const a=await running(env),b=await saveDraft(env,owner,{from_chat_id:'@x',message_id:2});
  assert.equal((await confirmBroadcast(env,b.id,owner)).started,false);
  await changeBroadcast(env,a.id,owner,'pause');assert.equal((await confirmBroadcast(env,b.id,owner)).started,false);
  await changeBroadcast(env,a.id,owner,'cancel');assert.equal((await confirmBroadcast(env,b.id,owner)).started,true);
});
await test('forwards original source, skips leavers and blocked users, records real results',async()=>{
  const env=environment([11,12,13,14]);members.set('12','left');
  answer=b=>response(b.chat_id==='13'?{ok:false,error_code:403,description:'bot was blocked'}:{ok:true,result:{message_id:55}});
  const j=await running(env);const r=await drainBroadcast(env,{paceMs:0});assert.equal(r.done,true);
  const report=await getBroadcast(env,j.id);assert.equal(report.sent,2);assert.equal(report.blocked,1);assert.equal(report.skipped,1);assert.equal(remaining(report),0);
  assert.equal(forwarded().length,3);assert.ok(forwarded().every(x=>x.body.from_chat_id==='-100123'&&x.body.message_id===1848));
  await drainBroadcast(env,{paceMs:0});assert.equal(forwarded().length,3);
});
await test('429 persists global cooldown, retries only unsent recipient, never spins',async()=>{
  const env=environment([11]);const j=await running(env);answer=()=>response({ok:false,error_code:429,parameters:{retry_after:60}},429);
  await drainBroadcast(env,{paceMs:0});assert.equal((await getBroadcast(env,j.id)).sent,0);
  const r=await drainBroadcast(env,{paceMs:0});assert.ok(r.retry_after>=59);assert.equal(forwarded().length,1);
  env.DB.raw.exec('UPDATE telegram_broadcasts SET cooldown_until=0;DELETE FROM bot_config WHERE key="econ_telegram_cooldown_until";'.replace('key="econ_telegram_cooldown_until"',"key='econ_telegram_cooldown_until'"));
  answer=null;assert.equal((await drainBroadcast(env,{paceMs:0})).done,true);assert.equal((await getBroadcast(env,j.id)).sent,1);
});
await test('ambiguous network outcome is preserved without an automatic duplicate',async()=>{
  const env=environment([11]);const j=await running(env);answer=()=>{throw Error('timeout after Telegram accepted')};
  await drainBroadcast(env,{paceMs:0});answer=null;await drainBroadcast(env,{paceMs:0});
  assert.equal(forwarded().length,1);assert.equal((await getBroadcast(env,j.id)).uncertain,1);
});
await test('lease prevents competing drain; stale sending becomes uncertain',async()=>{
  const env=environment([11,12]);const j=await running(env);
  env.DB.raw.prepare('UPDATE telegram_broadcasts SET lease=?,lease_until=?').run('busy',Date.now()+50000);
  assert.equal((await drainBroadcast(env,{paceMs:0})).retry_after,3);assert.equal(forwarded().length,0);
  env.DB.raw.exec("UPDATE telegram_broadcasts SET lease_until=0;UPDATE telegram_broadcast_chunks SET payload=json_set(payload,'$[0].status','sending')");
  await drainBroadcast(env,{paceMs:0});const row=await getBroadcast(env,j.id);assert.equal(row.uncertain,1);assert.equal(row.sent,1);assert.equal(forwarded()[0].body.chat_id,'12');
});
await test('pause, resume, cancel and protected/deleted source leave pending recipients intact',async()=>{
  const env=environment();const j=await running(env);await changeBroadcast(env,j.id,owner,'pause');
  assert.equal((await drainBroadcast(env,{paceMs:0})).idle,true);await changeBroadcast(env,j.id,owner,'resume');
  answer=()=>response({ok:false,error_code:400,description:'message to forward not found'},400);
  assert.equal((await drainBroadcast(env,{paceMs:0})).paused,true);const row=await getBroadcast(env,j.id);assert.equal(row.status,'paused');assert.equal(remaining(row),3);
  await changeBroadcast(env,j.id,owner,'cancel');answer=null;await drainBroadcast(env,{paceMs:0});assert.equal(forwarded().length,1);
});
await test('Telegram admin flow previews a channel post and needs separate confirmation',async()=>{
  const env=environment();const c=ctx(env);await broadcastCommand(c);
  c.message={text:'https://t.me/sobhanforex/1848'};await broadcastInput(c,()=>assert.fail('must handle'));
  assert.ok(c.replies.some(r=>r[0]==='preview'));assert.equal((await drainBroadcast(env)).idle,true);
  const row=env.DB.raw.prepare('SELECT * FROM telegram_broadcasts').get();assert.equal(row.status,'draft');
  const stranger=ctx(env,'6929332443');stranger.callbackQuery={data:`BC:send:${row.id}`};await broadcastCallback(stranger,()=>{});
  assert.equal((await getBroadcast(env,row.id)).status,'draft');
});
await test('rejects non-channel, non-admin and album sources without creating a draft',async()=>{
  for(const scenario of ['group','not-admin','album']){
    const env=environment();const c=ctx(env);await broadcastCommand(c);c.message={text:'https://t.me/sobhanforex/1848'};
    if(scenario==='group')c.api.getChat=async()=>({id:-1,type:'supergroup'});
    if(scenario==='not-admin')c.api.getChatMember=async()=>({status:'member'});
    if(scenario==='album')c.message.media_group_id='album';
    await broadcastInput(c,()=>{});assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM telegram_broadcasts').get().n,0);
  }
});
await test('six-recipient drain fits query budget and partial chunk resumes without duplicates',async()=>{
  const env=environment(Array.from({length:31},(_,i)=>i+100));const j=await running(env);
  let queries=0;const prepare=env.DB.prepare;env.DB.prepare=(sql)=>{const st=prepare(sql);for(const method of ['run','first','all']){const original=st[method];st[method]=async function(...args){queries++;return original.apply(this,args);};}return st;};
  for(let i=0;i<8;i++){
    queries=0;const r=await drainBroadcast(env,{paceMs:0});assert.ok(queries<50,'queries='+queries);if(r.done)break;
  }
  assert.equal((await getBroadcast(env,j.id)).sent,31);assert.equal(forwarded().length,31);assert.equal(new Set(forwarded().map(x=>x.body.chat_id)).size,31);
});
await test('counter reconciliation survives a crash after delivery persisted but before accounting',async()=>{
  const env=environment([11,12]);const j=await running(env);
  env.DB.raw.exec("UPDATE telegram_broadcast_chunks SET payload=json_set(payload,'$[0].status','sent','$[0].message_id',55)");
  await drainBroadcast(env,{paceMs:0});const result=await getBroadcast(env,j.id);assert.equal(result.sent,2);assert.equal(forwarded().length,1);assert.equal(forwarded()[0].body.chat_id,'12');
});
await test('only confirmed callback schedules immediate background work; double click does not repeat',async()=>{
  const env=environment([11]);const c=ctx(env);const j=await saveDraft(env,owner,{from_chat_id:'@channel',message_id:1});
  c.callbackQuery={data:`BC:send:${j.id}`};const tasks=[];const {EXECUTION}=await import('../src/broadcast/adapter.js');c.update={[EXECUTION]:{waitUntil:p=>tasks.push(p)}};
  await broadcastCallback(c,()=>{});await Promise.all(tasks);await broadcastCallback(c,()=>{});
  assert.equal(forwarded().length,1);assert.equal((await getBroadcast(env,j.id)).sent,1);
});
await test('public callers cannot inspect or drain broadcast queue; authorized GET cannot send',async()=>{
  const {default:worker}=await import('../src/worker.js');const env=environment([11]);env.ADMIN_KEY='test-admin-key';const j=await running(env);
  for(const path of ['telegram-broadcast','telegram-broadcast-drain'])for(const method of ['GET','POST']){
    const r=await worker.fetch(new Request('https://bot.test/admin/'+path,{method}),env);assert.equal(r.status,401);
  }
  const status=await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast',{headers:{'x-admin-key':'test-admin-key'}}),env);
  assert.equal(status.status,200);assert.equal((await status.json()).pending,true);
  const r=await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast-drain',{headers:{'x-admin-key':'test-admin-key'}}),env);assert.equal(r.status,405);
  assert.equal(forwarded().length,0);assert.equal((await getBroadcast(env,j.id)).sent,0);
});
await test('Cloudflare adapter injects only its trusted execution context',async()=>{
  const {telegramAdapter,EXECUTION}=await import('../src/broadcast/adapter.js');const execution={waitUntil(){}};
  const a=telegramAdapter(new Request('https://test',{method:'POST',body:JSON.stringify({update_id:1,__executionContext:'forged'})}),execution);
  const update=await a.update;assert.equal(update[EXECUTION],execution);a.end();assert.equal((await a.handlerReturn).status,200);
});
