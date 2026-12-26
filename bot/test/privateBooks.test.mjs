import test from 'node:test';
import assert from 'node:assert/strict';
import {OWNER_ID, OWNER_IDS} from '../src/owner.js';
import {handleBookPreview, bookPreview} from '../src/content/bookPreview.js';
import {BOOK_AUDIO_PARTS} from '../src/contentMenus.js';

const chat = {id:Number(OWNER_ID),type:"private"};
const calls = [];
const DB = {prepare(sql){return {
  bind(key){this.key=key;return this},
  async run(){return {meta:{changes:0}}},
  async first(){return sql.includes("FROM content_library") ? {file_id:this.key,file_type:this.key.endsWith("PDF")?"document":"audio"} : null},
  async all(){return {results:Object.entries(BOOK_AUDIO_PARTS).flatMap(([id,parts])=>[
    {content_id:"BOOK_"+id+"_PDF",file_type:"document"},
    ...parts.map(([,content_id])=>({content_id,file_type:"audio"}))])}}
}}};
const send = (...args)=>calls.push(args);
const ctx = {chat,from:chat,callbackQuery:{message:{chat}},env:{DB},answerCallbackQuery:async()=>{},
  reply:send,replyWithPhoto:send,api:{sendDocument:send,sendAudio:send}};
test("private book preview ignores other accounts, groups, unknown buttons and duplicate claims",async()=>{
  for(const change of [{from:{id:OWNER_IDS[1]}},{from:{id:1}},{chat:{...chat,type:"group"}},{chat:{...chat,id:22}},{callbackQuery:{message:{chat:{id:2,type:"private"}}}}])
    await handleBookPreview({...ctx,...change},"BK29|02");
  for(const bad of ["00","02|9","01|pdf|extra","02|other"]) await handleBookPreview(ctx,"BK29|"+bad);
  assert.equal(calls.length,0);
  assert.equal((await bookPreview({DB,BOT_TOKEN:"fake"},true)).state,"locked");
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
