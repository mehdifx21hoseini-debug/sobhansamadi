import test from 'node:test';
import assert from 'node:assert/strict';
import { memory } from './labMemory.mjs';
import { writeConfig } from '../src/content/channel.js';
import { upsertTextContent,upsertContent } from '../src/content/store.js';
import { BOOK_AUDIO_PARTS } from '../src/contentMenus.js';
import { campaignId, launchBooks, invitation, plain } from '../src/content/bookCampaignStore.js';
import { bookFigures,sendCampaignReport } from '../src/content/bookCampaignReport.js';
import { sendCampaignReminders } from '../src/content/bookCampaign.js';
import { books,opening,intro,encouragement } from '../src/content/bookCampaignCopy.js';
import { drainBroadcast,getBroadcast } from '../src/broadcast/store.js';
import { createBot } from '../src/bot.js';
import { OWNER_IDS } from '../src/owner.js';
import { returnId, returnAt, returnEnd, returnInvitation, originalReturnInvitation } from '../src/content/bookReturnPolicy.js';
import { runBookReturn, returnStatus } from '../src/content/bookReturn.js';
import { bookPreview } from '../src/content/bookPreview.js';
import worker from '../src/worker.js';

const manager=Number(OWNER_IDS[1]), info={id:303030,first_name:'Academy',username:'Test_bot',is_bot:true};
const chat=id=>({id:Number(id),type:'private'});
const json=v=>Response.json(v);
async function setup(t){
  const {db,env}=memory(process.cwd());
  t.after(()=>db.close());
  Object.assign(env,{BOT_TOKEN:"demo",ADMIN_KEY:"demo-admin"});
  await writeConfig(env,"support_followup_managers_v1",JSON.stringify([{id:String(manager),username:"sbhnsmdd",verified_at:"yes"}]));
  const voice=file=>writeConfig(env,"private_book_recording_238",JSON.stringify({file,type:"voice",state:"sent",owner:String(manager)}));
  await voice("approved");
  for(const [id,parts] of Object.entries(BOOK_AUDIO_PARTS)){
    await upsertTextContent(env,{contentId:"BOOK_"+id+"_INTRO_TEXT",body:"demo",photoFileId:"photo"+id});
    await upsertContent(env,{contentId:"BOOK_"+id+"_PDF",fileType:"document",fileId:"pdf"+id});
    for(const [,key] of parts) await upsertContent(env,{contentId:key,fileType:"audio",fileId:key});
  }
  db.exec("INSERT INTO user_state(telegram_user_id,blocked_at) VALUES('100',NULL),('101',NULL),('102',NULL),('103','blocked'),('-21',NULL)");
  const sends=[],config={};
  let seq=0;
  const bot=createBot(env.BOT_TOKEN,env,info);
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const method=String(url).split('/').at(-1),body=JSON.parse(opts.body);
    if(method==='getChatMember')return config.member?.(body) || json({ok:true,result:{status:body.user_id==='102'?'left':'member'}});
    if(method==='getChat')return json({ok:true,result:{...chat(body.chat_id),username:config.name||"sbhnsmdd"}});
    if(method==='answerCallbackQuery')return json({ok:true,result:true});
    if(method==="editMessageText" && config.edit) return config.edit(body);
    if(!method.startsWith("send"))return json({ok:true,result:true});
    const altered=config.override?.(method,body);
    if(altered)return altered;
    const msg=()=>({message_id:++seq,date:1,chat:chat(body.chat_id),from:info});
    const received={...msg(),...body,method};
    sends.push(received);
    return json({ok:true,result:method==="sendMediaGroup"?body.media.map(msg):received});
  });
  async function tap(peer,parent,action,token=null,change={}){
    const btn=parent.reply_markup.inline_keyboard.flat().find(b=>b.callback_data===action || b.callback_data.split('|')[2]===action);
    assert.ok(btn,action);
    const update_id=++seq;
    const q={from:{id:peer,first_name:'Student',is_bot:false},id:token||String(update_id),chat_instance:'1',
      message:{message_id:1,from:info,date:1,chat:chat(peer),...parent},data:btn.callback_data,...change};
    const prev=sends.length;
    await bot.handleUpdate({update_id,callback_query:q});
    return sends.slice(prev).findLast(r=>r.chat.id===peer)??null;
  }
  return {db,env,config,voice,tap,sends,bot};
}

