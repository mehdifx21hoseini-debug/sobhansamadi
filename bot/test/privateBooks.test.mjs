import test from 'node:test';
import assert from 'node:assert/strict';
import {OWNER_ID, OWNER_IDS} from '../src/owner.js';
import {handleBookPreview, bookPreview} from '../src/content/bookPreview.js';
import {BOOK_AUDIO_PARTS} from '../src/contentMenus.js';

const chat = {id:Number(OWNER_IDS[1]),type:"private"};
const manager = {id:String(chat.id),username:"sbhnsmdd",verified_at:"2026-12-01"};
const calls = [];
const DB = {prepare(sql){return {
  bind(key,value){this.key=key;this.value=value;return this},
  async run(){return {meta:{changes:0}}},
  async first(){
    if (this.key === "support_followup_managers_v1") return {value:JSON.stringify([manager])};
    return sql.includes("FROM content_library") ? {file_id:this.key,file_type:this.key.endsWith("PDF")?"document":"audio"} : null},
  async all(){return {results:Object.entries(BOOK_AUDIO_PARTS).flatMap(([id,parts])=>[
    {content_id:"BOOK_"+id+"_PDF",file_type:"document"},
    ...parts.map(([,content_id])=>({content_id,file_type:"audio",file_id:content_id}))]).reverse()}}
}}};
const send = (...args)=>calls.push(args);
const ctx = {chat,from:chat,callbackQuery:{message:{chat}},env:{DB},answerCallbackQuery:async()=>{},
  reply:async(...args)=>send(...args),replyWithPhoto:send,api:{sendDocument:send,sendAudio:send,sendMediaGroup:send}};
test("private book preview ignores other accounts, groups, unknown buttons and the previous recipient",async()=>{
  for(const change of [{from:{id:OWNER_ID}},{from:{id:1}},{chat:{...chat,type:"group"}},{chat:{...chat,id:22}},{callbackQuery:{message:{chat:{id:2,type:"private"}}}}])
    await handleBookPreview({...ctx,...change},"BK29|02");
  for(const bad of ["00","02|9","01|pdf|extra","02|unknown"]) await handleBookPreview(ctx,"BK29|"+bad);
  assert.equal(calls.length,0);
  await handleBookPreview({...ctx,from:{id:OWNER_ID},chat:{id:OWNER_ID,type:"private"},
    callbackQuery:{message:{chat:{id:OWNER_ID,type:"private"}}}},"BK29|02");
  assert.equal(calls.length,0);
});
test("one tap sends every track in editorial order from the card or the PDF",async()=>{
  async function click(action){
    await handleBookPreview(ctx,"BK29|"+action);
    if (calls.length===2 && Array.isArray(calls[0][1])) {
      const end=calls.pop();
      assert.ok(end[1].protect_content && end[1].disable_notification);
      assert.match(end[1].reply_markup.inline_keyboard[1][0].callback_data,/remind$/);
    }
    assert.equal(calls.length,1);
    const result=calls.pop();
    assert.equal(result.at(-1).protect_content,true);
    return result;
  }
  for(const [id,parts] of Object.entries(BOOK_AUDIO_PARTS)){
    const result = await click(id);
    assert.doesNotMatch(result.at(-1).caption || result[0], /هدیه/);
    const card=result.at(-1).reply_markup.inline_keyboard;
    assert.equal(card[0][0].callback_data,"BK29|"+id+"|audio");
    assert.equal(card[1][0].callback_data,"BK29|"+id+"|pdf");
    const pdf = await click(id+"|pdf");
    assert.equal(pdf[1],"BOOK_"+id+"_PDF");
    assert.equal(pdf.at(-1).reply_markup.inline_keyboard[0][0].callback_data,card[0][0].callback_data);
    const legacy = (await click(id+"|parts")).at(-1).reply_markup.inline_keyboard;
    assert.equal(legacy.length,parts.length+1);
    assert.equal((await click(id+"|track0"))[1],parts[0][1]);
    for(const action of ["audio","0"]){
      const [target,file] = await click(id+"|"+action);
      assert.equal(target,chat.id);
      if (parts.length===1) assert.equal(file,parts[0][1]);
      else {
        assert.deepEqual(file.map(t=>t.media),parts.map(p=>p[1]));
        assert.ok(file.every((t,i)=>t.type==="audio" && t.caption.endsWith(parts[i][0])));
        if(id==="04") assert.equal(file[0].media,"BOOK_04_AUDIO_INTRO");
        if(id==="03") assert.equal(file[9].media,"BOOK_03_AUDIO_CH10");
      }
    }
  }
  assert.equal((await click("list")).at(-1).reply_markup.inline_keyboard.length,4);
});

