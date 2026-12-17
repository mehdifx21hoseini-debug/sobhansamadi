import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureBroadcastSchema,collectMessage,confirmBroadcast,drainBroadcast,getBroadcast,changeBroadcast,report} from '../src/broadcast/store.js';
import {messagesFor,groupable} from '../src/broadcast/bundle.js';
import {broadcastCommand,broadcastInput,broadcastCallback} from '../src/broadcast/admin.js';
import {EXECUTION} from '../src/broadcast/adapter.js';
const OWNER='6923823275';let calls,override;
const json=x=>new Response(JSON.stringify(x));
beforeEach(()=>{
  calls=[];override=null;
  globalThis.fetch=async(url,init={})=>{
    const method=String(url).split('/').pop(),body=JSON.parse(init.body||'{}');calls.push({method,body});
    if(override){const r=await override(method,body);if(r)return r;}
    if(method==='getChatMember')return json({ok:true,result:{status:'member'}});
    if(method==='forwardMessages')return json({ok:true,result:body.message_ids.map((_,i)=>({message_id:100+i}))});
    return json({ok:true,result:{message_id:100}});
  };
});
function env(users=[11,12,13]){
  const raw=new DatabaseSync(':memory:');raw.exec('CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,blocked_at TEXT);CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);');
  users.forEach(id=>raw.prepare('INSERT INTO user_state VALUES (?,NULL)').run(String(id)));
  const DB={raw,prepare(sql){let args=[];return{bind(...a){args=a;return this},async run(){return{meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}},async first(){return raw.prepare(sql).get(...args)||null},async all(){return{results:raw.prepare(sql).all(...args)}}}},async batch(st){raw.exec('BEGIN');try{const out=[];for(const q of st)out.push(await q.run());raw.exec('COMMIT');return out;}catch(e){raw.exec('ROLLBACK');throw e;}}};
  return{DB,BOT_TOKEN:'123456:unit'};
}
function context(e){const replies=[],tasks=[];return{env:e,from:{id:Number(OWNER)},chat:{id:Number(OWNER),type:'private'},replies,tasks,update:{[EXECUTION]:{waitUntil:p=>tasks.push(p)}},reply:async(...args)=>replies.push(args),answerCallbackQuery:async()=>{},editMessageReplyMarkup:async()=>{},api:{getMe:async()=>({id:9}),getChat:async()=>({id:-100123,type:'channel'}),getChatMember:async()=>({status:'administrator'}),forwardMessage:async()=>({message_id:88})}};}
async function bundle(e,sources){const c=context(e);await broadcastCommand(c);let j;for(let i=0;i<sources.length;i++)j=await collectMessage(e,OWNER,sources[i],i+1);return j;}
const f=id=>({from_chat_id:'-100123',message_id:id});
const deliveries=()=>calls.filter(c=>['forwardMessage','forwardMessages','sendMessage'].includes(c.method)&&String(c.body.chat_id)!==OWNER);
await test('three Telegram inputs share a draft; no audience send; fourth input is rejected',async()=>{
  const e=env(),c=context(e);await broadcastCommand(c);
  for(let i=0;i<3;i++){c.message={message_id:i+1,forward_origin:{type:'channel',chat:{id:-100123},message_id:1848+i}};await broadcastInput(c,()=>assert.fail('must collect'));}
  const jobs=e.DB.raw.prepare('SELECT * FROM telegram_broadcasts').all();assert.equal(jobs.length,1);assert.equal(messagesFor(jobs[0]).length,3);assert.equal(jobs[0].status,'draft');assert.equal(deliveries().length,0);
  c.message={message_id:4,text:'پیام چهارم'};await broadcastInput(c,()=>{});assert.equal(messagesFor(await getBroadcast(e,jobs[0].id)).length,3);assert.ok(c.replies.at(-1)[0].includes('سه پیام دریافت شده'));
});
await test('arrival order follows Telegram input IDs, duplicate webhook input does not duplicate a part',async()=>{
  const e=env();const c=context(e);await broadcastCommand(c);
  const a=await collectMessage(e,OWNER,f(3),30);await collectMessage(e,OWNER,f(1),10);await collectMessage(e,OWNER,f(2),20);await collectMessage(e,OWNER,f(2),20);
  assert.deepEqual(messagesFor(await getBroadcast(e,a.id)).map(m=>m.source_message),[1,2,3]);
});
await test('old one-message confirmation cannot approve a three-message draft',async()=>{
  const e=env();const j=await bundle(e,[f(1),f(2),f(3)]);
  assert.equal((await confirmBroadcast(e,j.id,OWNER,1)).started,false);
  const c=context(e);c.callbackQuery={data:`BC:send:${j.id}:1`};await broadcastCallback(c,()=>{});
  assert.equal((await getBroadcast(e,j.id)).status,'draft');assert.equal(deliveries().length,0);assert.ok(c.replies.at(-1)[0].includes('پیام دیگری اضافه'));
});
await test('same-channel ascending posts use one forwardMessages request per recipient',async()=>{
  const e=env();const j=await bundle(e,[f(1848),f(1849),f(1850)]);await confirmBroadcast(e,j.id,OWNER,3);
  const result=await drainBroadcast(e,{paceMs:0});assert.equal(result.done,true);
  assert.equal(deliveries().length,3);assert.ok(deliveries().every(c=>c.method==='forwardMessages'&&JSON.stringify(c.body.message_ids)==='[1848,1849,1850]'));
  const stored=await getBroadcast(e,j.id);assert.equal(stored.sent,3);assert.equal(stored.messages_sent,9);assert.equal(stored.messages_uncertain,0);
});
await test('mixed text and forwards are delivered in order per user, without mixing users',async()=>{
  const e=env([11,12]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);await confirmBroadcast(e,j.id,OWNER,3);await drainBroadcast(e,{paceMs:0});await drainBroadcast(e,{paceMs:0});
  assert.deepEqual(deliveries().map(c=>[c.body.chat_id,c.method,c.body.text||c.body.message_id]),[['11','sendMessage','اول'],['11','forwardMessage',2],['11','sendMessage','سوم'],['12','sendMessage','اول'],['12','forwardMessage',2],['12','sendMessage','سوم']]);
  assert.equal((await getBroadcast(e,j.id)).messages_sent,6);
});
await test('nonascending source IDs keep the requested order via individual forwards',async()=>{
  const e=env([11]);const j=await bundle(e,[f(9),f(3),f(7)]);assert.equal(groupable(messagesFor(j)),false);await confirmBroadcast(e,j.id,OWNER,3);await drainBroadcast(e,{paceMs:0});
  assert.deepEqual(deliveries().map(c=>c.body.message_id),[9,3,7]);
});
await test('429 on the second part resumes from that part without repeating the first',async()=>{
  const e=env([11]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async method=>method==='forwardMessage'?json({ok:false,error_code:429,parameters:{retry_after:10}}):null;
  await drainBroadcast(e,{paceMs:0});let row=await getBroadcast(e,j.id);assert.equal(row.sent,0);assert.equal(row.messages_sent,1);
  e.DB.raw.exec("UPDATE telegram_broadcasts SET cooldown_until=0;DELETE FROM bot_config WHERE key='econ_telegram_cooldown_until'");override=null;
  await drainBroadcast(e,{paceMs:0});row=await getBroadcast(e,j.id);assert.equal(row.sent,1);assert.equal(row.messages_sent,3);
  assert.equal(deliveries().filter(c=>c.body.text==='اول').length,1);
});
await test('pausing after the first part preserves it and resumes only remaining parts',async()=>{
  const e=env([11]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async(method,body)=>{if(method==='sendMessage'&&body.text==='اول')e.DB.raw.exec("UPDATE telegram_broadcasts SET status='paused'");return null;};
  await drainBroadcast(e,{paceMs:0});assert.equal(deliveries().length,1);override=null;await changeBroadcast(e,j.id,OWNER,'resume');await drainBroadcast(e,{paceMs:0});assert.equal(deliveries().length,3);
});
await test('stale in-flight bundle is reported uncertain and not automatically resent',async()=>{
  const e=env([11]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);await confirmBroadcast(e,j.id,OWNER,3);
  const chunk=e.DB.raw.prepare('SELECT * FROM telegram_broadcast_chunks').get();const rows=JSON.parse(chunk.payload);rows[0].status='sending';rows[0].parts=[{status:'sent',message_id:1},{status:'pending',message_id:null},{status:'pending',message_id:null}];
  e.DB.raw.prepare('UPDATE telegram_broadcast_chunks SET payload=?').run(JSON.stringify(rows));await drainBroadcast(e,{paceMs:0});
  const result=await getBroadcast(e,j.id);assert.equal(result.uncertain,1);assert.equal(result.messages_sent,1);assert.equal(result.messages_uncertain,2);assert.equal(deliveries().length,0);
});
await test('partially skipped group pauses the campaign instead of repeating or silently losing posts',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async method=>method==='forwardMessages'?json({ok:true,result:[{message_id:1},{message_id:2}]}):null;
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(result.status,'paused');assert.equal(result.messages_sent,2);assert.equal(result.messages_uncertain,1);assert.equal(deliveries().length,1);
});
await test('both grouped and mixed bundles fit a fresh-isolate 50-query budget',async()=>{
  for(const sources of [[f(1),f(2),f(3)],[{text:'اول'},f(2),{text:'سوم'}]]){
    const e=env([11,12,13,14,15,16]);const j=await bundle(e,sources);await confirmBroadcast(e,j.id,OWNER,3);e.DB={...e.DB};const prepare=e.DB.prepare;let queries=0;
    e.DB.prepare=sql=>{const q=prepare(sql);for(const k of ['run','first','all']){const original=q[k];q[k]=async function(...args){queries++;assert.ok(queries<=50,'queries='+queries);return original.apply(this,args);};}return q;};
    await drainBroadcast(e,{paceMs:0});assert.ok(queries<=50);
  }
});
await test('confirmed mixed bundle starts one request in background and then resumes that user first',async()=>{
  const e=env([11,12]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);const c=context(e);c.callbackQuery={data:`BC:send:${j.id}:3`};
  await broadcastCallback(c,()=>{});await Promise.all(c.tasks);assert.equal(deliveries().length,1);assert.equal(deliveries()[0].body.text,'اول');
  await drainBroadcast(e,{paceMs:0});await drainBroadcast(e,{paceMs:0});assert.deepEqual(deliveries().map(c=>c.body.chat_id),['11','11','11','12','12','12']);assert.equal((await getBroadcast(e,j.id)).messages_sent,6);
});
await test('membership is checked again between individual parts and a leaver gets no later parts',async()=>{
  const e=env([11]);const j=await bundle(e,[{text:'اول'},f(2),{text:'سوم'}]);await confirmBroadcast(e,j.id,OWNER,3);let checks=0;
  override=async(method,body)=>{if(method==='getChatMember'&&body.user_id==='11'){checks++;return json({ok:true,result:{status:checks===1?'member':'left'}});}return null;};
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(deliveries().length,1);assert.equal(result.messages_sent,1);assert.equal(result.skipped,1);
});
await test('report estimates remaining time only after enough real progress',async()=>{
  const e=env();const j=await bundle(e,[f(1),f(2),f(3)]);
  const data={...j,status:'running',total:100,sent:20,skipped:0,blocked:0,failed:0,uncertain:0,messages_sent:60,started_at:Date.now()-120000};
  assert.match(report(data),/برآورد فعلی باقی‌مانده/);assert.doesNotMatch(report({...data,sent:1}),/برآورد فعلی باقی‌مانده/);
});
await test('aggregate production diagnostics can confirm a staged three-message set without exposing content',async()=>{
  const {default:worker}=await import('../src/worker.js');const e=env();await bundle(e,[f(1),f(2),f(3)]);e.ADMIN_KEY='test-admin-key';
  const r=await worker.fetch(new Request('https://bot.test/admin/telegram-broadcast',{headers:{'x-admin-key':'test-admin-key'}}),e);const body=await r.json();assert.deepEqual(body.draft_message_counts,[{messages:3,count:1}]);assert.equal(body.max_messages,3);assert.equal(body.bundle_order,'per-recipient');assert.ok(!JSON.stringify(body).includes('source_chat'));
});
await test('one unavailable destination is skipped without pausing valid posts for everyone',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async(method,body)=>((method==='forwardMessages'||method==='getChat')&&body.chat_id==='11')?json({ok:false,error_code:400,description:'Bad Request: chat not found'}):null;
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(result.status,'completed');assert.equal(result.blocked,1);assert.equal(result.sent,1);assert.equal(result.messages_sent,3);
});
await test('source rejection still pauses when destination exists, retaining the actual Telegram error',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async method=>method==='forwardMessages'?json({ok:false,error_code:400,description:'Bad Request: message to forward not found'}):null;
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(result.status,'paused');assert.equal(result.blocked,0);assert.match(result.reason,/message to forward not found/);
});
await test('recipient lookup outage retains pending work instead of skipping users',async()=>{
  const e=env([11]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async(method)=>method==='forwardMessages'?json({ok:false,error_code:400,description:'Bad Request: chat not found'}):method==='getChat'?json({ok:false,error_code:429,parameters:{retry_after:30}}):null;
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(result.status,'running');assert.equal(result.blocked,0);assert.equal(result.sent,0);assert.ok(result.cooldown_until>Date.now());
});
await test('diagnostics read paused destination and source availability without delivering content',async()=>{
  const {diagnoseBroadcast}=await import('../src/broadcast/diagnose.js');const e=env([11]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);await changeBroadcast(e,j.id,OWNER,'pause');
  override=async(method,body)=>method==='getChat'&&body.chat_id==='11'?json({ok:false,error_code:400,description:'Bad Request: chat not found'}):null;
  const diagnosis=await diagnoseBroadcast(e);assert.equal(diagnosis.next_recipient_unavailable,true);assert.equal(diagnosis.source_chats[0].ok,true);assert.equal(deliveries().length,0);assert.ok(!JSON.stringify(diagnosis).includes('chat_id'));assert.equal((await getBroadcast(e,j.id)).status,'paused');
});
await test('resume resets ETA sampling so a long pause cannot inflate remaining time',async()=>{
  const e=env();const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  e.DB.raw.prepare("UPDATE telegram_broadcasts SET status='paused',sent=50,skipped=3,total=20604,started_at=? WHERE id=?").run(Date.now()-3600000,j.id);
  await changeBroadcast(e,j.id,OWNER,'resume');const resumed=await getBroadcast(e,j.id);assert.equal(resumed.estimate_base,53);assert.ok(resumed.started_at>Date.now()-1000);assert.doesNotMatch(report(resumed),/برآورد فعلی باقی‌مانده/);
});
await test('paused diagnostic attempt advances at most one approved recipient and never resumes the queue',async()=>{
  const e=env([11,12,13]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  e.DB.raw.prepare("UPDATE telegram_broadcasts SET status='paused',reason='automatic source rejection',notified=1 WHERE id=?").run(j.id);
  const r=await drainBroadcast(e,{probePaused:true,paceMs:0,limit:6});const result=await getBroadcast(e,j.id);
  assert.equal(r.processed,1);assert.equal(result.status,'paused');assert.equal(result.sent,1);assert.equal(result.messages_sent,3);assert.equal(deliveries().length,1);assert.equal(result.notified,1);
});
await test('paused diagnostic attempt cannot start a draft or override a manual pause',async()=>{
  const e=env([11]);const j=await bundle(e,[f(1),f(2),f(3)]);assert.equal((await drainBroadcast(e,{probePaused:true,paceMs:0})).idle,true);
  await confirmBroadcast(e,j.id,OWNER,3);await changeBroadcast(e,j.id,OWNER,'pause');assert.equal((await drainBroadcast(e,{probePaused:true,paceMs:0})).idle,true);assert.equal(deliveries().length,0);
});
await test('controlled paused attempt captures the exact rejection and leaves the recipient pending',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);e.DB.raw.prepare("UPDATE telegram_broadcasts SET status='paused',reason='automatic source rejection' WHERE id=?").run(j.id);
  override=async method=>method==='forwardMessages'?json({ok:false,error_code:400,description:'Bad Request: SOME_EXACT_ERROR'}):null;
  const r=await drainBroadcast(e,{probePaused:true,paceMs:0});assert.equal(r.last_error,'Bad Request: SOME_EXACT_ERROR');assert.equal(r.remaining,2);assert.equal((await getBroadcast(e,j.id)).status,'paused');assert.equal(deliveries().length,1);
});
await test('real wrapped USER_IS_BLOCKED rejection skips one destination and continues the audience',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);
  override=async(method,body)=>method==='forwardMessages'&&body.chat_id==='11'?json({ok:false,error_code:400,description:'Bad Request: failed to send message #1 with the error message "USER_IS_BLOCKED"'}):null;
  await drainBroadcast(e,{paceMs:0});const result=await getBroadcast(e,j.id);assert.equal(result.status,'completed');assert.equal(result.blocked,1);assert.equal(result.sent,1);assert.equal(result.messages_sent,3);assert.equal(calls.filter(c=>c.method==='getChat').length,0);
});
await test('controlled repair skips the confirmed blocked recipient while keeping all other users paused',async()=>{
  const e=env([11,12]);const j=await bundle(e,[f(1),f(2),f(3)]);await confirmBroadcast(e,j.id,OWNER,3);e.DB.raw.prepare("UPDATE telegram_broadcasts SET status='paused',reason='USER_IS_BLOCKED',notified=1 WHERE id=?").run(j.id);
  override=async(method,body)=>method==='forwardMessages'&&body.chat_id==='11'?json({ok:false,error_code:400,description:'Bad Request: failed to send message #1 with the error message "USER_IS_BLOCKED"'}):null;
  const probe=await drainBroadcast(e,{probePaused:true,paceMs:0});assert.equal(probe.blocked,1);assert.equal(probe.remaining,1);assert.equal(probe.messages_sent,0);assert.equal((await getBroadcast(e,j.id)).status,'paused');assert.equal(deliveries().length,1);
  await changeBroadcast(e,j.id,OWNER,'resume');await drainBroadcast(e,{paceMs:0});assert.equal(deliveries().filter(c=>c.body.chat_id==='11').length,1);assert.equal((await getBroadcast(e,j.id)).sent,1);
});

