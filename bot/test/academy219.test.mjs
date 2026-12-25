import test from 'node:test';
import assert from 'node:assert/strict';
import {academyReply,reviewOutput} from '../src/support/academy.js';
import {answerQuestion} from '../src/support.js';
import {getUserState} from '../src/db.js';
import {memory,message} from './labMemory.mjs';
import {generateAnswer} from '../src/ai/gemini.js';
import {buildSystemPrompt} from '../src/ai/prompt.js';
import {spotAnswer} from '../src/spot/guide.js';

for(const [q,expect,escalate=false] of [
 ['من هزینه دوره پیشرفته رو واریز کردم',/پیگیری|بررسی پرداخت/,true],
 ['شهریه رو پرداخت کردم',/بررسی پرداخت/,true],
 ['برای ثبت نام در کلاس پیشرفته واریز کردم',/بررسی پرداخت/,true],
 ['واریز کردم',/شارژ حساب/],
 ['برای دوره و شارژ بروکر واریز کردم',/منظورتون/],
 ['بدون دست زدن اکسپرت نصف حجم رو بست!',/ژورنال/,true],
 ['نمی‌خوام نصف حجم معامله خودکار بسته بشه',/جلوی بسته/],
 ['اسپات پلیر نیست، شکایت دارم',/@sobhansforex/,true],
 ['در اکسپرت قیمت تغییر کرد و معامله باز نمی‌شود',/کد دقیق/],
 ['SSProX: Market send aborted: insufficient margin',/متوقف شده/],
 ['حجم اکسپرت از ۰٫۱ کمتر نمیاد',/نام نماد/],
 ['دکمه algo trading فعاله تنظیم common رو چیکار کنم',/Allow Algo Trading/],
 ['هزینه دوره برام سنگینه',/رایگان/],
 ['پیام ارسال نمیشه',/تلگرام/],
 ['سلام.ایا امکان شرکت در لایوترید ها وجود داره',/آرشیو/],
 ['فیلم هدف گذاری ۲۰۲۷',/sobhanforex\/1859/]
])test(q,async()=>{
 const x=await academyReply({},q);
 assert.match(x.answer,expect);assert.equal(x.needsHuman,escalate);
 assert.doesNotMatch(x.answer,/false|ویدیوی آموزش واریز|من سبحان/);
});
test('negative controls do not intercept broker, unrelated numbers or sensitive explicit errors',async()=>{
 for(const q of ['برداشت از حساب بروکر','واریز تتر به بروکر','۴','ساعت بازار شنبه','Common تیک زده شده خطای ۱۰۰۲۶ در متاتریدر','من امروز فیلم دیدم','مراحل ثبت نام بروکر'])assert.equal(await academyReply({},q),null,q);
});
test('brand claims and exclusivity are blocked',()=>{
 for(const answer of ['من سبحان صمدی هستم','تنها شخصی هستم که در ایران لایو دارم','سود تضمینی دارید'])
 assert.doesNotMatch(reviewOutput('لایو دارید؟',{answer}).answer,/من سبحان|تنها شخص|تضمینی/);
});
test('device restore and unsupported platform boundaries',()=>{
 const first=spotAnswer('اسپات پلیر لپ تاپم رو عوض کردم');
 assert.equal(first.needsHuman,false);assert.match(first.answer,/@samadiforex/);
 const mac=spotAnswer('مک بوک خریدم',first.context);
 assert.match(mac.answer,/مک/);assert.equal(mac.needsHuman,false);
 assert.match(spotAnswer('دوره رو نمیاره',mac.context).answer,/فهرست/);
 for(const device of ['آیفون','وب'])assert.match(spotAnswer('لایسنس '+device,mac.context).answer,/@samadiforex/);
});
test('live handler keeps isolated state and delivers one answer for each step',async()=>{
 const {env,db}=memory(process.cwd());let n=0;
 async function ask(id,q){
  const ctx=message(env,id,++n,q);
  await answerQuestion(ctx,await getUserState(env,id),true,async()=>({answer:'پاسخ آزمایشی'}));
  assert.equal(ctx.sent.length,1);return ctx.sent[0];
 }
 await ask(41,'متاتریدر روی لپ تاپ نصب نمیشه');
 assert.match(await ask(41,'ویندوز ۱۰ خطای نصب'),/۴.*۵/);
 assert.doesNotMatch(await ask(42,'۴'),/متاتریدر/);
 assert.match(await ask(41,'۴'),/متاتریدر ۴.*ویندوز ۱۰/);
 await ask(41,'جوابمو ندادن');
 assert.match(await ask(41,'امروز شنبست نیستن؟'),/یکشنبه/);
 assert.match(await ask(42,'واریز کردم'),/شارژ/);
 assert.match(await ask(42,'شهریه'),/پشتیبانی/);
 assert.equal(db.prepare('select count(*) n from support_tickets').get().n,1);
 db.close();
});
test('Gemini boundary uses masked user context, no real requests',async()=>{
 const old=globalThis.fetch;let body;
 globalThis.fetch=async(_,opt)=>{body=JSON.parse(opt.body);return Response.json({candidates:[{content:{parts:[{text:'{"answer":"ok"}'}]}}]});};
 try{
  const {systemPrompt}=buildSystemPrompt({upd:{history:JSON.stringify({ai_history:[{q:'متاتریدر من',a:'کدام نسخه؟'}]})},rows:[]});
  await generateAnswer({GEMINI_API_KEY:'fake'},systemPrompt,'رمز: secret789');
  assert.doesNotMatch(JSON.stringify(body),/secret789/);
  assert.doesNotMatch(JSON.stringify(body.systemInstruction),/متاتریدر من/);
  assert.match(JSON.stringify(body.contents),/متاتریدر من/);
 }finally{globalThis.fetch=old;}
});