test("rejected album resumes only remaining files after a partial interruption",async()=>{
  const received = [];
  let attempts=0;
  const local = {...ctx,api:{
    sendMediaGroup:async()=>{throw {error_code:400}},
    sendAudio:async(chatId,key,opts)=>{
      assert.equal(chatId,chat.id);
      assert.ok(opts.protect_content);
      if(attempts++ === 2) throw new Error("timeout");
      received.push(key);
    }
  }};
  await handleBookPreview(local,"BK29|02|audio");
  assert.equal(received.length,2);
  const resume = calls.pop().at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(resume,"BK29|02|resume2");
  await handleBookPreview(local,resume);
  assert.deepEqual(received,BOOK_AUDIO_PARTS["02"].map(p=>p[1]));
  assert.equal(calls.length,0);
});
test("no automatic resend when an album delivery is uncertain",async()=>{
  const local = {...ctx,api:{...ctx.api,sendMediaGroup:async()=>{throw new Error("timeout")}}};
  await handleBookPreview(local,"BK29|03|audio");
  assert.equal(calls.length,1);
  assert.match(calls.pop()[0],/ارسال نسخه صوتی/);
});
test("missing chapter prevents incomplete album",async()=>{
  const env = {DB:{prepare(sql){
    const stmt=DB.prepare(sql);
    const all=stmt.all;
    stmt.all=async()=>({results:(await all()).results.filter(r=>r.content_id!=="BOOK_04_AUDIO_INTRO")});
    return stmt;
  }}};
  await handleBookPreview({...ctx,env},"BK29|04|audio");
  assert.equal(calls.length,1);
  assert.match(calls.pop()[0],/ارسال نسخه صوتی/);
});

test("one verified private delivery, no fallback to the default owner",async t=>{
  let current = "wrong", sent = 0, state;
  const env = {BOT_TOKEN:"fake", DB:{prepare(sql){
    const stmt = DB.prepare(sql);
    if (sql.includes("SELECT value FROM bot_config")) {
      const first = stmt.first;
      stmt.first = async function(){return this.key === "private_book_preview_237" ? {value:state} : first.call(this)};
    }
    if (sql.includes("INSERT") && sql.includes("bot_config")) stmt.run = async function(){
      state = this.value || "pending";
      return {meta:{changes:1}};
    };
    return stmt;
  }}};
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const body = JSON.parse(options.body);
    if(url.endsWith("/getChatMember"))return Response.json({ok:true,result:{status:"member"}});
    assert.equal(body.chat_id,manager.id);
    if(url.endsWith("/getChat"))return Response.json({ok:true,result:{...chat,username:current}});
    assert.ok(url.endsWith("/sendMessage"));
    assert.equal(body.protect_content,true);
    assert.equal(body.reply_markup.inline_keyboard.length,4);
    assert.match(body.text,/ترجمه و تدوین.*گرفتن مجوزها/);
    assert.match(body.text,/بودجه شخصی خودم/);
    assert.match(body.text,/من می‌خوام که رشد کنید ❤️/);
    assert.ok(body.text.endsWith("این روزها بیشتر به تقویت کدوم مهارت نیاز دارید؟"));
    assert.match(body.text,/با عشق/);
    assert.doesNotMatch(body.text,/هدیه اختصاصی/);
    sent++;
    return Response.json({ok:true,result:{chat,message_id:8}});
  });
  assert.equal((await bookPreview(env,true)).state,"unverified");
  assert.equal(sent,0);
  current = manager.username;
  assert.equal((await bookPreview(env,false)).state,"new");
  assert.equal(sent,0);
  assert.equal((await bookPreview({DB,BOT_TOKEN:"fake"},true)).state,"locked");
  assert.equal((await bookPreview(env,true)).state,"sent");
  assert.equal((await bookPreview(env,true)).state,"sent");
  assert.equal(sent,1);
});

