import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {OWNER_ID,OWNER_IDS,isOwner} from '../src/owner.js';
import {writeConfig} from '../src/content/channel.js';
import {createSupportTicket} from '../src/db.js';
import {ensureCrmSchema} from '../src/crm/schema.js';
import {FOLLOWUP_KEY,FOLLOWUP_MANAGERS_KEY,followupManagers,followupResponders,registerFollowupManagers,
  resolveFollowupManagers,sweepFollowup,acknowledgeFollowup,ensureFollowupSchema} from '../src/support/followup.js';
import {ensureSupportRoutes,rememberSupportRoute} from '../src/support/routes.js';
import {enqueueSupportNotice,drainSupportNotices,supportConversationMiddleware,supportConversationCallback} from '../src/support/conversation.js';
import {createBot} from '../src/bot.js';
import {managerReportSlot,managerCounts,managerReportStatus,sendManagerReports,setManagerReportNames,MANAGER_REPORT_CRON} from '../src/support/managerReport.js';
import {refreshPrivateSupportCards,preparePrivateReplyTest,labelPreviousAnswer} from '../src/support/maintenance.js';
import {supportCardParts,supportCaseReference} from '../src/support/cards.js';
import {isCertAdmin} from '../src/owner.js';
import {isInvestorAdmin} from '../src/studentImport/archiveAccess.js';
import {drainAnsweredSupportCards,reconcileAnsweredSupportCards,deliveredSupportReply,responderLabel} from '../src/support/completion.js';

const MENTOR='6436689555',OTHER='6929332443',OBSERVERS=[OWNER_ID,'6741468260',OWNER_IDS[1]],MANAGERS=[...OBSERVERS,MENTOR,OTHER];
const USERS=Array.from({length:10},(_,i)=>String(900000000+i));
async function fixture(t){
 const raw=new DatabaseSync(':memory:');let queries=0,seq=500;
 raw.exec('CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)');
 const schema=fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
 for(const table of ['support_tickets','phone_book','leads','user_state'])raw.exec(schema.match(new RegExp('CREATE TABLE IF NOT EXISTS '+table+' \\([^]*?\\);'))[0]);
 raw.exec('ALTER TABLE user_state ADD COLUMN blocked_at TEXT');
 const phone=raw.prepare("INSERT INTO phone_book(telegram_user_id,phone,username,created_at,updated_at) VALUES(?,'synthetic',?,'2026-01-01','2026-01-01')");
 phone.run(MENTOR,'@samadiforex5');phone.run(OTHER,'@samadiforex3');
 const DB={prepare(sql){let args=[];const st={bind(...a){args=a;return st},async run(){queries++;const r=raw.prepare(sql).run(...args);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}},
  async first(){queries++;return raw.prepare(sql).get(...args)||null},async all(){queries++;return{results:raw.prepare(sql).all(...args)}}};return st},async batch(st){return Promise.all(st.map(s=>s.run()))}};
 const env={DB,BOT_TOKEN:'synthetic-token',supportTiming:{intervalMs:0}};
 await ensureCrmSchema(env);await ensureFollowupSchema(env);await ensureSupportRoutes(env);
 await writeConfig(env,FOLLOWUP_KEY,JSON.stringify({enabled:true,recipient:OWNER_ID,since:'2026-01-01T00:00:00Z'}));
 const calls=[],control={failed:new Set(),uncertain:new Set(),editFailed:new Set(),uneditable:new Set(),identities:new Map([
   [OWNER_ID,'Mehdi21fx'],['6741468260','samadiforex1'],[OWNER_IDS[1],'sbhnsmdd'],[MENTOR,'samadiforex5'],[OTHER,'samadiforex3']])};
 const original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{
  const method=String(url).split('/').pop(),body=JSON.parse(init.body||'{}');calls.push({method,body});
  if(method==='getChatMember')return Response.json({ok:true,result:{status:'member'}});
  if(method==='getChat')return Response.json({ok:true,result:{id:Number(body.chat_id),type:'private',username:control.identities.get(String(body.chat_id))||'unlisted'}});
  if(method==='setMyCommands')return Response.json({ok:true,result:true});
  assert.ok(['sendMessage','copyMessage','editMessageText','editMessageCaption','editMessageReplyMarkup','deleteMessage'].includes(method),method);
  if(method.startsWith('edit')&&control.uneditable.has(Number(body.message_id)))return Response.json({ok:false,error_code:400,description:"Bad Request: message can't be edited"});
  if(control.uncertain.has(String(body.chat_id)))throw Error('Synthetic timeout');
  const ok=!control.failed.has(String(body.chat_id)) && !(method.startsWith('edit')&&control.editFailed.has(String(body.chat_id))),result={message_id:seq++};calls.at(-1).result=result;
  return Response.json({ok,result});
 };
 t.after(()=>{globalThis.fetch=original;raw.close()});
 const context=(id,{replyTo,text='Synthetic answer',messageId=seq++,callback,chat=id,type='private'}={})=>{
  const c={env,from:{id:Number(id),username:control.identities.get(String(id))||'synthetic',first_name:'Synthetic'},chat:{id:Number(chat),type},
   message:{message_id:messageId,text,...(replyTo?{reply_to_message:{message_id:replyTo}}:{})},answers:[],edits:[],
   reply:async(text,extra={})=>{const r=await fetch('https://api.telegram.org/botSynthetic/sendMessage',{body:JSON.stringify({chat_id:id,text,...extra})});return(await r.json()).result},
   answerCallbackQuery:async answer=>c.answers.push(answer),editMessageReplyMarkup:async data=>c.edits.push(data)};
  if(callback)c.callbackQuery={data:callback,message:{message_id:replyTo,chat:{id:Number(chat),type}}};return c;
 };
 const add=async(user=USERS[0],label='Synthetic problem')=>createSupportTicket(env,{telegram_user_id:user,
  first_name:'Synthetic Student',message:label});
 const run=async c=>{let next=false;await supportConversationMiddleware()(c,async()=>{next=true});return next};
 return{env,raw,calls,control,context,add,run,queries:()=>queries};
}

test('requested handles are verified against Telegram and pinned to numeric support-only roles',async t=>{
 const f=await fixture(t);
 const result=await registerFollowupManagers(f.env);assert.deepEqual(result.unresolved,[]);
 assert.deepEqual((await followupManagers(f.env)).map(m=>m.id),MANAGERS);
 assert.deepEqual((await followupResponders(f.env)).map(m=>m.id),MANAGERS);
 assert.equal(isOwner({from:{id:Number(MENTOR)}}),false);assert.equal(isOwner({from:{id:Number(OTHER)}}),false);
 assert.deepEqual(f.calls.filter(c=>c.method==='sendMessage').map(c=>c.body.chat_id),['6741468260',OWNER_IDS[1],MENTOR,OTHER]);
 await registerFollowupManagers(f.env);assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,4);
 f.control.identities.set(OTHER,'changed_username');
 assert.equal((await resolveFollowupManagers(f.env)).find(m=>m.username==='samadiforex3').verified,false);
});

test('only allowlisted private accounts receive notices; retrying one failure never resends successful notices',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);f.calls.length=0;
 const ticket=await f.add();await enqueueSupportNotice(f.env,ticket);
 f.control.failed.add(MENTOR);const r=await drainSupportNotices(f.env);assert.equal(r.sent,4);
 const sent=f.calls.filter(c=>c.method==='sendMessage');assert.deepEqual(new Set(sent.map(c=>c.body.chat_id)),new Set(MANAGERS));
 assert.ok(sent.every(c=>c.body.protect_content===true));
 f.control.failed.clear();f.calls.length=0;await drainSupportNotices(f.env,Date.now()+310000);
 assert.deepEqual(f.calls.filter(c=>c.method==='sendMessage').map(c=>c.body.chat_id),[MENTOR]);
 assert.equal((await drainSupportNotices(f.env,Date.now()+320000)).sent,0);
});

test('each manager can reply hours later; spoofed, copied and revoked controls cannot read or answer another case',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND kind='manager'").get(MENTOR);
 for(const [who,chat,type] of [[OWNER_IDS[1],OWNER_IDS[1],'private'],['99','99','private'],[MENTOR,'-1009','group'],[OTHER,OTHER,'private']]){
  const c=f.context(who,{replyTo:route.message_id,callback:'SUPREPLY:'+route.nonce,chat,type});
  const before=f.calls.length;await supportConversationCallback(c);assert.equal(f.calls.length,before);assert.ok(c.answers[0]?.show_alert);
 }
 const button=f.context(MENTOR,{replyTo:route.message_id,callback:'SUPREPLY:'+route.nonce});
 await supportConversationCallback(button);assert.equal(f.calls.at(-1).body.reply_markup.force_reply,true);
 t.mock.timers.enable({apis:['Date'],now:Date.now()});t.mock.timers.tick(3*3600000);
 f.calls.length=0;
 const delayed=f.context(MENTOR,{replyTo:route.message_id,text:'Delayed response after three hours'});
 assert.equal(await f.run(delayed),false);
 assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
 assert.equal(f.calls.find(c=>c.method==='copyMessage').body.chat_id,USERS[0]);
 await f.run(delayed);assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE status='delivered'").get().n,1);
 // No expired draft/global state is needed: the original message route persists.
 const stolen=f.context(OTHER,{replyTo:route.message_id});assert.equal(await f.run(stolen),true);
 await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,'[]');
 assert.equal(await f.run(f.context(MENTOR,{replyTo:route.message_id})),false);
 assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
});