test("authenticated launch pins one voice and one opening, snapshots only eligible recipients and never re-sends",async t=>{
  const {env,db,sends,config}=await setup(t);
  const req=(method,action,auth=true)=>worker.fetch(new Request("https://example.test/admin/books-2027?action="+action,
    {method,headers:auth?{"x-admin-key":env.ADMIN_KEY}:{}}),env,{});
  assert.equal((await req("POST","launch",false)).status,401);
  assert.equal((await req("POST","bad")).status,400);
  config.name="changed";
  assert.equal((await launchBooks(env,true)).status,"owner_unverified");
  config.name=null;
  db.exec("UPDATE content_library SET hidden=1 WHERE content_id='BOOK_04_AUDIO_INTRO'");
  assert.equal((await launchBooks(env,true)).status,"missing_assets");
  db.exec("UPDATE content_library SET hidden=0");
  assert.equal((await (await req("GET","launch")).json()).status,"ready");
  assert.equal(await getBroadcast(env,campaignId),null);
  assert.equal(sends.length,0);
  const jobs=await Promise.all([req("POST","launch"),req("POST","launch")]);
  assert.equal((await Promise.all(jobs.map(j=>j.json()))).filter(j=>j.started).length,1);
  const job=await getBroadcast(env,campaignId);
  assert.equal(job.total,3);
  assert.equal(job.owner_id,String(manager));
  assert.equal(job.payload,JSON.stringify(invitation()));
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  const final=await getBroadcast(env,campaignId);
  assert.equal(final.sent,2);
  assert.equal(final.skipped,1);
  assert.equal(final.status,"completed");
  assert.equal((await launchBooks(env,true)).started,false);
  const notices=sends.filter(s=>s.chat.id!==manager);
  assert.deepEqual(notices.map(m=>m.chat.id).sort(),[100,101]);
  for(const msg of notices){
    assert.equal(msg.text,"<b>"+plain(opening)+"</b>");
    assert.equal(msg.reply_markup.inline_keyboard.length,2);
    assert.doesNotMatch(JSON.stringify(msg),/BK29|P27R|approved/);
  }
});

test("actual bot middleware, two paths, all books, counts union and repeated interactions once per event",async t=>{
  const {env,voice,tap,sends}=await setup(t);
  await launchBooks(env,true);
  await voice("replacement");
  const first=invitation();
  const maybe=await tap(100,first,"unsure");
  assert.equal(plain(maybe.text),encouragement);
  assert.equal(sends.length,1);
  const a=await tap(100,maybe,"continue"),b=await tap(101,first,"ready");
  assert.equal(a.voice,"approved");
  assert.equal(plain(a.caption),plain(intro));
  assert.deepEqual(a.reply_markup,b.reply_markup);
  for(const [id,book] of Object.entries(books)){
    const card=await tap(100,a,"PB27|"+id+"|open|voice");
    assert.equal(plain(card.caption),plain(book[2]));
    assert.equal(card.photo,"photo"+id);
    const pair=await Promise.all([tap(100,card,"pdf","same"+id),tap(100,card,"pdf","same"+id)]);
    assert.ok(pair.some(r=>r?.document==="pdf"+id));
    await tap(100,card,"pdf");
    const before=sends.length;
    await tap(100,card,"audio");
    const row=sends[before];
    const order=row.media?.map(x=>x.media) || [row.audio];
    assert.deepEqual(order,BOOK_AUDIO_PARTS[id].map(p=>p[1]));
    const second=await tap(101,b,"PB27|"+id+"|open|voice");
    await tap(101,second,"audio");
    const totals=await bookFigures(env,id);
    assert.equal(totals.views.find(r=>r.action==="pdf").taps,2);
    assert.equal(totals.views.find(r=>r.action==="pdf").people,1);
    assert.deepEqual({...totals.books[id]},{book:id,chosen:2,audio:2,pdf:1,recipients:2});
  }
  const all=await bookFigures(env);
  const probe=await launchBooks(env,false);
  assert.ok(probe.clicks && probe.voice && probe.book);
  assert.doesNotMatch(JSON.stringify(probe),/approved|recipients|participants|chat_id/);
  assert.equal(all.summary.voices,2);
  assert.equal(all.summary.recipients,2);
  for(const msg of sends){
    assert.ok(msg.protect_content);
    assert.doesNotMatch(JSON.stringify(msg),/BK29|P27R|آمار تست|تست فوری/);
    for(const v of msg.media||[msg]){
      assert.match(v.caption||v.text,/^<b>[^<>]+<\/b>$/s);
      assert.equal(v.parse_mode,"HTML");
      if(v.caption) assert.ok(plain(v.caption).length<=1024);
    }
  }
});

