import test from 'node:test';
import assert from 'node:assert/strict';
import { expertHelp,formatExpertAnswer } from '../src/ai/expertHelp.js';
import { askFaq } from '../src/ai/faq.js';
import { boundedAnswer,deliverReply } from '../src/support.js';
import { guidance,guideRows } from '../src/support/guidance.js';
import { finishUpdate } from '../src/worker.js';

test('reviewed SSProX answers survive model outages and never conflate server and terminal',async()=>{
 for(const [question,yes,no] of [
  ['اکسپرت Auto trading disabled by server',/10026/,/10027/],
  ['ارور ۱۰۰۲۷',/10027/,/10026/],
  ['اکسپرت 10010',/کدوم نسخه/,/DONE_PARTIAL/],
  ['بعد نصب اکسپرت اعداد کندل تایم به شکل مربع شدن',/تایپ/,/Region|non-Unicode/i],
  ['معاملات دستی بسته میشن در ژورنال ذخیره نمیشوند',/تضمین نمی/,/خاموش کنید|false/],
  ['ارزش تیک با زیان محاسبه شده همخوان نیست',/مشخصات قرارداد/,/حتماً بروکر/],
 ]){
   const r=await askFaq({},{question});
   assert.ok(r,question);
   const answer=await guidance({},r,question);
   assert.match(answer.answer,yes);assert.doesNotMatch(answer.answer,no);
   assert.equal(answer.needsHuman,false);
 }
 for(const q of ['دوره 10010 تومنه؟','اسپات پلیر عدد نشان نمیدهد','متاتریدر برای واریز','ژورنال معاملات دستی و شکایت دارم','کد 10010 در MT5'])assert.equal(expertHelp(q),null);
 assert.equal(formatExpertAnswer('اکسپرت','کد ۱۰.۰۲۶ و قیمت ۱۰.۰۲۶'),'کد 10026 و قیمت ۱۰.۰۲۶');
});

test('direct replies keep the tutorial button without a repeated preamble',async()=>{
 const answer='از Tools شروع کنید.';
 const g=await guidance({},{answer,needsHuman:false},'اکسپرت میانبر');
 assert.equal(g.answer,answer);
 assert.equal(guideRows(g)[0][0].callback_data,'EXPERT_VIDEOS');
 const fail=await guidance({},null,'اکسپرت میانبر');
 assert.ok(fail.needsHuman && fail.answer.includes('فعلاً'));
});

test('slow update keeps the original task alive and slow model produces one fallback',async()=>{
 let resolve,background;
 const task=new Promise(done=>{resolve=done;});
 const ack=await finishUpdate(task,{waitUntil:p=>{background=p;}},1);
 assert.equal(ack.status,200);assert.ok(background);
 assert.equal(await boundedAnswer(task,1),null);
 resolve('done');assert.equal(await background,'done');
 assert.equal(await finishUpdate(Promise.resolve(1),{waitUntil:()=>assert.fail()},5),1);
});

test('failed keyboard can fall back to text and ambiguous sends never duplicate',async()=>{
 const calls=[];
 const ctx={reply:async (...args)=>{calls.push(args);if(calls.length===1)throw {error_code:400,description:'BUTTON_DATA_INVALID'};}};
 await deliverReply(ctx,'ok',{reply_markup:{}});
 assert.deepEqual(calls[1],['ok']);
 let n=0;
 await assert.rejects(deliverReply({reply:async()=>{n++;throw Error('timeout')}},'test'));
 assert.equal(n,1);
});

test('desktop, permissions and menu guidance do not guess compatibility or send financial cases to a video',async()=>{
 const web=expertHelp('آیا میشه از اکسپرت SSProX روی متاتریدر ۵ تحت وب در ویندوز ۷ نسخه ۳۲ بیتی استفاده کرد؟');
 assert.match(web.answer,/وب یا موبایل/);
 assert.match(web.answer,/سازگاری/);
 assert.equal(expertHelp('اعلان اکسپرت روی گوشی چطور فعال میشه؟'),null);
 const trade=expertHelp('اکسپرت نصب شده و الگو ترید هم فعاله ولی معامله باز نمی‌کنه');
 assert.match(trade.answer,/History/);assert.match(trade.answer,/Experts/);
 const menu=await askFaq({},{question:'چطور به تقویم اقتصادی دسترسی داشته باشم؟'});
 assert.match(menu.answer,/تقویم اقتصادی/);
 const question='ویدیوی آموزش واریز و برداشت رو از کدوم قسمت ربات ببینم؟';
 const answer=await guidance({},await askFaq({},{question}),question);
 assert.equal(guideRows(answer)[0][0].callback_data,'BROKER_VID|DEPOSIT');
 assert.doesNotMatch(answer.answer,/رایگان|بزرگوار/);
 const unresolved=question+' مبلغ واریز نرسیده';
 assert.equal(await askFaq({},{question:unresolved}),null);
 assert.equal((await guidance({},null,unresolved)).reason,'personal_case');
});