test('approved release sends first then second with Expert button once per recipient', async()=>{
 const e=env([11,12]);
 const {approvedRelease,sendReleaseOwnerPreview,RELEASE_MESSAGES}=await import('../src/content/ssproxReleasePreview.js');
 await sendReleaseOwnerPreview(e); calls=[];
 const start=()=>approvedRelease(e,true,Date.parse('2026-12-15T08:00:00Z'));
 const {job,started}=await start(); assert.ok(started); assert.equal(job.total,2);
 assert.equal((await start()).started,false);
 for(let i=0;i<4;i++)await drainBroadcast(e,{limit:2,requestLimit:1});
 for(const id of [11,12]){
   const sent=calls.filter(c=>c.method==='sendMessage' && Number(c.body.chat_id)===id);
   assert.deepEqual(sent.map(c=>c.body.text),RELEASE_MESSAGES);
   assert.equal(sent[1].body.reply_markup.inline_keyboard[0][0].callback_data,'SEC_EXPERT');
 }
});
test('unknown first receipt cannot release second on resume',async()=>{
 const {attemptRecipient}=await import('../src/broadcast/bundle.js');
 const row={chat_id:11,parts:[{status:'uncertain'},{status:'pending'}]};
 await attemptRecipient(env(),{kind:'bundle',payload:JSON.stringify({messages:[{kind:'text'},{kind:'text'}]})},row,{isRunning:async()=>true});
 assert.equal(calls.length,0); assert.equal(row.status,'uncertain');
});