test("no false delivery on partial audio, failed PDFs, stale buttons, other chats or private preview",async t=>{
  const {env,config,tap}=await setup(t);
  await launchBooks(env,true);
  const first=invitation();
  assert.equal(await tap(101,first,"ready",null,{data:"PB27|01|audio|card"}),null);
  assert.equal(await tap(101,{...first,from:{id:777}},"ready"),null);
  assert.equal(await tap(101,{...first,chat:chat(100)},"ready"),null);
  assert.equal(await tap(101,{...first,business_connection_id:'x'},"ready"),null);
  assert.equal((await bookFigures(env)).summary.participants,0);
  const reject=()=>json({ok:false,error_code:400,description:"bad file"});
  config.override=m=>m==="sendVoice"?reject():null;
  const fallback=await tap(100,first,"ready");
  assert.equal(plain(fallback.text),plain(intro));
  const card=await tap(100,fallback,"PB27|02|open|fallback");
  let count=0;
  config.override=m=>m==="sendMediaGroup"||m==="sendDocument"||(m==="sendAudio" && ++count===3)?reject():null;
  const partial=await tap(100,card,"audio");
  assert.match(partial.text,/متوقف/);
  await tap(100,card,"pdf");
  assert.equal((await bookFigures(env)).summary.recipients,0);
  config.override=()=>null;
  await tap(100,partial,"resume2");
  assert.equal((await bookFigures(env)).summary.recipients,1);
});

test("per-person 48-hour opt-in, cancellation, all feedback buttons, and authentic note reply only",async t=>{
  const {env,db,tap,sends,bot}=await setup(t);
  await launchBooks(env,true);
  async function optIn(peer){
    const msg=await tap(peer,invitation(),"ready");
    const card=await tap(peer,msg,"PB27|01|open|voice");
    const pdf=await tap(peer,card,"pdf");
    const opt=await tap(peer,pdf,"remind");
    assert.match((await tap(peer,pdf,"remind")).text,/قبلاً/);
    return opt;
  }
  const now=Date.now();
  await optIn(100);
  const second=await optIn(101);
  await tap(101,second,"cancel");
  const due=db.prepare("SELECT due FROM podcast27_due WHERE peer='100'").get().due;
  assert.ok(due>=now+172800000);
  let sent=sends.length;
  await sendCampaignReminders(env,due-1);
  assert.equal(sends.length,sent);
  await Promise.all([sendCampaignReminders(env,due+1000),sendCampaignReminders(env,due+1000)]);
  assert.equal(sends.length,sent+1);
  const survey=sends.at(-1);
  assert.equal(survey.chat.id,100);
  assert.match(survey.text,/^<b>سلام/);
  assert.equal(survey.reply_markup.inline_keyboard.length,4);
  for(const a of ["great","reading","later","other"]) await tap(100,survey,a);
  const happy=await tap(100,survey,"great");
  const prompt=await tap(100,happy,"note");
  assert.ok(prompt.reply_markup.force_reply);
  const message={from:{id:100,first_name:'Student',is_bot:false},chat:chat(100),message_id:880,date:1,
    text:"example only",reply_to_message:{...prompt,text:plain(prompt.text)}};
  await bot.handleUpdate({update_id:9901,message});
  assert.match(sends.at(-1).text,/ممنونم/);
  sent=sends.length;
  await bot.handleUpdate({update_id:9902,message});
  await bot.handleUpdate({update_id:9903,message:{...message,chat:chat(101),from:{id:101}}});
  assert.equal(sends.length,sent);
  const figures=await bookFigures(env);
  assert.equal(figures.summary.feedback,1);
  assert.equal(figures.summary.notes,1);
  assert.equal(figures.reminders.sent,1);
  assert.equal(figures.reminders.cancelled,1);
});