import { memory } from "./labMemory.mjs";
import { bookNote, sendBookReminders } from "../src/content/bookPreviewFlow.js";
import { opening, encouragement, intro, books } from "../src/content/bookCampaignCopy.js";
import { writeConfig } from "../src/content/channel.js";

async function flowContext(t) {
  const {db,env}=memory(process.cwd());
  t.after(()=>db.close());
  env.BOT_TOKEN="fake";
  await writeConfig(env,"support_followup_managers_v1",JSON.stringify([manager]));
  const replies=[];
  const tester={...ctx,env,me:{id:707},reply:async(text,options)=>{
    assert.equal(options.protect_content,true);
    replies.push({text,options});
  }};
  const click=async action=>{
    await handleBookPreview(tester,"BK29|"+action);
    return replies.at(-1);
  };
  return {tester,click,db,replies};
}
test("all four choices have distinct cards, survey paths and private one-point replies",async t=>{
  const {tester,click,db,replies}=await flowContext(t);
  const questions=new Set();
  for(const [id,[,title,copy]] of Object.entries(books)){
    assert.ok(copy.length<=1024 && copy.includes(title));
    assert.equal((await click(id)).text,copy);
    const demo=await click(id+"|demo");
    assert.ok(demo.text.includes(title));
    const buttons=demo.options.reply_markup.inline_keyboard.flat();
    const actions=buttons.map(b=>b.callback_data.split("|").at(-1));
    assert.deepEqual(actions,["great","reading","later","other"]);
    const texts=new Set();
    for(const btn of buttons){
      const reply=await click(btn.callback_data.slice(5));
      texts.add(reply.text);
    }
    assert.equal(texts.size,4);
    const note=await click(id+"|note");
    assert.ok(note.options.reply_markup.force_reply);
    questions.add(note.text);
    const message={text:"یادداشت تست "+id,reply_to_message:{text:note.text,from:tester.me}};
    const forbid=()=>assert.fail("Feedback must not route to support");
    await bookNote({...tester,message},forbid);
    assert.match(replies.at(-1).text,/ممنونم/);
    const n=replies.length;
    await bookNote({...tester,from:{id:OWNER_ID},message},forbid);
    assert.equal(replies.length,n);
  }
  assert.equal(questions.size,4);
  assert.equal(db.prepare("SELECT count(*) n FROM bot_config WHERE key GLOB 'book_test_232:due:*'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM bot_config WHERE key GLOB '*:takeaway'").get().n,4);
  assert.equal(await bookNote({...tester,message:{text:"unrelated"}},()=>"normal"),"normal");
  const report=await click("stats");
  assert.match(report.text,/تست فوری  ۴/);
  assert.match(report.text,/نکته‌های ثبت‌شده  ۴/);
  assert.ok(!report.text.includes("یادداشت تست"));
  assert.equal((await click("again")).text,intro);
  assert.notEqual((await click("prior")).text,intro);
});
test("real opt-in waits 48h, deduplicates, honors cancellation and rechecks the sole recipient",async t=>{
  const {tester,db,click}=await flowContext(t);
  const deliveries=[];
  let username="changed";
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const payload=JSON.parse(init.body);
    if(url.endsWith("/getChat"))return Response.json({ok:true,result:{...chat,username}});
    if(url.endsWith("/getChatMember"))return Response.json({ok:true,result:{status:"member"}});
    deliveries.push(payload);
    return Response.json({ok:true,result:{chat,message_id:37}});
  });
  const start=Date.now();
  await click("02|remind");
  assert.match((await click("02|remind")).text,/قبلاً/);
  await click("04|remind");
  await click("04|cancel");
  const rows=db.prepare("SELECT value FROM bot_config WHERE key GLOB 'book_test_232:due:*'").all();
  assert.equal(rows.length,1);
  const {due}=JSON.parse(rows[0].value);
  assert.ok(due>=start+172800000 && due<=Date.now()+172800000);
  await sendBookReminders(tester.env,due-1);
  await sendBookReminders(tester.env,due);
  assert.equal(deliveries.length,0);
  username=manager.username;
  await Promise.all([sendBookReminders(tester.env,due),sendBookReminders(tester.env,due)]);
  await sendBookReminders(tester.env,due+600000);
  assert.equal(deliveries.length,1);
  assert.equal(deliveries[0].chat_id,manager.id);
  assert.ok(deliveries[0].protect_content && deliveries[0].text.includes(books["02"][1]));
  assert.equal(deliveries[0].reply_markup.inline_keyboard.length,4);
});
test("no feedback or reminder paths for other admins, group chats or stale manager records",async t=>{
  const {tester,replies,db}=await flowContext(t);
  const first={id:OWNER_ID,type:"private"};
  for(const sub of [{from:first,chat:first,callbackQuery:{message:{chat:first}}},
                    {chat:{...chat,type:"group"}},{callbackQuery:{message:{chat,business_connection_id:"1"}}}]){
    for(const action of ["stats","again","start","ready","unsure","continue","retry","01|demo","01|remind","02|note","04|later"]){
      await handleBookPreview({...tester,...sub},"BK29|"+action);
    }
  }
  await writeConfig(tester.env,"support_followup_managers_v1","[]");
  await handleBookPreview(tester,"BK29|02|remind");
  assert.equal(replies.length,0);
  assert.equal(db.prepare("SELECT count(*) n FROM bot_config WHERE key GLOB 'book_test_232:*'").get().n,0);
});

