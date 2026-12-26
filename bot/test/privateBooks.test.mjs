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
  reply:send,replyWithPhoto:send,api:{sendDocument:send,sendAudio:send,sendMediaGroup:send}};
test("private book preview ignores other accounts, groups, unknown buttons and the previous recipient",async()=>{
  for(const change of [{from:{id:OWNER_ID}},{from:{id:1}},{chat:{...chat,type:"group"}},{chat:{...chat,id:22}},{callbackQuery:{message:{chat:{id:2,type:"private"}}}}])
    await handleBookPreview({...ctx,...change},"BK29|02");
  for(const bad of ["00","02|9","01|pdf|extra","02|other"]) await handleBookPreview(ctx,"BK29|"+bad);
  assert.equal(calls.length,0);
  await handleBookPreview({...ctx,from:{id:OWNER_ID},chat:{id:OWNER_ID,type:"private"},
    callbackQuery:{message:{chat:{id:OWNER_ID,type:"private"}}}},"BK29|02");
  assert.equal(calls.length,0);
});
test("one tap sends every track in editorial order from the card or the PDF",async()=>{
  async function click(action){
    await handleBookPreview(ctx,"BK29|"+action);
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
      stmt.first = async function(){return this.key === "private_book_preview_231" ? {value:state} : first.call(this)};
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
    assert.match(body.text,/قبلاً.*هدیه دادم/);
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