await test('single and grouped forward refusals notify only the restricted recipient and preserve counts',async()=>{
  for(const n of [1,2]){
    calls=[];
    const e=env([11,12]),j=await bundle(e,[f(1),f(2)].slice(0,n));
    await confirmBroadcast(e,j.id,OWNER,n);
    override=async(method,b)=>{
      if(b.chat_id!=='11')return;
      if(method.startsWith('forward'))return json({ok:false,error_code:400,description:n===1?'VOICE_MESSAGES_FORBIDDEN':"message can't be forwarded"});
      if(method==='getChat')return json({ok:true,result:{type:'private',has_restricted_voice_and_video_messages:true}});
    };
    await drainBroadcast(e,{paceMs:0});
    const result=await getBroadcast(e,j.id);
    assert.equal(result.failed,1);
    assert.equal(result.sent,1);
    assert.equal(result.messages_sent,n);
    const notices=deliveries().filter(x=>x.method==='sendMessage');
    assert.equal(notices.length,1);
    assert.equal(notices[0].body.chat_id,'11');
    assert.match(notices[0].body.text,/Always Allow/);
  }
});
await test('rate limited guidance resumes without another forward',async()=>{
  const e=env([11]),j=await bundle(e,[f(1)]);
  await confirmBroadcast(e,j.id,OWNER,1);
  override=async(method,b)=>{
    if(method==='forwardMessage')return json({ok:false,error_code:403,description:'VOICE_MESSAGES_FORBIDDEN'});
    if(method==='sendMessage' && b.chat_id==='11')return json({ok:false,error_code:429,parameters:{retry_after:10}});
  };
  await drainBroadcast(e,{paceMs:0});
  e.DB.raw.exec("UPDATE telegram_broadcasts SET cooldown_until=0;DELETE FROM bot_config WHERE key='econ_telegram_cooldown_until'");
  override=null;
  await drainBroadcast(e,{paceMs:0});
  assert.deepEqual(deliveries().map(x=>x.method),['forwardMessage','sendMessage','sendMessage']);
  assert.equal((await getBroadcast(e,j.id)).failed,1);
});
await test('source protection still pauses forwarding without privacy notices',async()=>{
  const e=env([11,12]),j=await bundle(e,[f(1)]);
  await confirmBroadcast(e,j.id,OWNER,1);
  override=async method=>method==='forwardMessage'?json({ok:false,error_code:400,description:'CHAT_FORWARDS_RESTRICTED'}):null;
  await drainBroadcast(e,{paceMs:0});
  assert.equal((await getBroadcast(e,j.id)).status,'paused');
  assert.deepEqual(deliveries().map(x=>x.method),['forwardMessage']);
});
await test('owner forward preview gives guidance without creating a broadcast',async()=>{
  const e=env(),c=context(e);
  await broadcastCommand(c);
  c.message={message_id:4,forward_origin:{type:'channel',chat:{id:-100123},message_id:1}};
  c.api.forwardMessage=async()=>{throw {error_code:400,description:'VOICE_MESSAGES_FORBIDDEN'};};
  await broadcastInput(c,()=>assert.fail('expected preview'));
  assert.match(c.replies.at(-1)[0],/Always Allow/);
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) AS n FROM telegram_broadcasts').get().n,0);
  assert.equal(deliveries().length,0);
});