test('student follow-ups return only to allowlisted accounts and create one new unanswered ticket on webhook retries',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND kind='manager'").get(MENTOR);
 await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 const student=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='student'").get();
 const cb=f.context(USERS[0],{replyTo:student.message_id,callback:'SUPUSER:'+student.nonce});await supportConversationCallback(cb);
 const prompt=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='student' ORDER BY message_id DESC").get();
 f.calls.length=0;
 const follow=f.context(USERS[0],{replyTo:prompt.message_id,messageId:123456,text:'Synthetic follow-up'});
 await f.run(follow);await f.run(follow);
 const replies=f.calls.filter(c=>c.body.text?.includes('Synthetic follow-up'));
 assert.deepEqual(new Set(replies.map(c=>c.body.chat_id)),new Set(MANAGERS));assert.equal(replies.length,5);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_tickets WHERE ticket_id LIKE 'TCK-SUP-%'").get().n,1);
 const wrong=f.context(USERS[1],{replyTo:prompt.message_id});assert.equal(await f.run(wrong),true);
});

test('failed and uncertain student delivery never resolves a case; two concurrent managers cannot send conflicting replies',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const routes=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='manager'").all();
 const a=routes.find(r=>r.recipient_id===MENTOR),b=routes.find(r=>r.recipient_id===OTHER);
 f.control.failed.add(USERS[0]);await f.run(f.context(MENTOR,{replyTo:a.message_id}));
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE status='delivered'").get().n,0);
 f.control.failed.clear();f.calls.length=0;
 await Promise.all([f.run(f.context(MENTOR,{replyTo:a.message_id})),f.run(f.context(OTHER,{replyTo:b.message_id}))]);
 assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
 const id2=await f.add(USERS[1]);await enqueueSupportNotice(f.env,id2);await drainSupportNotices(f.env);
 const c=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='manager' AND user_id=? AND recipient_id=?").get(USERS[1],MENTOR);
 f.control.uncertain.add(USERS[1]);const uncertain=f.context(MENTOR,{replyTo:c.message_id});await f.run(uncertain);await f.run(uncertain);
 assert.equal(f.raw.prepare("SELECT state FROM support_relay_jobs WHERE source_key=?").get(MENTOR+':'+uncertain.message.message_id).state,'uncertain');
});

test('10 students under concurrent load, repeated 10 rounds: zero cross-user deliveries or unauthorized notifications',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 for(let round=0;round<10;round++){
  const tickets=await Promise.all(USERS.map(u=>f.add(u,'Synthetic load '+round+' '+u)));
  await Promise.all(tickets.map(id=>enqueueSupportNotice(f.env,id)));
  while((await drainSupportNotices(f.env)).attempted){}
  const before=f.calls.length;
  const responder=MANAGERS[round%MANAGERS.length];
  const routes=tickets.map(id=>f.raw.prepare("SELECT * FROM support_message_routes WHERE ticket_id=? AND recipient_id=?").get(id,responder));
  await Promise.all(routes.map(r=>f.run(f.context(responder,{replyTo:r.message_id,text:'Answer for '+r.user_id}))));
  const deliveries=f.calls.slice(before).filter(c=>c.method==='copyMessage');assert.equal(deliveries.length,10);
  for(const c of deliveries){
   const input=f.raw.prepare("SELECT user_id FROM support_relay_jobs WHERE source_key=?").get(responder+':'+c.body.message_id);
   assert.equal(c.body.chat_id,input.user_id);
  }
 }
 const notices=f.calls.filter(c=>c.body.text?.startsWith('📩'));
 assert.equal(notices.length,500);assert.ok(notices.every(c=>MANAGERS.includes(c.body.chat_id)));
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_relay_jobs WHERE state='delivered'").get().n,100);
});

test('real bot middleware routes a mentor reply to exactly its student, before AI and other admin flows',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=?").get(MENTOR);
 const info={id:424242,is_bot:true,first_name:'Synthetic',username:'Synthetic_bot'};
 const bot=createBot('synthetic-token',f.env,info,'test');f.calls.length=0;
 await bot.handleUpdate({update_id:991,message:{message_id:9991,date:Math.floor(Date.now()/1000),
  from:{id:Number(MENTOR),is_bot:false,first_name:'Mentor',username:'samadiforex5'},chat:{id:Number(MENTOR),type:'private'},
  reply_to_message:{message_id:route.message_id,from:info,chat:{id:Number(MENTOR),type:'private'},date:1,text:'Support notice'},text:'Synthetic routed response'}});
 assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
 assert.equal(f.calls.find(c=>c.method==='copyMessage').body.chat_id,USERS[0]);
});

test('only the actual student can mark the problem solved or request further support',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const staff=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='manager' AND recipient_id=?").get(MENTOR);
 await f.run(f.context(MENTOR,{replyTo:staff.message_id}));
 const student=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='student'").get();
 const wrong=f.context(USERS[1],{replyTo:student.message_id,callback:'SUPDONE:'+student.nonce});
 await supportConversationCallback(wrong);assert.equal(f.raw.prepare('SELECT count(*) n FROM support_resolution_feedback').get().n,0);
 const more=f.context(USERS[0],{replyTo:student.message_id,callback:'SUPMORE:'+student.nonce});
 await supportConversationCallback(more);
 assert.equal(f.raw.prepare('SELECT resolved FROM support_resolution_feedback').get().resolved,0);
 const done=f.context(USERS[0],{replyTo:student.message_id,callback:'SUPDONE:'+student.nonce});
 await supportConversationCallback(done);
 assert.equal(f.raw.prepare('SELECT resolved FROM support_resolution_feedback').get().resolved,1);
 assert.equal(f.raw.prepare('SELECT status FROM crm_support_tickets WHERE ticket_id=?').get(id).status,'حل شده');
});

test('historical open tickets, old queued jobs and failed initial deliveries past the retry window never resurface',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add(), now=Date.now();
 backdate(f,id,now-5300*60000);
 assert.equal(await enqueueSupportNotice(f.env,id),false);
 f.calls.length=0;
 const legacy=await f.add();
 f.raw.prepare("INSERT INTO support_notice_jobs(ticket_id,recipient_id,created_at) VALUES(?,?,?)").run(legacy,MENTOR,new Date(now).toISOString());
 const fresh=await f.add();
 await enqueueSupportNotice(f.env,fresh);
 assert.equal((await drainSupportNotices(f.env,now+31*60000)).sent,0);
 assert.equal((await sweepFollowup(f.env,now+5300*60000)).sent,0);
 assert.equal(f.calls.length,0);
 const next=await f.add();
 await enqueueSupportNotice(f.env,next);
 f.raw.prepare("UPDATE support_notice_jobs SET created_at=? WHERE ticket_id=?").run(new Date(now-32*60000).toISOString(),fresh);
 assert.equal((await drainSupportNotices(f.env)).sent,5);
 assert.equal((await drainSupportNotices(f.env,now+3*3600000)).sent,0);
 assert.deepEqual(f.calls.filter(c=>c.method==='sendMessage').map(c=>c.body.chat_id).sort(),[...MANAGERS].sort());
});

test('all five get reply controls; the two new accounts gain no broad admin access and the existing certificate grant remains',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const notices=f.calls.filter(c=>c.body.text?.startsWith('📩'));
 for(const c of notices){
  assert.ok(c.body.text.includes('Synthetic problem'));assert.ok(!c.body.text.includes(USERS[0]));
  assert.ok(!JSON.stringify(c.body.reply_markup||{}).includes('tg://'));
  assert.equal(!!c.body.reply_markup,true);
 }
 for(const responder of [MENTOR,OTHER]){
  const who={from:{id:Number(responder)}};assert.equal(isOwner(who),false);assert.equal(isCertAdmin(who),responder===OTHER);assert.equal(isInvestorAdmin(who),false);
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,1);
});

test('complete long questions and emoji stay readable without Telegram IDs, private handles or profile links',async t=>{
 const text='سؤال '+('🌹<>&'.repeat(1600))+' پایان سؤال';
 const tkt={ticket_id:'TCK-SUP-'+USERS[0]+'-17',telegram_user_id:USERS[0],telegram_username:'private_student',first_name:'Student',message:text};
 const parts=await supportCardParts(tkt,{canReply:true});assert.ok(parts.length>1);assert.ok(parts.every(s=>s.length<=4096));
 const restored=parts.map(p=>p.split(/(?:سؤال دانشجو:|ادامهٔ سؤال دانشجو:)\n/)[1].split('\n\n')[0]).join('');
 assert.equal(restored,text);assert.ok(parts.at(-1).includes('پایان سؤال'));
 const privateParts=await supportCardParts({...tkt,message:'شناسه '+USERS[0]+' @private_student https://t.me/private_student'});
 assert.ok(!JSON.stringify(privateParts).includes(USERS[0]));assert.ok(!JSON.stringify(privateParts).includes('private_student'));
});

