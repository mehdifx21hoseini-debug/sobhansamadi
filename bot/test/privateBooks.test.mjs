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
    ...parts.map(([,content_id])=>({content_id,file_type:"audio"}))])}}
}}};
const send = (...args)=>calls.push(args);
const ctx = {chat,from:chat,callbackQuery:{message:{chat}},env:{DB},answerCallbackQuery:async()=>{},
  reply:send,replyWithPhoto:send,api:{sendDocument:send,sendAudio:send}};
test("private book preview ignores other accounts, groups, unknown buttons and the previous recipient",async()=>{
  for(const change of [{from:{id:OWNER_ID}},{from:{id:1}},{chat:{...chat,type:"group"}},{chat:{...chat,id:22}},{callbackQuery:{message:{chat:{id:2,type:"private"}}}}])
    await handleBookPreview({...ctx,...change},"BK29|02");
  for(const bad of ["00","02|9","01|pdf|extra","02|other"]) await handleBookPreview(ctx,"BK29|"+bad);
  assert.equal(calls.length,0);
  await handleBookPreview({...ctx,from:{id:OWNER_ID},chat:{id:OWNER_ID,type:"private"},
    callbackQuery:{message:{chat:{id:OWNER_ID,type:"private"}}}},"BK29|02");
  assert.equal(calls.length,0);
});
test("each book card, PDF, audio track and return path",async()=>{
  async function click(action){
    await handleBookPreview(ctx,"BK29|"+action);
    assert.equal(calls.length,1);
    const result=calls.pop();
    assert.equal(result.at(-1).protect_content,true);
    return result;
  }
  for(const [id,parts] of Object.entries(BOOK_AUDIO_PARTS)){
    const card=(await click(id)).at(-1).reply_markup.inline_keyboard;
    assert.equal(card[0][0].callback_data,"BK29|"+id+"|0");
    assert.equal(card[1][0].callback_data,"BK29|"+id+"|pdf");
    assert.equal((await click(id+"|pdf"))[1],"BOOK_"+id+"_PDF");
    for(const [i,[,key]] of parts.entries()){
      const [target,file,opts]=await click(id+"|"+i);
      assert.equal(target,chat.id);
      assert.equal(file,key);
      if(parts[i+1])assert.equal(opts.reply_markup.inline_keyboard[0][0].callback_data,"BK29|"+id+"|"+(i+1));
    }
    assert.equal((await click(id+"|parts")).at(-1).reply_markup.inline_keyboard.length,parts.length+1);
  }
  assert.equal((await click("list")).at(-1).reply_markup.inline_keyboard.length,4);
});

test("one verified private delivery, no fallback to the default owner",async t=>{
  let current = "wrong", sent = 0, state;
  const env = {BOT_TOKEN:"fake", DB:{prepare(sql){
    const stmt = DB.prepare(sql);
    if (sql.includes("SELECT value FROM bot_config")) {
      const first = stmt.first;
      stmt.first = async function(){return this.key === "private_book_preview_230" ? {value:state} : first.call(this)};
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