import { collectRecording, recordingStatus } from "../src/content/bookRecording.js";
import { bookRecording } from "../src/content/bookPreview.js";

test("only Sobhan can pick an existing recording via Reply and get the revised private four-button audio preview",async t=>{
  const {tester,click,replies}=await flowContext(t);
  const from={...chat,username:manager.username};
  const source={message_id:31,voice:{file_id:"demo-voice"},from,chat};
  Object.assign(tester,{from,message:{message_id:35,from,chat,text:"پادکست",reply_to_message:source}});
  const sent=[];
  tester.api={sendVoice:async(id,file,opts)=>{sent.push({id,file,opts});return {message_id:36,chat}}};
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.ok(url.endsWith("/getChat"));
    assert.equal(JSON.parse(opts.body).chat_id,manager.id);
    return Response.json({ok:true,result:from});
  });
  const next=()=>"skipped";
  for (const patch of [{from:{...from,username:"other"}},{chat:{...chat,type:"group"}},
    {message:{...tester.message,reply_to_message:{...source,from:{id:5}}}},
    {message:{...tester.message,text:"متن دیگر"}}])assert.equal(await bookRecording({...tester,...patch},next),"skipped");
  assert.equal(sent.length,0);
  await Promise.all([bookRecording(tester,next),bookRecording(tester,next)]);
  await bookRecording(tester,next);
  assert.equal(sent.length,1);
  assert.equal(sent[0].id,chat.id);
  assert.equal(sent[0].file,"demo-voice");
  assert.equal(sent[0].opts.caption,intro);
  assert.ok(intro.length<=1024 && sent[0].opts.protect_content);
  assert.equal(sent[0].opts.reply_markup.inline_keyboard.length,4);
  assert.equal(await recordingStatus(tester.env),"sent");
  await click("again");
  assert.equal(sent.length,2);
  assert.equal(replies.length,0);
});
test("first fresh private recording only during upload window, never a support reply",async t=>{
  const {tester}=await flowContext(t);
  const from={...chat,username:manager.username};
  const now=Date.parse("2026-12-28T07:30:00Z");
  const message={from,chat,date:now/1000,message_id:456,audio:{file_id:"demo-audio"}};
  const next=()=>"skipped";
  let sent=0;
  Object.assign(tester,{from,message,api:{sendAudio:async()=>{sent++;return {message_id:457,chat}}}});
  t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true,result:from}));
  assert.equal(await collectRecording(tester,next,{},now+7200000),"skipped");
  assert.equal(await collectRecording({...tester,message:{...message,reply_to_message:{text:"support"}}},next,{},now),"skipped");
  await collectRecording(tester,next,{},now);
  assert.equal(sent,1);
  assert.equal(await collectRecording({...tester,message:{...message,message_id:460}},next,{},now+90),"skipped");
  assert.equal(sent,1);
});

