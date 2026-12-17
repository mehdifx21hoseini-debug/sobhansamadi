import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {OWNER_ID,OWNER_IDS} from '../src/owner.js';
import {writeConfig} from '../src/content/channel.js';
import {ensureCrmSchema} from '../src/crm/schema.js';
import {replyTicket} from '../src/crm/writes.js';
import {activateFollowup,followupStatus,sweepFollowup,acknowledgeFollowup,
  ensureFollowupSchema,FOLLOWUP_KEY,FOLLOWUP_CRON,REPEAT_MS} from '../src/support/followup.js';

const NOW=Date.parse('2026-12-15T21:00:00Z');
const iso=t=>new Date(t).toISOString();
async function fixture(t) {
  const raw=new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)');
  const schema=fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
  raw.exec(schema.match(/CREATE TABLE IF NOT EXISTS support_tickets \([^]*?\);/)[0]);
  let queries=0;
  const DB={prepare(sql){let args=[];const st={bind(...a){args=a;return st;},
    async run(){queries++;const r=raw.prepare(sql).run(...args);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};},
    async first(){queries++;return raw.prepare(sql).get(...args)||null;},
    async all(){queries++;return{results:raw.prepare(sql).all(...args)};}};return st;},
    async batch(items){return Promise.all(items.map(s=>s.run()));}};
  const env={DB,BOT_TOKEN:'synthetic-token',supportTiming:{intervalMs:0}};
  await ensureCrmSchema(env);await ensureFollowupSchema(env);
  const calls=[],control={ok:true,throws:false,member:true,chatId:OWNER_ID,chatType:'private'};
  let messageId=200;
  const original=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    const method=String(url).split('/').pop(),body=JSON.parse(init.body||'{}');
    calls.push({method,body});
    if(method==='getChatMember') return Response.json({ok:true,result:{status:control.member?'member':'left'}});
    if(method==='getChat') return Response.json({ok:true,result:{id:Number(control.chatId),type:control.chatType,username:'Mehdi21fx'}});
    assert.equal(method,'sendMessage');assert.equal(String(body.chat_id),OWNER_ID,'never notify another owner or customer');
    if(control.throws)throw Error('Synthetic network failure');
    return Response.json({ok:control.ok,result:{message_id:messageId++}});
  };
  t.after(()=>{globalThis.fetch=original;raw.close();});
  const add=(id,user='12345',time=NOW-20*60000,status='باز',legacy=false)=>{
    const table=legacy?'support_tickets':'crm_support_tickets';
    raw.prepare(`INSERT INTO ${table}(ticket_id,telegram_user_id,telegram_username,first_name,last_name,message,status,created_at)
      VALUES(?,?,?,'Synthetic','<Student>','Synthetic installation question',?,?)`).run(id,user,'synthetic_student',status,iso(time));
  };
  const enable=()=>activateFollowup(env,NOW);
  const sends=()=>calls.filter(c=>c.method==='sendMessage');
  return{env,raw,calls,control,add,enable,sends,queryCount:()=>queries};
}
function ctx(f,payload,id=OWNER_ID,chat=id,type='private') {
  const replies=[];
  return {env:f.env,from:{id:Number(id)},chat:{id:Number(chat),type},
    callbackQuery:{data:'SUPACK:12345:0123456789ab',message:{message_id:200,chat:{id:Number(chat),type}}},
    answerCallbackQuery:async answer=>replies.push(answer),editMessageReplyMarkup:async()=>{},replies};
}