test("only the assigned manager can query figures or refresh the per-button report",async t=>{
  const {env,bot,sends,tap}=await setup(t);
  await launchBooks(env,true);
  const intro=await tap(100,invitation(),"ready");
  const card=await tap(100,intro,"PB27|03|open|voice");
  await tap(100,card,"pdf");
  const command=peer=>bot.handleUpdate({update_id:6000+peer,message:{from:{id:peer,first_name:"x"},chat:chat(peer),
    message_id:500,date:1,text:"/podcast_stats",entities:[{type:'bot_command',offset:0,length:14}]}});
  const before=sends.length;
  await command(100);
  await command(Number(OWNER_IDS[0]));
  assert.equal(sends.length,before);
  await command(manager);
  const main=sends.at(-1);
  assert.equal(main.chat.id,manager);
  assert.match(main.text,/دریافت حداقل یک کتاب ۱/);
  assert.equal(await tap(100,{...main,chat:chat(100)},"P27R|03"),null);
  const b=await tap(manager,main,"P27R|03");
  assert.match(b.text,/PDF از معرفی  ۱ \/ ۱/);
  assert.doesNotMatch(b.text,/approved/);
  assert.equal(await sendCampaignReport(env),true);
  assert.equal(sends.at(-1).chat.id,manager);
  assert.ok(sends.at(-1).protect_content);
});

test("concurrent distinct users keep voice and book counts separate across duplicate webhook deliveries",async t=>{
  const {env,tap,sends}=await setup(t);
  await launchBooks(env,true);
  const ids=Array.from({length:32},(_,i)=>i+900);
  await Promise.all(ids.map(async (peer,i)=>{
    const v=await tap(peer,invitation(),"ready");
    assert.equal(v.chat.id,peer);
    const book=Object.keys(books)[i%4];
    const c=await tap(peer,v,"PB27|"+book+"|open|voice");
    assert.equal(c.photo,"photo"+book);
    await Promise.all([tap(peer,c,"pdf","test"+peer),tap(peer,c,"pdf","test"+peer)]);
  }));
  assert.equal(sends.filter(r=>r.document).length,32);
  const totals=await bookFigures(env);
  assert.equal(totals.summary.participants,32);
  assert.equal(totals.summary.recipients,32);
  for(const id of Object.keys(books)) assert.equal(totals.books[id].recipients,8);
});

async function sourceDelivery(t) {
  const lab=await setup(t),{env,db,sends}=lab;
  // Three receipts, one nonmember, a blocked chat, then a new account after launch.
  db.exec("INSERT INTO user_state(telegram_user_id) VALUES('104')");
  await launchBooks(env,true);
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  assert.equal((await getBroadcast(env,campaignId)).sent,3);
  db.exec("INSERT INTO user_state(telegram_user_id) VALUES('105')");
  // These tests move Date.now to the approved start, which can be in the
  // past. Do not carry a pacing slot from real wall time into the fake clock.
  await writeConfig(env,"telegram_delivery_next_at","0");
  sends.length=0;
  return lab;
}
const queuePeers=db=>db.prepare("SELECT payload FROM telegram_broadcast_chunks WHERE broadcast_id=?").all(returnId)
  .flatMap(({payload})=>JSON.parse(payload).map(r=>r.chat_id));
function click(db,peer,result="pending"){
  db.prepare("INSERT INTO podcast27_events(token,peer,book,action,origin,at,result) VALUES(?,?,'00','unsure','start',?,?)")
    .run("sample"+peer,String(peer),Date.now(),result);
}