test('old cards are edited to show the question without contact shortcuts; refresh is bounded and repeatable',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);f.calls.length=0;
 const result=await refreshPrivateSupportCards(f.env);assert.equal(result.ok,true);assert.equal(result.edited,5);
 const edits=f.calls.filter(c=>c.method==='editMessageText');assert.equal(edits.length,5);
 for(const c of edits){
  assert.ok(MANAGERS.includes(c.body.chat_id));assert.ok(c.body.text.includes('Synthetic problem'));
  assert.ok(!c.body.text.includes(USERS[0]));assert.ok(!JSON.stringify(c.body).includes('tg://'));
  assert.equal(c.body.reply_markup.inline_keyboard.length>0,true);
 }
 assert.equal((await refreshPrivateSupportCards(f.env)).edited,0);
});

test('replying to one delivered case never silences another unanswered question for the same student',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const first=await f.add(USERS[0],'First question'),second=await f.add(USERS[0],'Second question');
 await enqueueSupportNotice(f.env,first);await enqueueSupportNotice(f.env,second);
 while((await drainSupportNotices(f.env)).attempted){}
 const route=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(MENTOR,first);
 await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE ticket_id=? AND status='delivered'").get(first).n,1);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE ticket_id=? AND status='delivered'").get(second).n,0);
 const remaining=f.raw.prepare("SELECT count(*) n FROM support_tickets t WHERE NOT EXISTS(SELECT 1 FROM support_reply_delivery d WHERE d.ticket_id=t.ticket_id AND status='delivered')").get().n;
 assert.equal(remaining,1);
});

test('reviewable live-test preparation targets only all five approved accounts without duplicate test notices',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);f.calls.length=0;
 assert.equal((await preparePrivateReplyTest(f.env)).sent,5);
 const cards=f.calls.filter(c=>c.body.text?.startsWith('📩'));
 assert.deepEqual(new Set(cards.map(c=>c.body.chat_id)),new Set(MANAGERS));
 assert.ok(cards.every(c=>c.body.text.includes('سؤال آزمایشی')));
 assert.equal((await preparePrivateReplyTest(f.env)).sent,0);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND kind='manager'").get(MENTOR);
 await f.run(f.context(MENTOR,{replyTo:route.message_id,text:'Synthetic preview response'}));
 const delivery=f.calls.filter(c=>c.method==='copyMessage');assert.equal(delivery.length,1);assert.equal(delivery[0].body.chat_id,OWNER_ID);
});

test('new accounts cannot use broadcast, delete, certificate assets or archive administration; the existing certificate-only command menu stays',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const info={id:424242,is_bot:true,first_name:'Synthetic',username:'Synthetic_bot'};
 const bot=createBot('synthetic-token',f.env,info,'test');f.calls.length=0;let seq=40000;
 for(const responder of [MENTOR,OTHER])for(const command of ['/broadcast','/delete','/certassets','/student_excel']){
  await bot.handleUpdate({update_id:seq++,message:{message_id:seq++,date:Math.floor(Date.now()/1000),
   from:{id:Number(responder),is_bot:false,first_name:'Support'},chat:{id:Number(responder),type:'private'},
   text:command,entities:[{type:'bot_command',offset:0,length:command.length}]}});
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_relay_jobs').get().n,0);
 assert.ok(!f.calls.some(c=>['deleteMessage','sendDocument','copyMessage'].includes(c.method)));
 const commandLists=f.calls.filter(c=>c.method==='setMyCommands');
 assert.ok(commandLists.every(c=>c.body.commands.every(command=>['start','help','cert'].includes(command.command))));
 assert.equal(isCertAdmin({from:{id:Number(OTHER)}}),true);
});

test('confirmed reply marks all five staff reports answered without changing the question or student controls',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const routes=f.raw.prepare("SELECT * FROM support_message_routes WHERE ticket_id=? AND kind='manager'").all(id);
 f.calls.length=0;await f.run(f.context(MENTOR,{replyTo:routes.find(r=>r.recipient_id===MENTOR).message_id}));
 const edits=f.calls.filter(c=>c.method==='editMessageReplyMarkup');assert.equal(edits.length,5);
 assert.deepEqual(new Set(edits.map(c=>c.body.chat_id)),new Set(MANAGERS));
 for(const c of edits){
  assert.ok(routes.some(r=>r.recipient_id===c.body.chat_id&&r.message_id===c.body.message_id));
  assert.ok(c.body.reply_markup.inline_keyboard.flat().every(b=>b.text==='✅ توسط (@samadiforex5) پاسخ داده شد'&&b.callback_data.startsWith('SUPANSWERED:')));
 }
 assert.ok(!f.calls.some(c=>c.method==='editMessageText'||c.method==='deleteMessage'));
 const student=f.raw.prepare("SELECT * FROM support_message_routes WHERE kind='student' AND ticket_id=?").get(id);
 assert.ok(!edits.some(c=>c.body.chat_id===student.recipient_id&&c.body.message_id===student.message_id));
 const other=routes.find(r=>r.recipient_id===OTHER),before=f.calls.length;
 const click=f.context(OTHER,{replyTo:other.message_id,callback:'SUPREPLY:'+other.nonce});
 await supportConversationCallback(click);assert.match(click.answers[0].text,/قبلاً ارسال/);
 assert.equal(f.calls.length,before,'stale button never opens a new answer draft');
 const badge=f.context(OTHER,{replyTo:other.message_id,callback:'SUPANSWERED:'+other.nonce});
 await supportConversationCallback(badge);assert.match(badge.answers[0].text,/قبلاً ارسال/);
 for(const c of [click,badge]){
  assert.match(c.answers[0].text,/توسط \(@samadiforex5\) پاسخ داده شد/);
  assert.equal(c.edits[0].reply_markup.inline_keyboard[0][0].text,'✅ توسط (@samadiforex5) پاسخ داده شد');
 }
 assert.ok(!JSON.stringify(f.calls.filter(c=>c.body.chat_id===USERS[0])).includes('samadiforex5'));
 await f.run(f.context(OTHER,{replyTo:other.message_id,text:'A second answer must not be sent'}));
 assert.equal(f.calls.filter(c=>c.method==='copyMessage').length,1);
});

test('failed or uncertain replies never deactivate another staff member’s report',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?").get(MENTOR,id);
 f.control.failed.add(USERS[0]);f.calls.length=0;await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 assert.ok(!f.calls.some(c=>c.method.startsWith('edit')));
 assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM support_card_updates').get().n,0);
 f.control.failed.clear();f.control.uncertain.add(USERS[0]);await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 assert.ok(!f.calls.some(c=>c.method.startsWith('edit')));
 const fake=f.context(OTHER,{replyTo:f.raw.prepare('SELECT message_id FROM support_message_routes WHERE recipient_id=?').get(OTHER).message_id,
   callback:'SUPANSWERED:'+f.raw.prepare('SELECT nonce FROM support_message_routes WHERE recipient_id=?').get(OTHER).nonce});
 await supportConversationCallback(fake);assert.match(fake.answers[0].text,/هنوز/);assert.equal(fake.edits.length,0);
});

test('answer controls synchronize by exact case, recover after an edit failure, and ignore revoked recipients',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const first=await f.add(USERS[0],'First case'),second=await f.add(USERS[0],'Other case');
 await enqueueSupportNotice(f.env,first);await enqueueSupportNotice(f.env,second);while((await drainSupportNotices(f.env)).attempted){}
 const route=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(MENTOR,first);
 f.control.editFailed.add(OTHER);f.calls.length=0;await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 const secondIds=new Set(f.raw.prepare('SELECT message_id FROM support_message_routes WHERE ticket_id=?').all(second).map(r=>r.message_id));
 assert.ok(!f.calls.some(c=>c.method.startsWith('edit')&&secondIds.has(c.body.message_id)));
 assert.equal(f.raw.prepare("SELECT state FROM support_card_updates WHERE recipient_id=? AND ticket_id=?").get(OTHER,first).state,'pending');
 f.control.editFailed.clear();f.calls.length=0;f.control.identities.set(MENTOR,'ChangedAfterAnswer');
 assert.equal((await drainAnsweredSupportCards(f.env,Date.now()+3600000)).updated,1);
 assert.equal(f.calls.filter(c=>c.method==='editMessageReplyMarkup').length,1);
 assert.equal(f.calls.find(c=>c.method==='editMessageReplyMarkup').body.reply_markup.inline_keyboard[0][0].text,
   '✅ توسط (@samadiforex5) پاسخ داده شد');
 assert.equal((await drainAnsweredSupportCards(f.env,Date.now()+3600000)).updated,0);
 const old=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(OTHER,first);
 await rememberSupportRoute(f.env,OTHER,9876543,'manager',USERS[0],first,old.cutoff_at,'f'.repeat(12));
 await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,'[]');f.calls.length=0;
 await drainAnsweredSupportCards(f.env,Date.now()+3600000);
 assert.equal(f.calls.length,0,'revoked accounts cannot receive update requests');
});

