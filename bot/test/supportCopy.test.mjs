import test from 'node:test';
import assert from 'node:assert/strict';
import {fixBidi} from '../src/ai/bidi.js';
import {guidance} from '../src/support/guidance.js';
import {askFaq} from '../src/ai/faq.js';
import {tradingHelp} from '../src/ai/tradingHelp.js';
import {spotAnswer} from '../src/spot/guide.js';
import {approvedReply} from '../src/ai/approvedMatch.js';

test('general referrals are warm, actionable, and still create human follow-up',async()=>{
  for(const [q,result] of [
    ['میخوام مستقیم صحبت کنم',null],
    ['میخوام شکایت کنم',{needsHuman:true}],
    ['درخواست خاصی دارم',{answer:'این موضوع نیاز به بررسی بیشتری داره.'}],
    ['واریز کردم پول نرسید',{answer:'این موضوع به بررسی بیشتری نیاز داره.'}],
  ]){
    const r=await guidance({},result,q);
    assert.ok(r.needsHuman);
    assert.match(r.answer,/^سلام بزرگوار، وقتتون بخیر/);
    assert.match(r.answer,/@sobhansforex/);
    assert.match(r.answer,/09121575569/);
    assert.match(r.answer,/یکشنبه تا جمعه/);
    assert.doesNotMatch(r.answer,/بررسی بیشتر|samadiforex/);
  }
  assert.match(approvedReply('میخوام با پشتیبانی صحبت کنم').answer,/@sobhansforex/);
});

test('license requests retain a direct route and technical questions keep their instructions',()=>{
  for(const q of ['کد لاینسس رو چجوری دریافت کنم؟؟','لایسنس اندروید رو چطور بگیرم؟','لایسنس به دستم نرسیده','اسپات پلیر خطای ۲۵۲']){
    const r=spotAnswer(q);
    assert.equal(r.needsHuman,false,q);assert.equal(r.licenseContact,true,q);
    assert.match(r.answer,/^سلام بزرگوار.*\n[\s\S]*@samadiforex/);
    assert.doesNotMatch(r.answer,/نفرست|بدون کلید|بررسی بیشتر/);
  }
  for(const q of ['اسپات پلیر ۴۰۴','شناسه لایسنس کجاست','اسپات پلیر مشکل داره','لایسنس ویندوز']){
    assert.doesNotMatch(spotAnswer(q).answer,/نفرست|بدون کلید/);
  }
  const mobile=spotAnswer('برای دیدن مجموعه پیشرفته حتما کامپیوتر لازمه؟ نمیشه روی گوشیم ببینم؟');
  assert.match(mobile.answer,/اندروید.*نیازی به کامپیوتر ندارید.*آیفون/);
  assert.match(mobile.answer,/@samadiforex/);
  assert.equal(mobile.needsHuman,false);
  assert.match(spotAnswer('کد لایسنس رو کجا بزنم').answer,/License/);
  assert.doesNotMatch(approvedReply('اسپات پلیر از کامپیوترم پاک شده').answer,/نفرست/);
});

test('desktop startup issues get a terminal update before any EA replacement',async()=>{
  for(const question of ['اکسپرت اجرا نمیشه','اکسپرت روی متاتریدر ۵ کار نمی‌کنه','SSProX بالا نمیاد','اکسپرت رو نمی تونم نصب کنم','اکسپرت روی چارت لود نمیشه','SSProX failed to load']){
    const r=await askFaq({},{question});
    assert.match(r.answer,/متاتریدر.*به‌روز.*MT4 یا MT5.*سایت رسمی بروکر/);
    assert.ok(r.answer.indexOf('به‌روز')<r.answer.indexOf('Experts'));
    assert.match(r.answer,/دمو/);
    assert.equal(r.needsHuman,false);
  }
  const history={ai_history:[{at:Date.now(),q:'نحوه نصب اکسپرت'}]};
  assert.match(tradingHelp('بازم اجرا نمیشه',history).answer,/سایت رسمی بروکر/);
  assert.doesNotMatch(tradingHelp('متاتریدر رو آپدیت کردم ولی اکسپرت اجرا نمیشه').answer,/سایت رسمی بروکر/);
  for(const q of ['اکسپرت روی موبایل اجرا نمیشه','اکسپرت روی متاتریدر وب کار نمیکنه','اکسپرت اجرا نمیشه خطای 10026','سشن ها در اکسپرت کار نمیکنه','اسپات پلیر اجرا نمیشه','حین معامله اکسپرت سفارش باز نمیکنه']){
    assert.doesNotMatch(tradingHelp(q)?.answer||'',/سایت رسمی بروکر/);
  }
});

test('Telegram handles stay clickable after Persian text formatting',async()=>{
  const general=await guidance({},null,'میخوام مستقیم صحبت کنم');
  const license=spotAnswer('لایسنس به دستم نرسیده');
  assert.match(fixBidi(general.answer),/@sobhansforex/);
  assert.match(fixBidi(license.answer),/@samadiforex/);
  const links='به @support_team1 یا https://t.me/support_team1 پیام بدید.';
  assert.equal(fixBidi(links),links);
});