test("only the due tick snapshots sent recipients once, last check drops new clicks, audible send and private attribution",async t=>{
  const {env,db,sends,tap}=await sourceDelivery(t);
  await tap(100,invitation(),"unsure");
  sends.length=0;
  const req=()=>worker.fetch(new Request("https://example.test/admin/books-2027?action=return-status",
    {headers:{"x-admin-key":env.ADMIN_KEY}}),env,{});
  t.mock.method(Date,'now',()=>returnAt-1);
  assert.deepEqual(await (await req()).json(),{scheduled:"2026-12-30T14:19:00.000Z",audible:true,state:"scheduled"});
  await runBookReturn(env);
  assert.equal(await getBroadcast(env,returnId),null);
  Date.now.mock.mockImplementation(()=>returnAt);
  await Promise.all([runBookReturn(env),runBookReturn(env)]);
  assert.deepEqual(queuePeers(db),["101","104"]);
  assert.equal(sends.length,0);
  click(db,101);
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  const job=await getBroadcast(env,returnId);
  assert.deepEqual([job.status,job.total,job.sent,job.skipped],['completed',2,1,1]);
  assert.deepEqual(sends.map(m=>m.chat.id),[104,manager]);
  const [msg,report]=sends;
  assert.equal(msg.disable_notification,false);
  assert.equal(msg.text,returnInvitation().text);
  assert.match(msg.text,/تا حالا شده دقیقاً بدونی باید چیکار کنی/);
  assert.equal(msg.reply_markup.inline_keyboard[0][0].text,"📚 ببینم کدوم کتاب برای من مناسبه؟");
  assert.equal(msg.reply_markup.inline_keyboard[0][0].style,"primary");
  assert.equal(msg.reply_markup.inline_keyboard.flat().length,1);
  assert.match(report.text,/حذف از صف به دلیل کلیک جدید ۱/);
  await runBookReturn(env);
  assert.equal(sends.length,2);
  const voice=await tap(104,msg,'suggest');
  assert.equal(voice.voice,"approved");
  const card=await tap(104,voice,"PB27|01|open|secondvoice");
  const file=await tap(104,card,'pdf');
  const list=await tap(104,file,'list');
  const card2=await tap(104,list,'PB27|02|open|secondlist');
  await tap(104,card2,'audio');
  // Same peer uses the other invitation too. Only the actual path is credited.
  const old=await tap(104,invitation(),'ready');
  await tap(104,await tap(104,old,'PB27|03|open|voice'),'pdf');
  assert.equal(await tap(104,{...report,chat:chat(104)},"P27R|second"),null);
  const fresh=await tap(manager,report,"P27R|second");
  assert.match(fresh.text,/دکمه پیام دوم ۱ نفر · ۱ کلیک/);
  assert.match(fresh.text,/ویس ۱/);
  assert.match(fresh.text,/دریافت حداقل یک کتاب ۱/);
  for(const k of ['01','02','03','04'])assert.ok(fresh.text.includes(books[k][1]+" · دریافت "+(['01','02'].includes(k)?'۱':'۰')));
  assert.equal((await bookFigures(env)).books["03"].pdf,1);
});

test("active original queue keeps its receipts and click veto, new deliveries use the new design", async t=>{
  const {env,db,sends,tap}=await sourceDelivery(t);
  t.mock.method(Date,"now",()=>returnAt);
  click(db,manager);
  await runBookReturn(env);
  const old=originalReturnInvitation();
  db.prepare("UPDATE telegram_broadcasts SET payload=? WHERE id=?").run(JSON.stringify(old),returnId);
  click(db,100);
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  const job=await getBroadcast(env,returnId);
  assert.deepEqual([job.sent,job.skipped,job.payload],[2,1,JSON.stringify(old)]);
  const rows=JSON.parse(db.prepare("SELECT payload FROM telegram_broadcast_chunks WHERE broadcast_id=?").get(returnId).payload);
  assert.equal(rows.filter(r=>r.status==="sent" && r.returnDesign===245).length,2);
  assert.equal(rows.find(r=>r.status==="skipped").returnDesign,undefined);
  const msg=sends.find(s=>s.chat.id===101);
  assert.equal(msg.text.replace(/(?:🎯|📌|👇) /gu,""),old.text);
  assert.match(msg.text,/🎯.*📌.*👇/su);
  assert.equal(msg.reply_markup.inline_keyboard[0][0].style,"primary");
  assert.equal((await tap(101,msg,"suggest")).voice,"approved");
});