test('historical delivered replies and late drafts are reconciled without resending the student response',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(MENTOR,id);
 await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 f.raw.exec('DELETE FROM support_card_updates');f.calls.length=0;
 assert.equal((await reconcileAnsweredSupportCards(f.env)).updated,5);
 assert.ok(!f.calls.some(c=>c.method==='copyMessage'));
 await rememberSupportRoute(f.env,OTHER,9876542,'manager',USERS[0],id,route.cutoff_at);
 f.calls.length=0;assert.equal((await drainAnsweredSupportCards(f.env)).updated,1);
 const draft=f.calls.find(c=>c.method==='editMessageText');assert.ok(draft.body.text.includes('توسط (@samadiforex5) پاسخ داده شد'));
 assert.equal(draft.body.message_id,9876542);
});

test('multipart questions prioritize the actionable last card for every staff member before old parts and drafts',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add(USERS[0],'Long question '+ 'a'.repeat(6500));await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const routes=MANAGERS.map(manager=>f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=? ORDER BY message_id DESC LIMIT 1").get(manager,id));
 const clicked=f.context(MENTOR,{replyTo:routes.find(r=>r.recipient_id===MENTOR).message_id,callback:'SUPREPLY:'+routes.find(r=>r.recipient_id===MENTOR).nonce});
 await supportConversationCallback(clicked);f.calls.length=0;
 await f.run(f.context(MENTOR,{replyTo:routes.find(r=>r.recipient_id===MENTOR).message_id}));
 const edits=f.calls.filter(c=>c.method==='editMessageReplyMarkup');assert.equal(edits.length,5);
 for(const r of routes)assert.ok(edits.some(c=>c.body.chat_id===r.recipient_id&&c.body.message_id===r.message_id));
 assert.ok(f.raw.prepare("SELECT COUNT(*) n FROM support_card_updates WHERE state='pending'").get().n>0,'old non-actionable parts are persisted for later synchronization');
});

test('uneditable ForceReply prompts are removed only after delivery; question reports and student messages are preserved',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);const id=await f.add();
 await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?").get(MENTOR,id);
 await supportConversationCallback(f.context(MENTOR,{replyTo:route.message_id,callback:'SUPREPLY:'+route.nonce}));
 const draft=f.raw.prepare("SELECT * FROM support_message_routes WHERE ticket_id=? AND kind='manager' AND nonce IS NULL").get(id);
 f.control.uneditable.add(draft.message_id);f.calls.length=0;
 await f.run(f.context(MENTOR,{replyTo:route.message_id}));
 assert.ok(!f.calls.some(c=>c.method==='deleteMessage'));
 const result=await drainAnsweredSupportCards(f.env);assert.equal(result.failed,0);assert.equal(result.pending,0);
 const deletes=f.calls.filter(c=>c.method==='deleteMessage');assert.equal(deletes.length,1);
 assert.deepEqual(deletes[0].body,{chat_id:MENTOR,message_id:draft.message_id});
 const reports=f.raw.prepare("SELECT message_id FROM support_message_routes WHERE ticket_id=? AND nonce IS NOT NULL").all(id);
 assert.ok(!reports.some(r=>r.message_id===draft.message_id));
});

import { answerQuestion, guideCallback } from '../src/support.js';
import { getUserState } from '../src/db.js';
import { guidance, guideRows, guideReply } from '../src/support/guidance.js';
import { sendQuestionReport, dailyQuestions } from '../src/support/daily.js';
import { logAnswer } from '../src/ai/log.js';

test('empty support commands and support button ask for a real question without a ticket or a log',async t=>{
 const f=await fixture(t);
 const info={id:424242,is_bot:true,first_name:'Synthetic',username:'Synthetic_bot'};
 const bot=createBot('synthetic-token',f.env,info,'test');
 let seq=51;
  const before=f.calls.length;
 for(const text of ['/support','/SUPPORT@Synthetic_bot','💬 پشتیبانی','/support   ','سلام','سلام، وقتتون بخیر 🌹','درود','/support سلام 👋']){
  await bot.handleUpdate({update_id:seq++,message:{message_id:seq++,date:1,
   from:{id:Number(USERS[0]),is_bot:false,first_name:'Synthetic'},chat:{id:Number(USERS[0]),type:'private'},text}});
  const reply=f.calls.slice(before).filter(c=>c.method==='sendMessage').at(-1).body.text;
  assert.equal(reply,"سلام بزرگوار، وقتتون بخیر 🌹\nبفرمایید، چطور می‌تونم راهنمایی‌تون کنم؟");assert.doesNotMatch(reply,/منتور|هوش مصنوعی|۰۹|091|تیم/);
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM sqlite_master WHERE name='ai_log'").get().n,0);
 const ticket=await f.add(USERS[0],'/support');
 assert.equal(await enqueueSupportNotice(f.env,ticket),false);
 assert.equal((await sweepFollowup(f.env,Date.now()+12*3600000)).sent,0);
});

test('a real question after /support reaches owner first, users receive video not old human promises',async t=>{
 const f=await fixture(t); await registerFollowupManagers(f.env);f.calls.length=0;
 const c=f.context(USERS[0],{text:'/support نصب اکسپرت چطوریه؟'});
 c.replyWithChatAction=async()=>{};
 await answerQuestion(c,null,true,async(_,{question})=>{
  assert.equal(question,'نصب اکسپرت چطوریه؟');
  return {needsHuman:true,answer:'به پشتیبانی ارسال شد و طی ۲۴ ساعت کاری پاسخ می‌گیرید.'};
 });
 assert.equal(f.calls.find(c=>c.method==='sendMessage').body.chat_id,OWNER_ID);
 const reply=f.calls.filter(c=>c.method==='sendMessage').at(-1).body;
 assert.match(reply.text,/ویدیوی آموزش/);assert.doesNotMatch(reply.text,/منتور|۲۴|شماره/);
 assert.equal(reply.reply_markup.inline_keyboard[0][0].callback_data,'EXPERT_VIDEOS');
 const click=reply.reply_markup.inline_keyboard[1][0].callback_data;
 const other=f.context(USERS[1],{callback:click});
 await guideCallback(other);assert.match(other.answers[0],/تمام/);
 await guideCallback(f.context(USERS[0],{callback:click}));
 const next=f.calls.filter(c=>c.method==='sendMessage').at(-1).body;
 assert.match(next.text,/دانشجوی مجموعه آموزشی پیشرفته/);
 const yes=next.reply_markup.inline_keyboard[0][0].callback_data;
 await guideCallback(f.context(USERS[0],{callback:yes}));
 assert.match(f.calls.filter(c=>c.method==='sendMessage').at(-1).body.text,/منتور/);
 const replay=f.context(USERS[0],{callback:yes});
 await guideCallback(replay);assert.match(replay.answers[0],/تمام/);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,1);
});

test('free text and keyboard responses route non-students to the same tutorial without phone or mentor',async t=>{
 const f=await fixture(t);
 const c=f.context(USERS[0],{text:'روش واریز چیه؟'});
 c.replyWithChatAction=async()=>{};
 const run=async(text)=>{
  c.message.text=text;
  await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>({answer:'راهنمای آموزشی',needsHuman:false}));
  return f.calls.filter(c=>c.method==='sendMessage').at(-1).body;
 };
 assert.match((await run(c.message.text)).text,/واریز و برداشت/);
 assert.match((await run('من ویدیو رو دیدم نفهمیدم')).text,/دانشجوی/);
 const review=await run('نه');
 assert.doesNotMatch(review.text,/منتور|تماس|091/);assert.match(review.text,/دیگه/);
 assert.equal(review.reply_markup.inline_keyboard[0][0].callback_data,'BROKER_VID|DEPOSIT');
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
 assert.equal(f.raw.prepare('SELECT needs_human FROM ai_log').get().needs_human,0);
});

test('no premature referral, outdated KB suppressed, account issue gets contact and temporary outage can retry',async t=>{
 const f=await fixture(t);
 const unresolved={needsHuman:true,answer:'از منتورتون بپرسید'};
 const signup=await guidance(f.env,unresolved,'ثبت نام در بروکر');
 assert.equal(guideRows(signup)[0][0].callback_data,'BROKER_VID|SIGNUP');
 assert.doesNotMatch(signup.answer,/منتور|تماس/);
 const watched=await guidance(f.env,unresolved,'ویدیوی اکسپرت رو دیدم ولی متوجه نشدم');
 assert.equal(watched.step,'student');
 assert.match(guideReply(watched,'بله').answer,/منتور/);
 assert.equal(guideReply(watched,'شاید').step,'student');
 assert.equal(guideReply({...watched,expires:1},'بله'),null);
 assert.doesNotMatch(guideReply(watched,'خیر').answer,/منتور|تماس/);
 const fallback=await guidance(f.env,unresolved,'واریز کردم پول نرسید');
 assert.match(fallback.answer,/09121575569/);assert.match(fallback.answer,/یکشنبه تا جمعه/);
 assert.doesNotMatch((await guidance(f.env,null,'چطور راهنمایی بگیرم؟')).answer,/تماس|منتور/);
 assert.doesNotMatch((await guidance(f.env,unresolved,'ویدیو رو دیدم نفهمیدم')).answer,/تماس|منتور/);
});