test('disabled by default; activation verifies the private numeric primary owner and is idempotent',async t=>{
  const f=await fixture(t);f.add('A');
  assert.equal((await sweepFollowup(f.env,NOW)).enabled,false);assert.equal(f.sends().length,0);
  const status=await f.enable();assert.equal(status.recipient,'6923823275');assert.equal(status.recipients_count,1);
  assert.equal(status.since,'2026-12-15T20:30:00.000Z');assert.equal(status.recipient_username,'Mehdi21fx');
  await f.enable();assert.equal(f.sends().length,1);assert.ok(status.activation_message_id);
  f.control.chatId=OWNER_IDS[1];await assert.rejects(f.enable(),/verification failed/);
});
test('only due open cases; full question is visible while Telegram identity and private links are omitted',async t=>{
  const f=await fixture(t);await f.enable();
  f.add('A');f.add('B');f.add('A','12345',NOW-20*60000,'باز',true);
  f.add('old','23456',Date.parse('2026-12-15T20:00:00Z'));f.add('fresh','34567',NOW-10*60000);
  f.add('closed','45678',NOW-30*60000,'بسته');f.add('fallback','56789',NOW-20*60000,'باز',true);
  f.add('assigned','67890');f.raw.exec("UPDATE crm_support_tickets SET assigned_to='staff' WHERE ticket_id='assigned'");
  f.add('ai-or-saved-response','78901');f.raw.exec("INSERT INTO crm_ticket_messages(ticket_id,direction,message,created_at) VALUES('ai-or-saved-response','out','Not confirmed','2026-12-16T06:50:00Z')");
  const result=await sweepFollowup(f.env,NOW);assert.equal(result.sent,4);
  const alerts=f.sends().slice(1).map(c=>c.body);assert.ok(alerts.every(a=>String(a.chat_id)===OWNER_ID));
  assert.ok(alerts.every(a=>a.text.includes('Synthetic installation question')));
  assert.ok(!JSON.stringify(alerts).includes('12345'));
  assert.ok(!JSON.stringify(alerts).includes('synthetic_student'));
  assert.ok(!JSON.stringify(alerts).includes('tg://'));
  assert.match(alerts[0].text,/<Student>/);assert.equal(alerts[0].parse_mode,undefined);
  assert.equal((await sweepFollowup(f.env,NOW+4*60000)).sent,0);
  assert.equal((await sweepFollowup(f.env,NOW+REPEAT_MS)).sent,4);
  assert.equal((await sweepFollowup(f.env,NOW+REPEAT_MS+1)).sent,1);
});
test('CRM confirmed delivery suppresses alerts; failed or thrown deliveries and unconfirmed outbound do not',async t=>{
  const f=await fixture(t);await f.enable();
  for(const id of ['good','bad','throw','saved'])f.add(id,id==='good'?'1001':id==='bad'?'1002':id==='throw'?'1003':'1004');
  assert.equal((await replyTicket(f.env,{ticket_id:'good',message:'Synthetic human reply'},'Staff',async()=>true)).delivered,true);
  assert.equal((await replyTicket(f.env,{ticket_id:'bad',message:'Synthetic human reply'},'Staff',async()=>({ok:false}))).delivered,false);
  assert.equal((await replyTicket(f.env,{ticket_id:'throw',message:'Synthetic human reply'},'Staff',async()=>{throw Error('network');})).delivered,false);
  assert.equal((await sweepFollowup(f.env,NOW)).sent,3);
  assert.ok(!f.sends().slice(1).some(c=>c.body.text.includes('<code>1001</code>')));
  assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE status='delivered'").get().n,1);
});
test('old manual acknowledgement buttons cannot close cases for any role',async t=>{
  const f=await fixture(t);await f.enable();f.add('A');await sweepFollowup(f.env,NOW);
  const payload=f.sends().at(-1).body;
  for(const [id,chat,type] of [[OWNER_IDS[1],OWNER_IDS[1],'private'],['6741468260','6741468260','private'],['99','99','private'],[OWNER_ID,'-100123','supergroup']]){
    const c=ctx(f,payload,id,chat,type);await acknowledgeFollowup(c);
    assert.equal(f.raw.prepare('SELECT acknowledged_through FROM support_followup_users').get().acknowledged_through,null);
  }
  f.add('new','12345',NOW+1000);
  const owner=ctx(f,payload);await acknowledgeFollowup(owner);assert.match(owner.replies[0].text,/غیرفعال/);
  assert.equal(f.raw.prepare('SELECT acknowledged_through FROM support_followup_users').get().acknowledged_through,null);
  assert.equal((await sweepFollowup(f.env,NOW+REPEAT_MS)).sent,1);
  await acknowledgeFollowup(ctx(f,payload)); // old nonce and old message
  assert.equal((await followupStatus(f.env,NOW+2*REPEAT_MS)).due_users,1);
});
test('overlapping sweeps do not duplicate alerts; rejection is retried and successful alerts survive restart',async t=>{
  const f=await fixture(t);await f.enable();f.add('A');
  const results=await Promise.all([sweepFollowup(f.env,NOW),sweepFollowup(f.env,NOW)]);
  assert.equal(results.reduce((n,r)=>n+r.sent,0),1);assert.equal(f.sends().length,2);
  f.add('B','77777');f.control.ok=false;
  assert.equal((await sweepFollowup(f.env,NOW+60000)).failed,1);
  assert.equal(f.raw.prepare("SELECT last_notified_at FROM support_followup_deliveries WHERE telegram_user_id='77777'").get().last_notified_at,null);
  f.control.ok=true;assert.equal((await sweepFollowup(f.env,NOW+6*60000)).sent,1);
  const cold={...f.env,DB:{...f.env.DB}};assert.equal((await sweepFollowup(cold,NOW+10*60000)).sent,0);
});
test('recipient tampering disables sends and dedicated cron avoids economic-news budgets',async t=>{
  const f=await fixture(t);await f.enable();f.add('A');
  await writeConfig(f.env,FOLLOWUP_KEY,JSON.stringify({enabled:true,recipient:OWNER_IDS[1],since:'2026-12-15T20:30:00Z'}));
  assert.equal((await sweepFollowup(f.env,NOW)).sent,0);assert.equal(f.sends().length,1);
  const wrangler=fs.readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');assert.ok(wrangler.includes('"'+FOLLOWUP_CRON+'"'));
});