test("private recording replays require a verified owner and one receipt per request",async t=>{
  const {tester}=await flowContext(t);
  const env=tester.env;
  const prepare=env.DB.prepare.bind(env.DB);
  env.DB.prepare=sql=>sql.includes("FROM content_library") ? DB.prepare(sql) : prepare(sql);
  const id="a".repeat(32);
  const row={file:"demo-voice",type:"voice",owner:manager.id,state:"sent"};
  const save=patch=>writeConfig(env,"private_book_recording_238",JSON.stringify({...row,...patch}));
  let current="wrong";
  const sends=[];
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const body=JSON.parse(opts.body);
    if (url.endsWith("/getChat")) return Response.json({ok:true,result:{...chat,username:current}});
    if (url.endsWith("/getChatMember")) return Response.json({ok:true,result:{status:"member"}});
    sends.push({url,body});
    return Response.json({ok:true,result:{message_id:302,chat}});
  });
  await writeConfig(env,"private_book_preview_237","sent");
  assert.equal((await bookPreview(env,true,"")).state,"invalid");
  assert.equal((await bookPreview(env,true,id)).state,"unverified");
  current=manager.username;
  assert.equal((await bookPreview(env,true,id)).state,"unavailable");
  await save({owner:"999"});
  assert.equal((await bookPreview(env,true,id)).state,"unavailable");
  await save({state:"pending"});
  assert.equal((await bookPreview(env,true,id)).state,"unavailable");
  await save({});
  assert.equal((await bookPreview(env,false,id)).state,"new");
  assert.equal(sends.length,0);
  await Promise.all([bookPreview(env,true,id),bookPreview(env,true,id)]);
  assert.equal((await bookPreview(env,true,id)).state,"sent");
  assert.equal((await bookPreview(env,false,id)).state,"sent");
  assert.equal(sends.length,1);
  const [{url,body}]=sends;
  assert.ok(url.endsWith("/sendVoice"));
  assert.equal(body.chat_id,manager.id);
  assert.equal(body.voice,row.file);
  assert.equal(body.caption,intro);
  assert.ok(body.protect_content);
  assert.equal(body.reply_markup.inline_keyboard.length,4);
});

import { upsertTextContent, upsertContent } from "../src/content/store.js";