test('private daily workbook excludes bare support, pages all questions, respects Tehran midnight and sends once',async t=>{
 const f=await fixture(t);
 const now=Date.parse('2026-12-16T20:32:00Z');
 await logAnswer(f.env,{userId:USERS[0],question:'/support',answer:'old',needsHuman:true});
 f.raw.exec("UPDATE ai_log SET created_at='2026-12-16T10:31:00.000Z'");
 const add=f.raw.prepare('INSERT INTO ai_log(telegram_user_id,question,answer,needs_human,vote,created_at) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<215;i++) add.run(USERS[i%2],'سؤال '+i,'synthetic',1,null,'2026-12-16T10:00:00.000Z');
 add.run(USERS[0],'startIn','private@example.com',0,-1,'2026-12-15T20:30:00.000Z');
 add.run(USERS[0],'endOut','bad',0,1,'2026-12-16T20:30:00.000Z');
 const calls=[],original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{
  if(!String(url).endsWith('/sendDocument'))return original(url,init);
  calls.push(init.body);return Response.json({ok:true,result:{message_id:99}});
 };
 await Promise.all(Array.from({length:5},()=>sendQuestionReport(f.env,now)));
 await sendQuestionReport(f.env,now+6*60000);
 assert.equal(calls.length,1);
 const doc=calls[0];
 assert.equal(doc.get('chat_id'),OWNER_ID);
 assert.equal(doc.get('protect_content'),'true');
 assert.match(doc.get('caption'),/216 پیام از 2 کاربر/);
 assert.match(doc.get('caption'),/2026-12-16/);
 const xml=await doc.get('document').text();
 assert.match(xml,/startIn/);assert.match(xml,/سؤال 214/);
 assert.doesNotMatch(xml,/endOut|\/support|private@example|900000000/);
 let delivered=0;
 for(const [id,chat,type] of [[OWNER_IDS[1],OWNER_IDS[1],'private'],[OWNER_ID,'-1','group'],[MENTOR,OWNER_ID,'private'],[OWNER_ID,OWNER_ID,'private']]){
  await dailyQuestions({...f.context(id,{chat,type}),replyWithDocument:async()=>delivered++});
 }
 assert.equal(delivered,1);
});

function backdate(f,id,ms){
 for(const table of ['support_tickets','crm_support_tickets'])
  f.raw.prepare('UPDATE '+table+' SET created_at=? WHERE ticket_id=?').run(new Date(ms).toISOString(),id);
}

test('one delivered reply retires earlier conversation reminders for all five, keeping separate tickets and new messages',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const now=Date.now();
 const first=await f.add(USERS[0],'First question');
 backdate(f,first,now-25*60000);
 await enqueueSupportNotice(f.env,first);await drainSupportNotices(f.env);
 const staff=f.raw.prepare("SELECT message_id FROM support_message_routes WHERE recipient_id=? AND ticket_id=?").get(MENTOR,first);
 const others=[];
 for(let n=0;n<7;n++){
  const another=await f.add(USERS[0],'Older message '+n);
  backdate(f,another,now-(20-n)*60000);
  others.push(another);
 }
 await enqueueSupportNotice(f.env,others[0]); // pending when the reply lands
 await f.run(f.context(MENTOR,{replyTo:staff.message_id}));
 f.calls.length=0;
 assert.equal((await sweepFollowup(f.env,now+3*3600000)).sent,0);
 assert.equal((await drainSupportNotices(f.env)).sent,0);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM support_reply_delivery WHERE status='delivered'").get().n,1);
 assert.equal(f.raw.prepare("SELECT COUNT(*) n FROM support_tickets").get().n,8);
 const fresh=await f.add(USERS[0],'New after answer');
 backdate(f,fresh,Date.now()+1000);
 await enqueueSupportNotice(f.env,fresh);
 assert.equal((await drainSupportNotices(f.env)).sent,5);
 const later=Date.now()+4*3600000;
 assert.equal((await sweepFollowup(f.env,later)).sent,0);
 assert.equal((await sweepFollowup(f.env,later+1)).sent,0);
 assert.ok(f.calls.filter(c=>c.method==='sendMessage').every(c=>c.body.text.includes('New after answer')));
});

test('reply during initial notice delivery stops the remaining recipients and prevents stale retries',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);f.calls.length=0;
 const mock=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{
  const res=await mock(url,init);
  if(JSON.parse(init.body).text?.startsWith('📩'))
   f.raw.prepare("INSERT OR IGNORE INTO support_reply_delivery VALUES(1,?,?,'delivered',?,?)")
    .run(id,USERS[0],new Date().toISOString(),new Date().toISOString());
  return res;
 };
 assert.equal((await drainSupportNotices(f.env)).sent,1);
 assert.equal((await drainSupportNotices(f.env,Date.now()+3600000)).sent,0);
 assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,1);
});

test('unconfirmed reply only pauses queued notices briefly, failed delivery restores them',async t=>{
 const f=await fixture(t);const id=await f.add();const now=Date.now();
 backdate(f,id,now-20*60000);
 await enqueueSupportNotice(f.env,id);
 f.raw.prepare("INSERT INTO support_reply_delivery VALUES(1,?,?,'pending',?,NULL)").run(id,USERS[0],new Date(now).toISOString());
 assert.equal((await drainSupportNotices(f.env,now)).sent,0);
 assert.equal((await sweepFollowup(f.env,now)).sent,0);
 f.raw.exec("UPDATE support_reply_delivery SET status='failed'");
 assert.equal((await drainSupportNotices(f.env,now+180000)).sent,1);
 assert.equal((await sweepFollowup(f.env,now+180000)).sent,0);
});

test('the successful sender is shown on all five private cards, including the owner and reply-only roles',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 for(const [i,manager] of MANAGERS.entries()){
  const id=await f.add(USERS[i]);await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
  const route=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(manager,id);
  const c=f.context(manager,{replyTo:route.message_id});
  if(i===2){delete c.message.text;c.message.document={file_id:'document'};}
  f.calls.length=0;await f.run(c);
  const edits=f.calls.filter(c=>c.method==='editMessageReplyMarkup');
  assert.equal(edits.length,5);
  assert.deepEqual(new Set(edits.map(c=>c.body.chat_id)),new Set(MANAGERS));
  const name=f.control.identities.get(manager);
  for(const e of edits){
   const b=e.body.reply_markup.inline_keyboard[0][0];
   assert.equal(b.text,'✅ توسط (@'+name+') پاسخ داده شد');
   assert.match(b.callback_data,/^SUPANSWERED:[0-9a-f]{12}$/);
  }
  const out=f.calls.filter(c=>c.method==='copyMessage');
  assert.equal(out.length,1);assert.equal(out[0].body.chat_id,USERS[i]);
  assert.ok(!JSON.stringify(out[0].body.reply_markup).includes(name));
 }
});

test('only the confirmed sender gets credit after failure and a simultaneous reply',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const respond=manager=>f.run(f.context(manager,{replyTo:f.raw.prepare(
  "SELECT message_id FROM support_message_routes WHERE recipient_id=? AND ticket_id=?").get(manager,id).message_id}));
 f.control.failed.add(USERS[0]);await respond(MENTOR);f.control.failed.clear();f.calls.length=0;
 assert.equal(await deliveredSupportReply(f.env,id),null);
 await Promise.all([respond(OTHER),respond(OWNER_ID)]);
 const sent=f.calls.filter(c=>c.method==='copyMessage');assert.equal(sent.length,1);
 const expected='@'+f.control.identities.get(sent[0].body.from_chat_id);
 const record=await deliveredSupportReply(f.env,id);
 assert.equal(record.manager_label,expected);assert.equal(record.manager_id,sent[0].body.from_chat_id);
 assert.equal(f.calls.filter(c=>c.method==='editMessageReplyMarkup' &&
  c.body.reply_markup.inline_keyboard[0][0].text==='✅ توسط ('+expected+') پاسخ داده شد').length,5);
});

test('display name fallback is safe, and a stale reply cannot replace the author or re-open a case',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=who=>f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(who,id);
 const ctx=f.context(OWNER_ID,{replyTo:route(OWNER_ID).message_id});
 ctx.from={id:Number(OWNER_ID),first_name:'مهدی',last_name:'حسینی'};
 await f.run(ctx);assert.equal((await deliveredSupportReply(f.env,id)).manager_label,'مهدی حسینی');
 f.calls.length=0;
 await f.run(f.context(OTHER,{replyTo:route(OTHER).message_id}));
 assert.equal(f.calls.some(c=>c.method==='copyMessage'),false);
 assert.match(f.calls.at(-1).body.text,/توسط \(مهدی حسینی\) پاسخ داده شد/);
 assert.equal(responderLabel({id:7777,first_name:'\u202E\n+55555'}),null);
 assert.equal(responderLabel({username:'invalid@id',first_name:'Samadi\nForex'}),'Samadi Forex');
 assert.equal(responderLabel({username:'Hello_24',first_name:'Wrong'}),'@Hello_24');
 const stolen=f.context(USERS[0],{replyTo:route(OTHER).message_id,callback:'SUPANSWERED:'+route(OTHER).nonce});
 await supportConversationCallback(stolen);
 assert.ok(!JSON.stringify(stolen.answers).includes('مهدی'));assert.equal(stolen.edits.length,0);
});