test('CRM reply quiets existing reminders, not new questions during send or unrelated users',async t=>{
  const f=await fixture(t);await f.enable();
  f.add('original');f.add('extra','12345',NOW-18*60000,'باز',true);
  f.add('different','56789');
  await sweepFollowup(f.env,NOW);
  await replyTicket(f.env,{ticket_id:'original',message:'Reply'},'Staff',async()=>true);
  f.raw.prepare('UPDATE support_reply_delivery SET created_at=?,delivered_at=?').run(iso(NOW+1000),iso(NOW+3000));
  assert.equal((await followupStatus(f.env,NOW+REPEAT_MS)).due_users,1);
  f.add('during','12345',NOW+2000);
  assert.equal((await sweepFollowup(f.env,NOW+20*60000)).sent,1);
  assert.equal(f.raw.prepare("SELECT ticket_id FROM support_message_routes WHERE message_id=?").get(f.raw.prepare("SELECT message_id FROM support_followup_deliveries WHERE telegram_user_id='12345'").get().message_id).ticket_id,'during');
  assert.equal((await sweepFollowup(f.env,NOW+REPEAT_MS)).sent,1);
});

test('successful reply during sweep cancels the alert after the send slot wait',async t=>{
 const f=await fixture(t);await f.enable();f.add('waiting');
 f.env.supportTiming.intervalMs=10;
 const original=f.env.DB.prepare;
 let triggered=false;
 f.env.DB.prepare=sql=>{
  const st=original(sql);
  if(sql.includes('MAX(CAST(bot_config.value')){
   const get=st.first;
   st.first=async()=>{
    const result=await get();
    triggered=true;
    f.raw.prepare("INSERT INTO support_reply_delivery VALUES(1,'waiting','12345','delivered',?,?)").run(iso(NOW),iso(NOW));
    return result;
   };
  }
  return st;
 };
 const result=await sweepFollowup(f.env,NOW);
 assert.ok(triggered);
 assert.equal(result.sent,0);assert.equal(result.failed,0);
 assert.equal(f.sends().length,1);
});