test("no recipients on a failed or late first click, a blocked user, or a gated callback",async t=>{
  const {env,db,sends,config,tap}=await sourceDelivery(t);
  t.mock.method(Date,"now",()=>returnAt);
  config.member=b=>b.user_id==='100'?json({ok:true,result:{status:"left"}}):null;
  await tap(100,invitation(),"ready");
  assert.equal(db.prepare("SELECT result FROM podcast27_events WHERE peer='100'").get().result,"gated");
  click(db,101,"failed");
  db.exec("UPDATE user_state SET blocked_at='late' WHERE telegram_user_id='104'");
  sends.length=0;
  await runBookReturn(env);
  assert.equal((await getBroadcast(env,returnId)).status,"completed");
  assert.deepEqual(queuePeers(db),[]);
  assert.deepEqual(sends.map(m=>m.chat.id),[manager]);
});

test("click while waiting for the final membership recheck vetoes the network request",async t=>{
  const {env,db,sends,config}=await sourceDelivery(t);
  const time=Date.now.bind(Date),offset=returnAt-time();
  t.mock.method(Date,"now",()=>time()+offset);
  click(db,100,"failed");click(db,101);
  await runBookReturn(env);
  let checks=0;
  config.member=b=>{
    if(b.user_id==="104" && ++checks===2) click(db,104);
    return null;
  };
  await writeConfig(env,"telegram_delivery_next_at",String(Date.now()+350));
  await drainBroadcast(env,{paceMs:0});
  assert.equal(checks,2);
  assert.deepEqual(sends.map(m=>m.chat.id),[manager]);
  assert.equal((await getBroadcast(env,returnId)).skipped,1);
});

test("after a Telegram cooldown the next attempt checks for clicks again",async t=>{
  const {env,db,sends,config}=await sourceDelivery(t);
  let now=returnAt;
  t.mock.method(Date,"now",()=>now);
  click(db,100);click(db,101);
  await runBookReturn(env);
  config.override=()=>json({ok:false,error_code:429,parameters:{retry_after:20}});
  await drainBroadcast(env,{paceMs:0});
  assert.equal((await getBroadcast(env,returnId)).status,"running");
  now+=30000;
  click(db,104);
  config.override=null;
  await drainBroadcast(env,{paceMs:0});
  assert.deepEqual(sends.map(m=>m.chat.id),[manager]);
  assert.equal((await getBroadcast(env,returnId)).skipped,1);
});

test("missing source receipts, expired ticks or a busy queue never fall back to the global audience",async t=>{
  const {env,db,sends}=await sourceDelivery(t);
  click(db,100);
  await runBookReturn(env,returnEnd);
  const previousSchedule=Date.parse("2026-12-31T11:40:00+03:30");
  assert.equal((await returnStatus(env,previousSchedule)).state,"expired");
  await runBookReturn(env,previousSchedule);
  assert.equal(await getBroadcast(env,returnId),null);
  db.exec("INSERT INTO telegram_broadcasts(id,owner_id,source_chat,source_message,created_at,status) VALUES('other','7','',0,0,'running')");
  await runBookReturn(env,returnAt);
  assert.equal(await getBroadcast(env,returnId),null);
  db.exec("UPDATE telegram_broadcasts SET status='completed' WHERE id='other'; UPDATE telegram_broadcast_chunks SET payload='[]'");
  assert.equal((await returnStatus(env,returnAt)).state,'incomplete_source');
  await runBookReturn(env,returnAt);
  assert.equal(await getBroadcast(env,returnId),null);
  assert.equal(sends.length,0);
});

test("inconclusive final lookup cannot send and the recheck also applies to paused probes",async t=>{
  const {env,db,sends}=await sourceDelivery(t);
  t.mock.method(Date,"now",()=>returnAt);
  click(db,100);click(db,101);
  await runBookReturn(env);
  const prepare=env.DB.prepare;
  let blocked=0;
  env.DB.prepare=sql=>{
    if(sql.includes(") clicked,")){blocked++;throw Error("database unavailable");}
    return prepare(sql);
  };
  await drainBroadcast(env,{paceMs:0});
  assert.equal(blocked,1);
  assert.equal(sends.length,0);
  assert.equal((await getBroadcast(env,returnId)).sent,0);
  env.DB.prepare=prepare;
  db.prepare("UPDATE telegram_broadcasts SET status='paused',reason='probe' WHERE id=?").run(returnId);
  click(db,104);
  await drainBroadcast(env,{probePaused:true,paceMs:0});
  assert.equal(sends.length,0);
  assert.equal((await getBroadcast(env,returnId)).skipped,1);
});

