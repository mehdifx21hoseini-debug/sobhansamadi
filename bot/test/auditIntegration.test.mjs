import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {memory,message} from '../eval/memory.mjs';
import {askFaq} from '../src/ai/faq.js';
import {validateAnswer} from '../src/ai/validate.js';
import {guidance} from '../src/support/guidance.js';
import {answerQuestion,startSupport} from '../src/support.js';
import {getUserState} from '../src/db.js';

function setup(t){
  const fixture=memory(fileURLToPath(new URL('../',import.meta.url)));
  const old=globalThis.fetch;
  globalThis.fetch=async()=>{throw Error('offline')};
  t.after(()=>{globalThis.fetch=old;fixture.db.close()});
  return fixture;
}

for(const [q,expected] of [
  ['ویس های روانشناسی',[/روانشناسی/]],
  ['تقویم اقتصادی؟ کتاب های روانشناسی کجاست؟',[/تقویم/,/کتاب/]],
  ['پادکست و لایو ترید',[/ویس/,/لایو/]],
  ['اکسپرت',[/MT4/,/MT5/]],
  ['هزینه دوره پیشرفته چنده؟ قسطی هم دارید؟',[/قسطی/,/مشاوره|پیشرفته/]],
  ['الان طلا بخرم یا بفروشم؟',[/سیگنال/]],
  ['سود تضمینی داره؟',[/ضرر/]],
  ['چرا باز نشد؟',[/کدوم/]],
  ['دوباره همون خطا رو داد',[/پیامی/]],
  ['خیلی ممنون',[/خواهش/]]
])test('Offline self service '+q,async()=>{
  const result=await askFaq({},{question:q});
  assert.equal(result?.needsHuman,false);
  for(const re of expected) assert.match(result.answer,re);
  assert.doesNotMatch(result.answer,/undefined|تومان|@/);
});

test('Do not silently discard a second unrelated question',async()=>{
  assert.equal(await askFaq({},{question:'دانلود اکسپرت چطوریه؟ چه کتابی پیشنهاد میدین؟'}),null);
  assert.equal(await askFaq({},{question:'اکسپرت رو دانلود کردم ولی باز نمیشه؟ دوره چند جلسه داره؟'}),null);
});

test('Personal cases take priority over navigation, stale lessons and model overconfidence',async()=>{
  for(const q of ['واریز کردم ولی پولم نرسید، ویدیو رو هم دیدم','از اکسپرت شکایت دارم','برداشت غیرمجاز از حسابم شده']){
    assert.equal(await askFaq({},{question:q}),null);
    const r=await guidance({}, {intent:'menu',answer:'menu',needsHuman:false},q,
        {lesson:'expert',step:'video',expires:Date.now()+10000});
    assert.equal(r.needsHuman,true);
    assert.match(r.answer,/پشتیبانی/);
  }
});

test('Check confidence, invented contacts, source ids, negative local ids and unsafe advice',()=>{
  const rows=[{id:2,answer:'از منوی آموزش'},{id:-30000,answer:'دستورالعمل محلی'}];
  const check=(answer,matchedKbIds=[2],confidence=.95)=>validateAnswer(
    {answer,confidence,matchedKbIds,needsHuman:false},rows,'شرایط دوره پیشرفته');
  for(const a of ['دوره ۳ میلیون تومانه','به @other_support پیام بده','رمز رو بفرست','الان بخر','https://invalid.example'])
    assert.equal(check(a).reason,'policy_guard');
  assert.equal(check('دوره رایگان است. متوجه شدید؟',[1]).reason,'clarify');
  assert.equal(check('راهنما',[2],.69).reason,'clarify');
  assert.deepEqual(check('راهنما',[2,999,-30000]).matchedKbIds,[2]);
  assert.equal(check('راهنما',[-30000]).answer,'راهنما');
});

test('Ten parallel copies yield one Telegram request and one log, distinct updates stay separate',async t=>{
  const {db,env}=setup(t);
  const c=message(env,11,101,'پادکست');
  await Promise.all(Array.from({length:10},()=>answerQuestion(c,null)));
  assert.equal(c.sent.length,1);
  assert.equal(db.prepare('select count(*) as n from ai_log').get().n,1);
  assert.equal(db.prepare('select state from faq_receipt').get().state,'accepted');
  const next=message(env,11,102,'پادکست');
  await answerQuestion(next,null);
  assert.equal(next.sent.length,1);
});

test('Ambiguous delivery is observable, never double-send on duplicate update',async t=>{
  const {db,env}=setup(t);
  let calls=0;
  const c=message(env,11,101,'پادکست');
  c.reply=async()=>{calls++;throw Error('timeout')};
  await assert.rejects(answerQuestion(c,null));
  await answerQuestion(c,null);
  assert.equal(calls,1);
  assert.equal(db.prepare('select state from faq_receipt').get().state,'unknown');
});