test('one old ticket is labelled by the confirmed sender ID only, with no student delivery or new notifications',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 const id=await f.add();await enqueueSupportNotice(f.env,id);await drainSupportNotices(f.env);
 const route=f.raw.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND ticket_id=?').get(OWNER_ID,id);
 await f.run(f.context(OWNER_ID,{replyTo:route.message_id}));
 f.raw.exec('UPDATE support_relay_jobs SET manager_label=NULL');f.calls.length=0;
 const ref=await supportCaseReference(id);
 assert.equal((await labelPreviousAnswer(f.env,'not-a-reference')).ok,false);
 assert.equal((await labelPreviousAnswer(f.env,await supportCaseReference('different'))).ok,false);
 assert.equal(f.calls.length,0);
 const result=await labelPreviousAnswer(f.env,ref);
 assert.deepEqual(result,{ok:true,attempted:5,updated:5,missing:0,failed:0});
 const edits=f.calls.filter(c=>c.method==='editMessageReplyMarkup');
 assert.deepEqual(new Set(edits.map(c=>c.body.chat_id)),new Set(MANAGERS));
 for(const edit of edits)assert.equal(edit.body.reply_markup.inline_keyboard[0][0].text,'✅ توسط (@Mehdi21fx) پاسخ داده شد');
 assert.ok(!f.calls.some(c=>['sendMessage','copyMessage','deleteMessage'].includes(c.method)));
 assert.equal((await labelPreviousAnswer(f.env,ref)).attempted,0);
});

test('upgrading the previous relay schema preserves legacy rows and tolerates another cold start',async t=>{
 const f=await fixture(t);
 f.raw.exec("ALTER TABLE support_relay_jobs DROP COLUMN manager_label; INSERT INTO support_relay_jobs(source_key,ticket_id,user_id,manager_id,state,created_at) VALUES('test','legacy','1','2','delivered','2026-01-01')");
 for(let i=0;i<2;i++)await ensureSupportRoutes({...f.env,DB:{...f.env.DB}});
 const old=f.raw.prepare('SELECT manager_id,manager_label FROM support_relay_jobs WHERE source_key=?').get('test');
 assert.equal(old.manager_id,'2');assert.equal(old.manager_label,null);
});

const reportEnd=Date.parse('2026-12-24T14:00:00+03:30');
const aliases={owner:'آرش',samadiforex1:'آرش',sbhnsmdd:'سینا',samadiforex5:'پارسا',samadiforex3:'علی رضا'};
function checkManagerFrame(r,greeting){
 const border='🔴 🔴 🔴 🔴 🔴', title='توجه، توجه | گزارش روزانهٔ پشتیبانی';
 assert.ok(r.text.startsWith(border+'\n'+title+'\n\n'+greeting));
 assert.ok(r.text.endsWith('ممنونم از همکاریت. سپاسگزارتم. 💚\n\n'+border));
 assert.equal(r.entities.length,1);
 const [{type,offset,length}]=r.entities;
 assert.equal(type,'bold');
 assert.equal(r.text.slice(offset,offset+length),title);
}
const reports=f=>f.calls.filter(c=>c.method==='sendMessage').map(c=>c.body);
async function reportFixture(t){
 const f=await fixture(t);
 await registerFollowupManagers(f.env);f.calls.length=0;
 return f;
}

test('dedicated 14:00 Tehran trigger and late recovery use the same 24h slot, every day',async t=>{
 const f=await reportFixture(t);
 const config=fs.readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');
 assert.ok(JSON.parse(config.match(/^crons = (.*)$/m)[1]).includes(MANAGER_REPORT_CRON));
 assert.equal(MANAGER_REPORT_CRON,'30 10 * * *');
 assert.equal(managerReportSlot(reportEnd-1),null);
 assert.equal(managerReportSlot(reportEnd+3600000),null);
 assert.deepEqual(managerReportSlot(reportEnd+3599999),managerReportSlot(reportEnd));
 assert.equal(managerReportSlot(reportEnd).start,reportEnd-86400000);
 await sendManagerReports(f.env,reportEnd-1);
 await sendManagerReports(f.env,reportEnd+3600000);
 assert.equal(f.calls.length,0);
 const worker=(await import('../src/worker.js')).default, work=[];
 await worker.scheduled({cron:MANAGER_REPORT_CRON,scheduledTime:reportEnd},f.env,{waitUntil:p=>work.push(p)});
 await Promise.all(work);
 assert.equal(reports(f).length,5);
 assert.ok(reports(f).every(r=>r.text.includes('پیام جدیدی به تیم پشتیبانی نرسید')));
 for(const n of [1,10,200]){
   const day=managerReportSlot(reportEnd+n*86400000);
   assert.equal(day.start,reportEnd+(n-1)*86400000);
   assert.equal((await sendManagerReports(f.env,day.end)).sent,5);
 }
});

test('one confirmed support ticket to five admins gives credit only to its sender, with private greetings',async t=>{
 t.mock.timers.enable({apis:['Date'],now:reportEnd-120000});
 const f=await reportFixture(t);
 const ticket=await f.add(USERS[0],'Private question');
 await enqueueSupportNotice(f.env,ticket);await drainSupportNotices(f.env);
 const route=f.raw.prepare("SELECT * FROM support_message_routes WHERE recipient_id=? AND kind='manager'").get(MENTOR);
 await f.run(f.context(MENTOR,{replyTo:route.message_id,text:'Private response'}));
 assert.equal(f.raw.prepare('SELECT COUNT(delivered_at) AS n FROM support_notice_jobs').get().n,5);
 f.calls.length=0;
 assert.deepEqual(await setManagerReportNames(f.env,aliases),{ok:true,verified:5});
 const status=await managerReportStatus(f.env,reportEnd);
 assert.equal(status.personalized,5);
 assert.doesNotMatch(JSON.stringify(status),/آرش|پارسا|سینا|علی رضا|samadiforex/);
 assert.equal(status.consistent,true);assert.equal(status.recipients,5);
 assert.equal(f.calls.length,0);
 await Promise.all(Array.from({length:10},()=>sendManagerReports(f.env,reportEnd)));
 await sendManagerReports({...f.env,DB:{...f.env.DB}},reportEnd+120000);
 const sends=reports(f);
 assert.equal(sends.length,5);assert.deepEqual(new Set(sends.map(r=>r.chat_id)),new Set(MANAGERS));
 for(const r of sends){
   assert.ok(r.protect_content && !r.reply_markup);
   const ownName=aliases[r.chat_id===OWNER_ID?'owner':f.control.identities.get(r.chat_id)];
   checkManagerFrame(r,'سلام '+ownName+' عزیز');
   for(const other of Object.values(aliases))if(other!==ownName)assert.ok(!r.text.includes(other));
   assert.match(r.text,/۱ پیام جدید/);
   assert.match(r.text,r.chat_id===MENTOR?/شما به ۱ مورد/:/پیام‌های جدید · ۰/);
   assert.match(r.text,/آقای حسینی/);
   assert.doesNotMatch(r.text,/Private|TCK|9000000|Synthetic/);
   assert.doesNotMatch(r.text,/@/);
 }
});

test('first successful card and first successful reply determine credit at the boundary, including older messages',async t=>{
 const f=await reportFixture(t), {start,end}=managerReportSlot(reportEnd), iso=ms=>new Date(ms).toISOString();
 const card=f.raw.prepare("INSERT INTO support_notice_jobs(ticket_id,recipient_id,state,message_id,created_at,delivered_at) VALUES(?,?,?,?,?,?)");
 const notice=(key,at,id=MENTOR,delivered=at)=>card.run(key,id,'delivered',10,iso(at),delivered===null?null:iso(delivered));
 notice('old',start-1);notice('old',start,OTHER);notice('rollover',start-100,MENTOR,start);
 notice('on-time',end-1);notice('future',end);notice('legacy',start,MENTOR,null);
 notice('test',start);
 await writeConfig(f.env,'support_reply_preview_171','test');
 card.run('missing',OTHER,'failed',null,iso(start),null);
 const delivery=f.raw.prepare("INSERT INTO support_reply_delivery VALUES(?,?,?,'delivered',?,?)");
 const relay=f.raw.prepare("INSERT INTO support_relay_jobs(source_key,ticket_id,user_id,manager_id,state,crm_message_id,created_at) VALUES(?,?,?,?,?,?,?)");
 function answer(n,key,who,at,state='delivered'){
   delivery.run(n,key,'100',iso(at),iso(at));relay.run('src'+n,key,'100',who,state,n,iso(at));
 }
 answer(1,'old',OTHER,start);
 answer(2,'rollover',MENTOR,start+1);answer(3,'rollover',OTHER,start+2);
 answer(4,'legacy',MENTOR,end);
 answer(5,'on-time',MENTOR,end-1,'failed');
 answer(6,'test',MENTOR,end-1);answer(7,'missing',OTHER,start);
 const stats=await managerCounts(f.env,{start,end},await followupResponders(f.env));
 assert.deepEqual({...stats.get(MENTOR)},{id:MENTOR,total:3,answered:1,earlier:0});
 assert.deepEqual({...stats.get(OTHER)},{id:OTHER,total:3,answered:0,earlier:1});
 await sendManagerReports(f.env,reportEnd+120000);
 assert.match(reports(f).find(r=>r.chat_id===OTHER).text,/روزهای قبل · ۱/);
 const next=await managerCounts(f.env,{start:end,end:end+86400000},await followupResponders(f.env));
 assert.deepEqual({...next.get(MENTOR)},{id:MENTOR,total:1,answered:0,earlier:1});
});