test("original receipt and account state are rechecked even after a valid snapshot",async t=>{
  const {env,db,sends}=await sourceDelivery(t);
  t.mock.method(Date,'now',()=>returnAt);
  click(db,100);
  await runBookReturn(env);
  assert.deepEqual(queuePeers(db),['101','104']);
  db.exec("UPDATE user_state SET blocked_at='blocked' WHERE telegram_user_id='104'");
  const rows=JSON.parse(db.prepare("SELECT payload FROM telegram_broadcast_chunks WHERE broadcast_id=?").get(campaignId).payload);
  rows.find(r=>r.chat_id==='101').message_id=null;
  db.prepare("UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=?").run(JSON.stringify(rows),campaignId);
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  assert.deepEqual(sends.map(m=>m.chat.id),[manager]);
  assert.equal((await getBroadcast(env,returnId)).skipped,2);
});

test("one audible, private copy only for the verified owner outside the public audience", async t=>{
  const {env,db,sends,tap,config}=await sourceDelivery(t);
  t.mock.method(Date,'now',()=>returnAt);
  const copy=()=>bookPreview(env,true,null,"return");
  assert.equal((await copy()).state,"excluded");
  click(db,manager);
  await runBookReturn(env);
  config.name="unverified";
  assert.equal((await copy()).state,"unverified");
  config.name=null;
  assert.equal((await bookPreview(env,true,"a".repeat(32),"return")).state,"invalid");
  await Promise.all([copy(),copy()]);
  assert.equal((await copy()).state,"sent");
  assert.equal(sends.length,1);
  const [m]=sends;
  assert.equal(m.chat.id,manager);
  assert.equal(m.text,returnInvitation().text);
  assert.equal(m.disable_notification,false);
  const btn=m.reply_markup.inline_keyboard[0][0];
  assert.equal(btn.text,returnInvitation().reply_markup.inline_keyboard[0][0].text);
  assert.equal(btn.callback_data,"BK29|ready");
  assert.equal((await tap(manager,m,"BK29|ready")).voice,"approved");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM podcast27_events WHERE origin GLOB 'second*'").get().n,0);
});

test("private copy cannot duplicate a queued invitation", async t=>{
  const {env,db,sends}=await sourceDelivery(t);
  t.mock.method(Date,'now',()=>returnAt);
  click(db,100);
  await runBookReturn(env);
  db.prepare("UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=?").run(JSON.stringify([{chat_id:String(manager),status:'pending'}]),returnId);
  assert.equal((await bookPreview(env,true,null,"return")).state,"excluded");
  assert.equal(sends.length,0);
});

async function priorDesign(t){
  const lab=await sourceDelivery(t),{env,db,config,sends}=lab;
  t.mock.method(Date,"now",()=>returnAt+10000);
  click(db,manager);
  await runBookReturn(env);
  const raw=JSON.stringify(originalReturnInvitation());
  db.prepare("UPDATE telegram_broadcasts SET payload=? WHERE id=?").run(raw,returnId);
  await drainBroadcast(env,{concurrency:3,paceMs:0});
  const rows=JSON.parse(db.prepare("SELECT payload FROM telegram_broadcast_chunks WHERE broadcast_id=?").get(returnId).payload);
  for(const r of rows.slice(0,2))delete r.returnDesign;
  const save=()=>db.prepare("UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=?").run(JSON.stringify(rows),returnId);
  save();
  sends.length=0;
  const edits=[];
  config.edit=b=>{
    edits.push(b);
    return json({ok:true,result:{...b,text:b.text.slice(3,-4),chat:chat(b.chat_id)}});
  };
  const call=async(method="POST",auth=true,part="0",probe=false)=>{
    const request=new Request("https://example.test/admin/books-2027?action=restyle-return&shard="+part+(probe?"&probe=1":""),{method,headers:auth?{"x-admin-key":env.ADMIN_KEY}:{}});
    const response=await worker.fetch(request,env,{});
    return response.ok?response.json():response.status;
  };
  return {...lab,edits,rows,call,save};
}