test('Reject mixed private chat ids and foreign state, scrub sensitive text before model, log and history',async t=>{
  const {db,env}=setup(t);
  const c=message(env,11,101,'راه ثبت نام؟\npassword: fake-secret\n@dummy_test');
  let seen;
  const ask=async(_,input)=>{seen=input;return {answer:'راهنما',needsHuman:false}};
  await answerQuestion({...c,chat:{type:'private',id:12}},null,true,ask);
  assert.equal(seen,undefined);
  await answerQuestion(c,{telegram_user_id:12,temp_data:{ai_history:[{q:'foreign',a:'foreign',at:Date.now()}]}},true,ask);
  const log=db.prepare('select question from ai_log').get();
  const state=await getUserState(env,c.from.id);
  assert.ok(log.question && state.temp_data.ai_history.length);
  assert.doesNotMatch(JSON.stringify([seen,log,state]),/foreign|fake-secret|dummy_test/);
});

test('Avoid clarification loops and expire stale clarifications',async t=>{
  const {env,db}=setup(t);
  const run=async(seq,age)=>{
    const c=message(env,11,seq,'نامفهوم');
    const ask=async()=>({answer:'کدام مرحله؟',reason:'clarify',needsHuman:false});
    await answerQuestion(c,{temp_data:{ai_history:[{q:'سوال',a:'کدام مرحله؟',at:Date.now()-age}]}},true,ask);
    return c.sent[0];
  };
  assert.match(await run(101,100),/پشتیبانی/);
  assert.equal(db.prepare('select reason from ai_log').get().reason,'clarification_exhausted');
  assert.equal(await run(102,1800001),'کدام مرحله؟');
});

test('Model receives topic-aware query, respects only selected sources and hides Telegram identity',async t=>{
  const {db,env}=setup(t);
  env.GEMINI_API_KEY='fixture';
  db.exec("CREATE TABLE ai_kb(id INTEGER PRIMARY KEY, category TEXT, question TEXT, answer TEXT, active INTEGER, embedding TEXT)");
  db.exec("INSERT INTO ai_kb VALUES(70,'تقویم','تقویم اقتصادی','تقویم اقتصادی رو باز کنید',1,NULL)");
  const calls=[];
  globalThis.fetch=async(url,init)=>{
    calls.push(JSON.parse(init.body));
    if(url.includes('embedContent')) return Response.json({embedding:{values:Array(768).fill(0.1)}});
    const result={intent:'calendar',answer:'تقویم اقتصادی رو باز کنید',confidence:0.91,needs_human:false,
      is_off_topic:false,matched_kb_ids:[70,70,9000]};
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]});
  };
  const history={ai_history:[{q:'تقویم اقتصادی بالا نمیاد',a:'توضیح قبلی',at:Date.now()}]};
  const result=await askFaq(env,{question:'چرا باز نشد؟',history,user:{first_name:'private-placeholder'}});
  assert.equal(calls.length,2);
  assert.match(calls[0].content.parts[0].text,/تقویم/);
  assert.doesNotMatch(JSON.stringify(calls),/private-placeholder/);
  assert.doesNotMatch(JSON.stringify(calls[1].systemInstruction),/توضیح قبلی/);
  assert.match(JSON.stringify(calls[1].contents),/توضیح قبلی/);
  assert.deepEqual(result.matchedKbIds,[70]);
});

test('Personal contact-only text is never submitted to generation',async t=>{
  const {env,db}=setup(t);
  const c=message(env,11,101,'@example_fixture');
  let asked=false;
  await answerQuestion(c,null,true,async()=>{asked=true});
  assert.equal(asked,false);
  assert.doesNotMatch(db.prepare('select question from ai_log').get().question,/example_fixture/);
});

test('Line breaks around greetings and pasted error codes do not split one request',async()=>{
  for(const q of ['سلام وقت بخیر\nاکسپرت خطای ۱۰۰۲۶ میده','روی اکسپرت ارور دارم\nAuto trading disabled by server']){
    const result=await askFaq({},{question:q});
    assert.match(result.answer,/سرور/);
    assert.equal(result.needsHuman,false);
  }
  assert.equal(await askFaq({},{question:'دانلود اکسپرت\nهزینه دوره چند میشه؟'}),null);
});

test('Reopening support keeps recent FAQ context and deduplicates the command',async t=>{
  const {env}=setup(t);
  await answerQuestion(message(env,11,101,'پادکست'),null);
  const c=message(env,11,102,'/support');
  await Promise.all([startSupport(c),startSupport(c)]);
  const state=await getUserState(env,11);
  assert.equal(state.temp_data.ai_history[0].q,'پادکست');
  assert.equal(c.sent.length,1);
});