test('report retries only explicit failures and skips ambiguous delivery on recovery',async t=>{
 const f=await reportFixture(t);
 f.control.failed.add(MENTOR);f.control.uncertain.add(OTHER);
 assert.equal((await sendManagerReports(f.env,reportEnd)).sent,3);
 f.control.failed.clear();f.control.uncertain.clear();f.calls.length=0;
 await sendManagerReports(f.env,reportEnd+30000);assert.equal(reports(f).length,0);
 await sendManagerReports(f.env,reportEnd+120000);
 assert.deepEqual(reports(f).map(r=>r.chat_id),[MENTOR]);
});

test('disabled, unverified, foreign or revoked recipients cannot receive a manager report',async t=>{
 const f=await reportFixture(t);
 const allowed=await followupResponders(f.env);
 await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,JSON.stringify([
   {...allowed[1],verified_at:null},{...allowed[2],username:'foreign'},allowed[3],allowed[3],{...allowed[4],id:'-100123'}
 ]));
 const original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{
   if(url.endsWith('/getChatMember') && String(JSON.parse(init.body).user_id)===MENTOR)
     await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,'[]');
   return original(url,init);
 };
 await sendManagerReports(f.env,reportEnd);
 assert.deepEqual(reports(f).map(r=>r.chat_id),[OWNER_ID]);
 await writeConfig(f.env,FOLLOWUP_KEY,JSON.stringify({enabled:false}));
 await sendManagerReports(f.env,reportEnd+86400000);
 assert.equal(reports(f).length,1);
});

test('report names follow numeric accounts independently of list order and never add a recipient',async t=>{
 const f=await reportFixture(t);
 const team=await followupResponders(f.env);
 assert.deepEqual(await setManagerReportNames(f.env,aliases),{ok:true,verified:5});
 for(const bad of [{...aliases,outsider:'مینا'},{...aliases,owner:'@example'},{...aliases,sbhnsmdd:'سمیرا\nمینا'},{}])
   assert.equal((await setManagerReportNames(f.env,bad)).ok,false);
 const reordered=team.slice(1).reverse();
 [reordered[0].username,reordered[1].username]=[reordered[1].username,reordered[0].username];
 await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,JSON.stringify(reordered));
 await sendManagerReports(f.env,reportEnd);
 assert.equal(reports(f).length,5);
 for(const r of reports(f)){
   const name=aliases[r.chat_id===OWNER_ID?'owner':f.control.identities.get(r.chat_id)];
   checkManagerFrame(r,'سلام '+name+' عزیز');
 }
 assert.equal(f.calls.filter(c=>c.method==='getChat').length,0);
});

test('stored names cannot restore a revoked account, include students or change reply-only roles',async t=>{
 const f=await reportFixture(t);
 const team=await followupResponders(f.env);
 await setManagerReportNames(f.env,aliases);
 const allowed=team.slice(1).filter(m=>m.id!==MENTOR);
 await writeConfig(f.env,FOLLOWUP_MANAGERS_KEY,JSON.stringify([...allowed,
   {id:USERS[0],username:'student',verified_at:'yes'},
   {id:USERS[1],username:'samadiforex5'}]));
 assert.equal((await setManagerReportNames(f.env,aliases)).ok,false);
 await sendManagerReports(f.env,reportEnd);
 assert.deepEqual(new Set(reports(f).map(r=>r.chat_id)),new Set([OWNER_ID,...allowed.map(m=>m.id)]));
 assert.ok(!f.calls.some(c=>[MENTOR,...USERS].includes(c.body.user_id)));
 assert.ok(!isOwner({from:{id:Number(OTHER)}}));
});

test('missing private names and unauthorized updates fall back safely without Telegram handles',async t=>{
 const f=await reportFixture(t);
 const worker=(await import('../src/worker.js')).default;
 const url='https://test.example/admin/support-followup?action=report-names';
 for(const [headers,status] of [[{},[401,403]], [{"x-admin-key":"synthetic"},[400]]]){
   const res=await worker.fetch(new Request(url,{method:'POST',headers}),{...f.env,ADMIN_KEY:'synthetic'},{});
   assert.ok(status.includes(res.status),'unexpected HTTP '+res.status);
 }
 assert.equal(f.calls.length,0);
 await sendManagerReports(f.env,reportEnd);
 assert.equal(reports(f).length,5);
 for(const r of reports(f)){checkManagerFrame(r,'سلام همکار عزیز');assert.ok(!r.text.includes('@'));}
});

test('answer, guidance click, unresolved case and exact repeats are distinct',async t=>{
 const f=await fixture(t); await registerFollowupManagers(f.env);
 async function send(text,res={answer:'راهنمای معتبر',needsHuman:false}){
   const c=f.context(USERS[0],{text}); c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>res);
   return f.calls.filter(c=>c.method==='sendMessage' && c.body.chat_id===USERS[0]).at(-1).body;
 }
 const tickets=()=>f.raw.prepare('SELECT * FROM support_tickets').all();
 const answer=await send('نحوه نصب اکسپرت چیه؟');
 const click=answer.reply_markup.inline_keyboard.flat().find(b=>b.callback_data.endsWith(':watched'));
 await guideCallback(f.context(USERS[0],{callback:click.callback_data}));
 assert.equal(tickets().length,0);
 assert.equal(f.raw.prepare('SELECT needs_human FROM ai_log').get().needs_human,0);
 await send('ای دی پشتیبان چیه ؟',{needsHuman:true});
 await send('راهنمای دوره',{answer:'برای ورود، منوی دوره را انتخاب کنید.\n@sobhansforex',needsHuman:false});
 assert.equal(tickets().length,0);
 await send('سوال من جواب داده نشد');
 assert.equal(tickets().length,1);assert.match(tickets()[0].message,/راهنمای دوره/);
 await send('واریز کردم ولی پول نرسید');
 await send('واریز کردم ولی پول نرسید');
 assert.equal(tickets().length,2);
 await send('واریز کردم ولی پول نرسید و حسابم مسدود شد');
 assert.equal(tickets().length,3);
 await send('شکایت دارم');
 assert.equal(tickets().length,4);
 await send('لایسنس به دستم نرسیده');
 assert.equal(tickets().length,4);
});

test('simple questions never page a manager, even during model errors',async t=>{
 const f=await fixture(t);
 for(const text of ['دوره منتورینگ','Soft for fx','آیدی پشتیبانی لایسنس چیه؟','اینایی که فرستادی واسه موبایلم هست','نه فقط بهم بگو برای اندرویدم هست']){
   const c=f.context(USERS[0],{text}); c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>null);
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM ai_log WHERE needs_human=0').get().n,5);
});

test('clarification never buries concrete follow-ups or financial incidents',async t=>{
 const f=await fixture(t); await registerFollowupManagers(f.env);
 const user=USERS[2];
 for(const text of ['شکایت دارم، آیدی پشتیبان چیه؟','ویدیو رو دیدم ولی هنوز مشکل دارم','برای انتقال با vpn پولم کسر شد ولی نرسید','بفرست برای پشتیبانی']){
   const c=f.context(user,{text}); c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>({answer:'یک پاسخ کلی',needsHuman:false}));
   const id=f.raw.prepare('SELECT ticket_id FROM support_tickets WHERE message LIKE ?').get('%'+text).ticket_id;
   const targets=f.raw.prepare("SELECT recipient_id FROM support_notice_jobs WHERE ticket_id=? AND state='delivered'").all(id);
   assert.deepEqual(targets.map(r=>r.recipient_id).sort(),[...MANAGERS].sort());
 }
});