test("one-off restyle edits only the exact legacy message IDs and preserves button analytics and accounting",async t=>{
  const {db,env,edits,rows,call,sends}=await priorDesign(t);
  assert.equal(await call("POST",false),401);
  await call("GET");
  assert.deepEqual(await call("POST",true,"8"),{state:"stop"});
  assert.deepEqual(await call("POST",true,"1"),{state:"done"});
  assert.equal(edits.length,0);
  const before=await getBroadcast(env,returnId);
  assert.deepEqual(await call("POST",true,"0",true),{state:"updated",blue:true});
  assert.equal(edits.length,1);
  await Promise.all([call(),call()]);
  assert.deepEqual(await call(),{state:"done"});
  assert.deepEqual(edits.map(x=>[x.chat_id,x.message_id]),rows.slice(0,2).map(r=>[r.chat_id,r.message_id]));
  for(const msg of edits)assert.deepEqual(msg.reply_markup,returnInvitation().reply_markup);
  assert.deepEqual(await getBroadcast(env,returnId),before);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM podcast27_events WHERE origin GLOB 'second*'").get().n,0);
  assert.equal(sends.length,0);
});

test("restyle skips missing receipts, deleted messages, active chunks and expired campaigns, never substitutes a send",async t=>{
  const {db,rows,save,call,sends,config}=await priorDesign(t);
  rows[1].status="uncertain";
  save();
  db.prepare("UPDATE telegram_broadcast_chunks SET done=0 WHERE broadcast_id=?").run(returnId);
  assert.deepEqual(await call(),{state:"done"});
  db.prepare("UPDATE telegram_broadcast_chunks SET done=1 WHERE broadcast_id=?").run(returnId);
  const touched=[];
  config.edit=body=>{touched.push(body.chat_id);return json({ok:false,error_code:400,description:"Bad Request: message to edit not found"});};
  assert.deepEqual(await call(),{state:"more"});
  assert.deepEqual(await call(),{state:"done"});
  assert.deepEqual(touched,[rows[0].chat_id]);
  rows[0].message_id++;
  save();
  assert.deepEqual(await call(),{state:"stop"});
  Date.now.mock.mockImplementation(()=>returnEnd);
  assert.deepEqual(await call(),{state:"stop"});
  assert.equal(touched.length,1);
  assert.equal(sends.length,0);
});

test("Telegram cooldown defers the same edit, and not-modified closes it without new sends",async t=>{
  const {config,call,sends}=await priorDesign(t);
  config.edit=()=>json({ok:false,error_code:429,parameters:{retry_after:15}});
  assert.deepEqual(await call("POST",true,"0",true),{state:"wait",retry:15});
  Date.now.mock.mockImplementation(()=>returnAt+60000);
  config.edit=()=>json({ok:false,error_code:400,description:"Bad Request: message is not modified"});
  assert.deepEqual(await call(),{state:"more"});
  assert.deepEqual(await call(),{state:"done"});
  assert.equal(sends.length,0);
});

test("verified owner can restyle the old preview on tap without a duplicate or public click", async t=>{
  const {config,db,tap}=await sourceDelivery(t);
  const edits=[];
  config.edit=b=>{edits.push(b);return json({ok:true,result:true});};
  const old=originalReturnInvitation();
  old.reply_markup.inline_keyboard[0][0].callback_data="BK29|ready";
  const message={...old,text:old.text.slice(3,-4),message_id:719};
  await tap(100,message,"BK29|ready");
  assert.equal(edits.length,0);
  assert.equal((await tap(manager,message,"BK29|ready")).voice,"approved");
  assert.equal(edits.length,1);
  assert.equal(edits[0].message_id,719);
  assert.equal(edits[0].reply_markup.inline_keyboard[0][0].callback_data,"BK29|ready");
  assert.equal(edits[0].text,returnInvitation().text);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM podcast27_events").get().n,0);
});
