import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {askFaq} from '../src/ai/faq.js';
import {tradingHelp} from '../src/ai/tradingHelp.js';
import {offerPhoto, photoCallback, screenAdvice,photoText} from '../src/support/tradingPhoto.js';

test('dow expiry first, no fixed ticker, installation limited to EA, no repeated orders',async()=>{
  for (const q of ['داوجونز معامله باز نمیکنه','روی US30.Z26 نمیتونم معامله کنم','روی داو جونز نمیشه معامله باز کرد','DJ30 مشکل داره']) {
    const a=await askFaq({},{question:q});
    assert.match(a.answer,/^برای داوجونز.*سررسید/);
    assert.doesNotMatch(a.answer,/Z26|H27/);
    assert.match(a.answer,/AutoTrading.*Algo Trading/);
    assert.match(a.answer,/فقط فایل خودش.*حذف کنید/);
    assert.match(a.answer,/History/);
  }
  for(const q of ['روی طلا نمیشه معامله باز کرد','ریسک به ریوارد کار نمیکنه','سشن ها نمایش داده نمیشه','اکسپرت روی نماد خاص کار نمیکنه','الگو تریدینگ روشنه معامله باز نمیشه']) {
    const a=await askFaq({},{question:q});
    assert.match(a.answer,/ذخیره کنید/);assert.match(a.answer,/MT4 یا MT5/);
    assert.doesNotMatch(a.answer,/داوجونز/);
  }
  for (const q of ['ارور 10026 روی داوجونز','داوجونز معامله باز نمیشه خطای ۱۰۰۱۹','روی داوجونز با گوشی معامله باز نمیشه','بعد نصب مجدد هنوز US30 باز نمیشه']) {
    const a=await askFaq({},{question:q});
    assert.match(a.answer,/سررسید/);assert.doesNotMatch(a.answer,/حذف کنید/);
  }
  for(const q of ['سشن در تقویم ربات اشتباهه','نرخ طلا الان چنده؟','چه ساعتی داوجونز بخرم؟','ژورنال چرا معاملات باز رو ثبت نمیکنه','با برداشت تتر مشکل دارم','تنظیمات ریسک به ریوارد کجاست؟'])assert.equal(tradingHelp(q),undefined,q);
});
test('recent technical context helps a follow-up but another subject is isolated',()=>{
  const h={ai_history:[{q:'داوجونز معامله باز نمیشه',at:Date.now()}]};
  assert.match(tradingHelp('روشنه ولی هنوز حل نشد',h).answer,/سررسید/);
  assert.equal(tradingHelp('بازم تقویم اشتباهه',h),undefined);
  assert.match(tradingHelp('مشکل سشن دارم').answer,/M15/);
  assert.match(tradingHelp('ریسک به ریوارد نمایش داده نمیشه').answer,/TP Levels/);
});
function fixture(t) {
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE user_state(telegram_user_id TEXT)');
  const env={BOT_TOKEN:'fake',GEMINI_API_KEY:'fake',DB:{prepare(q){
    let args=[];return {bind(...values){args=values;return this},async first(){return db.prepare(q).get(...args)},async run(){return db.prepare(q).run(...args)}};
  }}};
  const calls={ai:0,files:0,fail:false,badFile:false,malformed:false};
  const fetchOrig=globalThis.fetch;
  globalThis.fetch=async (url,opt)=>{
    if(url.startsWith('https://api.telegram.org/file/')){
      calls.files++;
      return new Response(new Uint8Array([calls.badFile?0:255,216,255,1,1]));
    }
    assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'));
    calls.ai++;
    assert.doesNotMatch(opt.body,/file_id|telegram.org|privateMarker/);
    assert.equal(JSON.parse(opt.body).contents[0].parts[0].inlineData.mimeType,'image/jpeg');
    if(calls.fail)return new Response('fail',{status:503});
    const text=JSON.stringify({issue:calls.malformed?'malicious extra text':'server_disabled',dow:true,secret:'privateMarker'});
    return Response.json({candidates:[{content:{parts:[{text}]}}]});
  };
  t.after(()=>{globalThis.fetch=fetchOrig;db.close()});
  const make=(id,n=8)=>{
    const chat={type:'private',id},from={id},me={id:999,is_bot:true};
    const msg={message_id:n,from,chat,caption:'privateMarker',date:Math.floor(Date.now()/1000),photo:[{file_id:'ref',width:900,height:600,file_size:5}]};
    const reply=async(text,options)=>({text,options});
    return {env,chat,from,me,message:msg,reply,editMessageReplyMarkup:async()=>{},answerCallbackQuery:async text=>text,
      callbackQuery:{data:'MTIMG:'+n,message:{from:me,chat,reply_to_message:msg}},
      api:{getFile:async()=>({file_size:5,file_path:'photos/file_1.jpg'})}};
  };
  return {calls,db,make};
}
test('consent required and 20 simultaneous confirmations spend at most one call per user',async t=>{
  const {calls,db,make}=fixture(t);
  const c=make(44);
  assert.match((await offerPhoto(c)).text,/Gemini/);
  assert.equal(calls.ai,0); assert.equal(calls.files,0);
  const replies=await Promise.all(Array.from({length:20},(_,i)=>photoCallback(make(44,100+i))));
  assert.equal(calls.ai,1);
  assert.equal(replies.filter(x=>x.text.includes('10026')).length,1);
  assert.ok(replies.every(x=>!x.text.includes('privateMarker')));
  assert.equal(replies.filter(x=>x.text.includes('فقط یک عکس')).length,19);
  assert.match((await photoCallback(c)).text,/فقط یک عکس/);
  assert.match((await offerPhoto(c)).text,/فقط یک عکس/);
  const other=make(55);
  const replyTo=other.message;
  other.message={text:'بررسی عکس',reply_to_message:replyTo};
  assert.match((await photoText(other,()=>assert.fail())).text,/10026/);
  assert.equal(calls.ai,2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trading_photo_usage').get().n,2);
  assert.deepEqual(Object.keys(db.prepare('SELECT * FROM trading_photo_usage LIMIT 1').get()),['user_id','used_at']);
});
test('wrong actor, expired callback, album, private credentials and invalid downloads cannot spend quota',async t=>{
  const {calls,make}=fixture(t);
  for(const mutate of [c=>c.from={id:123},c=>c.chat.type='group',c=>c.message.date-=1300,c=>c.message.media_group_id='x',
    c=>c.message.caption='Investor Password',c=>c.message.forward_origin={},c=>c.callbackQuery.data='MTIMG:90',
    c=>c.callbackQuery.message.from={id:55},c=>c.message.photo[0].file_size=10**8]){
    const c=make(11);mutate(c);await photoCallback(c);
  }
  assert.equal(calls.ai,0);assert.equal(calls.files,0);
  calls.badFile=true;await photoCallback(make(11));assert.equal(calls.ai,0);
  calls.badFile=false;calls.fail=true;
  const fail=await photoCallback(make(11));assert.match(fail.text,/نتیجه/);
  await photoCallback(make(11));assert.equal(calls.ai,1);
  calls.fail=false;calls.malformed=true;
  assert.doesNotMatch((await photoCallback(make(12))).text,/malicious|privateMarker/);
  assert.match(screenAdvice({issue:'session_settings'}),/Sessions/);
  assert.match(screenAdvice({issue:'risk_settings'}),/Risk to Reward/);
  assert.doesNotMatch(screenAdvice({issue:'market_closed'}),/حذف کنید/);
});