test('223 local help stays truthful, opens verified destinations and keeps contact data private',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);
 async function send(text){
   const c=f.context(USERS[0],{text}); c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>({answer:'اطلاعات شما ثبت شد و همکاران ما تماس خواهند گرفت.',needsHuman:false}));
   return f.calls.filter(c=>c.method==='sendMessage' && c.body.chat_id===USERS[0]).at(-1).body;
 }
 const entry=await send('چطور حساب ریل باز کنم؟');
 assert.match(entry.text,/بروکر معتمد.*\n+.*تسلط/);
 assert.ok(entry.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='BROKER_VID|SIGNUP'));
 for(const [text,keys] of [
   ['من اموزش ثبت نام در بروکر حساب دمو در متاتریدر میخام',['SIGNUP']],
   ['فیلم واریز و برداشت رو می‌خوام',['DEPOSIT']],
   ['آموزش افتتاح حساب واقعی و واریز و برداشت',['SIGNUP','DEPOSIT']],
 ]){
   const msg=await send(text);
   assert.deepEqual(msg.reply_markup.inline_keyboard.flat().map(b=>b.callback_data).filter(d=>d?.startsWith('BROKER_VID|')),keys.map(k=>'BROKER_VID|'+k));
   assert.doesNotMatch(msg.text,/دوره مقدماتی/);
 }
 for(const q of ['سافت فور اف ایکس رو چجوری نصب کنم؟','Soft for fx','نصبش چطوریه؟','Soft4FX لایسنس میخواد؟']){
   const r=await send(q);assert.match(r.text,/راهنمای تخصصی/);
   assert.ok(r.reply_markup.inline_keyboard.flat().some(b=>b.url==='https://soft4fx.com/contact.php'));
 }
 for(const q of ['۰۱۲۳۴۵','اطلاعات من رو گرفتید؟'])assert.doesNotMatch((await send(q)).text,/ثبت شد|تماس خواهند گرفت/);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM ai_log WHERE question LIKE '%۰۱۲۳۴۵%'").get().n,0);
 assert.match((await send('برای انتقال vpn روشن باشه بهتره یا تاثیری نداره؟')).text,/بروکر معتمد[\s\S]*صرافی[\s\S]*تراست ولت/);
 assert.match((await send('صرافی')).text,/صرافی.*خاموش/);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
});

test('223 extra details update the same five cards, keeping their reply buttons private',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);f.calls.length=0;
 const ask=async (text)=>{
   const c=f.context(USERS[0],{text});c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>({answer:'توضیح',needsHuman:false}));
 };
 await ask('کشور را ایران انتخاب کردم ولی در فیلم گفتند با VPN وارد بشید این تناقض هست برای ثبت نام');
 await ask('سوال من جواب داده نشد');
 const old=f.calls.filter(c=>MANAGERS.includes(c.body.chat_id)&&c.method==='sendMessage');
 assert.equal(old.length,5);
 await ask('مشکلم اینه که برای ثبت نام کشور ایران هست ولی با VPN تناقض داره');
 const edits=f.calls.filter(c=>c.method==='editMessageText');
 assert.equal(edits.length,5);
 for(const edit of edits){
   const original=old.find(x=>x.body.chat_id===edit.body.chat_id);
   assert.equal(original.result.message_id,edit.body.message_id);
   assert.deepEqual(original.body.reply_markup,edit.body.reply_markup);
   assert.match(edit.body.text,/توضیح تکمیلی کاربر/);
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM crm_support_tickets').get().n,1);
 assert.match(f.raw.prepare('SELECT message FROM crm_support_tickets').get().message,/مشکلم اینه/);
 await ask('آیدی پشتیبان چیه؟');
 assert.equal(f.calls.filter(c=>c.method==='editMessageText').length,5);
 await ask('واریز کردم ولی مبلغ نرسید');
 assert.equal(f.raw.prepare('SELECT count(*) n FROM crm_support_tickets').get().n,2);
});

test('223 follow-up cannot change a different account or closed ticket, and failed edits fall back to a visible alert',async t=>{
 const {extendSupportCase}=await import('../src/support/conversation.js');
 const f=await fixture(t); await registerFollowupManagers(f.env);
 async function send(text){
   const c=f.context(USERS[0],{text}); c.replyWithChatAction=async()=>{};
   await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>({answer:'در چه مرحله‌ای؟',needsHuman:false}));
 }
 await send('از اکسپرت شکایت دارم');
 const id=f.raw.prepare('SELECT ticket_id FROM support_tickets').get().ticket_id;
 assert.equal(await extendSupportCase(f.context(USERS[1]),id,'unauthorized'),false);
 f.control.editFailed=new Set(MANAGERS);
 await send('توضیح تکمیلی اکسپرت خطا داشت');
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,2);
 f.raw.prepare("UPDATE crm_support_tickets SET status='حل شده' WHERE ticket_id=?").run(id);
 assert.equal(await extendSupportCase(f.context(USERS[0]),id,'closed'),false);
 await send('حسابم هک شد');
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,3);
});

test('223 follow-up on transfer policy survives a long gap without presuming a provider',async()=>{
 const {triage}=await import('../src/support/triage.js');
 const t=triage('برای واریز و برداشت vpn لازمه؟');
 assert.ok(t.transferUntil>Date.now()+10*3600000);
 const follow=triage('برای انتقال VPN روشن باشه بهتره یا تاثیری نداره؟',[],t.transferUntil);
 assert.notEqual(follow.answer,t.answer);
 assert.match(follow.answer,/تغییر IP/);
 assert.equal(triage('حساب ریل دارم معامله باز نمیشه'),null);
 assert.equal(triage('برای واریز با vpn پولم نرسید'),null);
});

test('224 connection advice stays scoped to academy providers and skips failed transfers',async()=>{
 const {triage}=await import('../src/support/triage.js');
 assert.match(triage('برای بروکر IP ثابت میخواد؟').answer,/نیازی به IP ثابت ندارید/);
 assert.match(triage('برای Trust Wallet vpn لازمه؟').answer,/از VPN استفاده کنید/);
 assert.match(triage('برای صرافی و تراست ولت VPN لازمه؟').answer,/خاموش.*\n.*استفاده کنید/);
 assert.doesNotMatch(triage('صرافی خارجی VPN میخواد؟').answer,/خاموش کنید/);
 assert.equal(triage('آموزش واریز رو دیدم ولی پولم نرسید'),null);
 assert.equal(triage('حساب دمو دارم چطور به سرور وصل بشم؟'),null);
 assert.match(triage('تاییدیه حساب ریل چقدر طول میکشه؟').answer,/میانگین.*۶ ماه/);
});

test('226 receipt and license issues use one private contact only, payment disputes and ignored requests still notify',async t=>{
 const f=await fixture(t); await registerFollowupManagers(f.env); f.calls.length=0;
 const ask=async (i,text)=>{
  const c=f.context(USERS[i],{text}); c.replyWithChatAction=async()=>{};
  await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>null);
  return f.calls.filter(x=>x.method==='sendMessage' && x.body.chat_id===USERS[i]).at(-1).body;
 };
 const notices=()=>f.calls.filter(x=>x.method==='sendMessage' && MANAGERS.includes(x.body.chat_id));
 const tickets=()=>f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n;
 for(const [i,q] of ['لایسنس دوره رو چطور بگیرم؟','لپ تاپم رو عوض کردم دوره رو نمیاره','شهریه رو واریز کردم','رسید پرداخت دوره رو کجا ارسال کنم؟','دفعات مجاز استفاده از لایسنس تموم شده','لایسنس به دستم نرسیده'].entries()){
  const m=await ask(i,q);
  assert.match(m.text,/@samadiforex/,q);
  assert.ok(m.reply_markup.inline_keyboard.flat().some(b=>b.url==='https://t.me/samadiforex'),q);
 }
 assert.equal(notices().length,0); assert.equal(tickets(),0);
 for(const [i,q] of ['به پشتیبانی لایسنس پیام دادم جواب ندادن','جواب ندادن','مبلغ دوره از حسابم کسر شد ولی نرسید','دوره رو پرداخت کردم لطفا پیگیری کنید','از پشتیبانی لایسنس شکایت دارم'].entries()){
  await ask(i,q);assert.equal(tickets(),i+1,q);assert.equal(notices().length,5*(i+1),q);
 }
 assert.deepEqual(new Set(notices().map(x=>x.body.chat_id)),new Set(MANAGERS));
});
test('226 replies to a previous staff message still separate license requests from complaints',async t=>{
 const f=await fixture(t);await registerFollowupManagers(f.env);f.calls.length=0;
 const id=USERS[0];
 await rememberSupportRoute(f.env,id,9876543,'student',id,'old',new Date().toISOString());
 await f.run(f.context(id,{replyTo:9876543,text:'دریافت لایسنس دوره'}));
 assert.match(f.calls.at(-1).body.text,/@samadiforex/);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,0);
 await f.run(f.context(id,{replyTo:9876543,text:'از پشتیبانی لایسنس شکایت دارم'}));
 assert.equal(f.raw.prepare('SELECT count(*) n FROM support_tickets').get().n,1);
});
test('226 five operating policies, offline menu and contact answers need no model',async t=>{
 const f=await fixture(t);let calls=0;
 for(const [q,expect] of [
  ['اینترنت ملی بشه بروکر کار میکنه؟',/بله.*بروکر/],
  ['می‌تونم استاد صمدی رو حضوری ببینم؟',/دورهمی.*دعوت/],
  ['مراجعه حضوری امکان داره؟',/تلفنی.*\n.*☎/],
  ['شماره تماس آکادمی چیه؟',/☎/],
  ['مجموعه آموزشی پیشرفته',/مشاوره/],
  ['بروکر پولم رو نمیده',/تیکت/]
 ]){
  const c=f.context(USERS[0],{text:q}); c.replyWithChatAction=async()=>{};
  await answerQuestion(c,await getUserState(f.env,c.from.id),false,async()=>{calls++;return null});
  assert.match(f.calls.filter(x=>x.method==='sendMessage' && x.body.chat_id===USERS[0]).at(-1).body.text,expect,q);
 }
 assert.equal(calls,0);
});