test("opening sends one invitation to the verified tester, then both paths reach the same voice and four books",async t=>{
  const {tester,click,db,replies}=await flowContext(t);
  const {env}=tester;
  const key="b".repeat(32);
  const start=send=>bookPreview(env,send,key,"start");
  for(const [id,parts] of Object.entries(BOOK_AUDIO_PARTS)){
    await upsertTextContent(env,{contentId:"BOOK_"+id+"_INTRO_TEXT",body:"cover",photoFileId:"photo-"+id});
    await upsertContent(env,{contentId:"BOOK_"+id+"_PDF",fileId:"pdf-"+id,fileType:"document"});
    for(const [,key] of parts) await upsertContent(env,{contentId:key,fileId:key,fileType:"audio"});
  }
  const sends=[],voices=[];
  let username="wrong";
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const body=JSON.parse(opts.body);
    if(url.endsWith("/getChat"))return Response.json({ok:true,result:{...chat,username}});
    if(url.endsWith("/getChatMember"))return Response.json({ok:true,result:{status:"member"}});
    sends.push({url,body});
    return Response.json({ok:true,result:{message_id:401,chat}});
  });
  tester.api={sendVoice:async(id,file,opts)=>{voices.push({id,file,opts});return {chat,message_id:402}}};
  assert.equal((await bookPreview(env,true,null,"start")).state,"invalid");
  assert.equal((await bookPreview(env,true,key,"unexpected")).state,"invalid");
  assert.equal((await start(true)).state,"unverified");
  username=manager.username;
  assert.equal((await start(true)).state,"unavailable");
  await writeConfig(env,"private_book_recording_238",JSON.stringify({owner:manager.id,state:"sent",type:"voice",file:"demo-voice"}));
  assert.equal((await start(false)).state,"new");
  assert.equal(sends.length,0);
  await Promise.all([start(true),start(true)]);
  assert.equal((await start(true)).state,"sent");
  assert.equal((await start(false)).stage,"start");
  assert.equal(sends.length,1);
  const [{url,body}]=sends;
  assert.ok(url.endsWith("/sendMessage"));
  assert.equal(body.chat_id,manager.id);
  assert.equal(body.protect_content,true);
  assert.equal(body.parse_mode,"HTML");
  assert.equal(body.text,opening);
  assert.doesNotMatch(JSON.stringify(body),/demo-voice/);
  const buttons=body.reply_markup.inline_keyboard.flat();
  assert.deepEqual(buttons.map(b=>b.callback_data),["BK29|ready","BK29|unsure"]);
  const press=b=>click(b.callback_data.slice(5));
  const unsure=await press(buttons[1]);
  assert.equal(unsure.text,encouragement);
  assert.equal(voices.length,0);
  const next=unsure.options.reply_markup.inline_keyboard.flat();
  assert.equal(next.length,1);
  await press(next[0]);
  assert.equal(voices.length,1);
  const report=await click("stats");
  const restart=await press(report.options.reply_markup.inline_keyboard.flat().find(b=>b.callback_data==="BK29|start"));
  assert.equal(restart.text,opening);
  assert.deepEqual(JSON.parse(JSON.stringify(restart.options.reply_markup)),body.reply_markup);
  await press(buttons[0]);
  assert.equal(voices.length,2);
  assert.deepEqual(voices[0],voices[1]);
  const voice=voices[0];
  assert.equal(voice.id,chat.id);
  assert.equal(voice.file,"demo-voice");
  assert.equal(voice.opts.caption,intro);
  assert.equal(voice.opts.protect_content,true);
  assert.deepEqual(voice.opts.reply_markup.inline_keyboard.flat().map(b=>b.text),Object.values(books).map(b=>b[0]));
  assert.equal(replies.length,3);
  assert.equal(db.prepare("SELECT count(*) n FROM bot_config WHERE key GLOB 'book_test_232:due:*'").get().n,0);
});

test("a missing recording offers a manual retry without silently skipping the voice",async t=>{
  const {click,replies}=await flowContext(t);
  const result=await click("ready");
  assert.equal(replies.length,1);
  assert.match(result.text,/ویس/);
  assert.equal(result.options.reply_markup.inline_keyboard[0][0].callback_data,"BK29|retry");
});
