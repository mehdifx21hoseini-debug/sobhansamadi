import {permission,reinstall} from '../src/ai/tradingHelp.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { answers, generalAnswers } from '../src/ai/approvedAnswers.js';
import { approvedReply } from '../src/ai/approvedMatch.js';
import { askFaq } from '../src/ai/faq.js';
import { currentKnowledgeRows } from '../src/ai/kb.js';
import { guidance,guideRows } from '../src/support/guidance.js';
import { SUPPORT_INTRO_TEXT } from '../src/content/defaults.js';

test('approved copy is preserved through FAQ and guidance, including human-only routes',async()=>{
  assert.equal(answers.length,38);
  assert.equal(new Set(answers.map(x=>x.id)).size,38);
  assert.equal(generalAnswers.length,13);
  assert.equal(answers.filter(x=>x.route==='human_followup').length,7);
  const kb = currentKnowledgeRows(generalAnswers.map((r,i)=>({...r,id:i+100,category:'تأیید آکادمی · '+r.category})));
  assert.equal(kb.filter(x=>x.category.startsWith('تأیید آکادمی')).length,13+28+5);
  for(const item of answers) {
    if(item.id==='002'){assert.equal(SUPPORT_INTRO_TEXT,item.answer);continue;}
    const question=({'009':'مشکل دارم','028':'بفرستش برای پشتیبانی'})[item.id] || item.question;
    const history=JSON.stringify({ai_history:[{at:Date.now(),q:'نحوه شرکت در یک کلاس'}]});
    const result=await askFaq({},{question,history});
    assert.equal(result?.approvedId,item.id);
    const out=await guidance({},result,question);
    if (item.id==='017') {
      assert.equal(out.answer,[item.answer,permission,reinstall].join('\n\n'));
    } else assert.equal(out.answer,item.answer,item.id);
    assert.equal(out.needsHuman,item.route==='human_followup');
    if(out.needsHuman) assert.deepEqual(guideRows(out),[]);
    if(item.id==='051') assert.equal(guideRows(out)[0][0].callback_data,'BROKER_VID|DEPOSIT');
  }
});
test('short replies use only a recent turn in the same conversation',()=>{
  const past=(q,age=0)=>JSON.stringify({ai_history:[{q,at:Date.now()-age}]});
  const q='عکس رو فرستادم';
  assert.equal(approvedReply(q,past('کادر ریسک اعداد رو خراب نشون میده')).approvedId,'046');
  assert.equal(approvedReply(q,past('خطای GER30'))?.approvedId,'037');
  assert.equal(approvedReply(q,past('خطای GER30',3600000)),null);
  assert.equal(approvedReply(q,past('تغییر ایمیل')),null);
  assert.equal(approvedReply('رایگانه؟',past('اکسپرت'))?.approvedId,'007');
  assert.equal(approvedReply('رایگانه؟',past('قیمت کلاس پیشرفته')),null);
  assert.equal(approvedReply('جواب نمیدن',past('مشکل لایسنس'))?.approvedId,'050');
  assert.equal(approvedReply('جواب نمیدن'),null);
});
test('no approved shortcut for mixed errors, personal disputes or unrelated downloads',()=>{
  for(const q of ['فرق خطای ۱۰۰۲۶ و ۱۰۰۲۷ چیه؟','مبلغ 10026 در حساب','چطور پادکست دانلود کنم؟',
      'اکسپرت دانلود کردم ولی روی چارت خطا میده','میخوام از دوره شکایت کنم، چطور با مدیر تماس بگیرم؟',
      'تراکنش من نرسیده، چطور مستقیم به صرافی برداشت کنم؟','میخوام پولم رو پس بگیرم','فوروارد تست اکسپرت چیه؟']) {
    assert.equal(approvedReply(q),null,q);
  }
});
test('unseen phrasing routes to the specific answer',()=>{
  for(const [q,id] of [
    ['پیغام ۱۰۰۲۶ در متاتریدر ۵ یعنی چی؟','076'],
    ['دریافت فایل اکسپرت چطوریه؟','007'],
    ['اکسپرت ۳ میگه منقضی شده','011'],
    ['فایل اکسپرت چرا ناقص دانلود شد؟','074'],
    ['پنل اکسپرت وقتی کوچیکه شورت کات فعال نیست','083'],
    ['مشکل شماره تلفن تو ثبت نام بروکر دارم','069'],
    ['سامانه بروکر در ثبت نام ارور میده','081'],
    ['موجودی تراست بعد انتقال BNB صفر مونده','080'],
    ['دانشجو هستم، آیدی منتورم رو گم کردم','085'],
    ['همکاری برای ارائه اکسپرت دارین؟','054'],
    ['بروکر در واریز آدرس عمومی کیف رو چرا میخواد؟','051'],
    ['از بروکر برداشت با تغییر شبکه ممکنه؟','025']
  ]) assert.equal(approvedReply(q)?.approvedId,id,q);
});
test('a tutorial already watched can still reach the student eligibility check',async()=>{
 const q='ویدیو رو دیدم ولی مشکل دانلود ناقص اکسپرت حل نشد';
 const r=await guidance({},approvedReply(q),q);
 assert.equal(r.step,'student');
 assert.equal(r.needsHuman,true);
 assert.equal(approvedReply('اکسپرت GER30 خطای ۱۰۰۲۶ داره').approvedId,'076');
 assert.equal(approvedReply('روی GER30 اکسپرت خطای 10027 داره'),null);
});
