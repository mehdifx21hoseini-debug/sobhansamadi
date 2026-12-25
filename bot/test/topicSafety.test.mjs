import test from 'node:test';
import assert from 'node:assert/strict';
import {topicReply,allowedSource,protectProduct,scopedTurn} from '../src/ai/topicSafety.js';
const now=Date.now(),h=q=>[{q,a:'',at:now-50}];
for(const [q,prev,kind] of [
 ['دکمه half رو کلا غیر فعال کنم چطور؟','','half_confirmation'],
 ['تأیید Half Close یعنی چی','','half_confirmation'],
 ['غیرفعال کنم؟','Half چیه؟','half_confirmation'],
 ['این اکسپرت VPS هست؟','','expert_vps'],
 ['ساعت چند برگذار میشه','لایو ترید کجاست','live_time'],
 ['کدوم پیجه؟','لایو استاد','live_page'],
 ['چقدر هزینه اشه؟','دوره پیشرفته چیه','course_price'],
 ['کجا show all بزنم','مارکت واچ کجاست','market_watch'],
 ['پسورد همون پسورد جمیل','حساب دمو دارم','account_password'],
 ['اینو دیدم','ثبت نام در بروکر','broker_video'],
 ['روی لبتاپ چی','ssprox روی گوشی','expert_desktop'],
 ['راستی ساعت چند برگزار میشه','لایو',undefined],
 ['هزینه دوره مقدماتی چنده','دوره پیشرفته',undefined],
 ['شکایت دارم از اکسپرت VPS','',undefined],
 ['Half روی لات ۰٫۰۱ کار نمیکنه','',undefined]
])test(q,()=>assert.equal(topicReply(q,h(prev),now)?.intent,kind));
test('half safety',()=>assert.doesNotMatch(topicReply('دکمه هالف رو خاموش کنم').answer,/false/));
test('expired',()=>assert.equal(topicReply('ساعت چند',h('لایو'),now+1800001),null));
test('cross contamination',()=>{
 assert(!allowedSource('اکسپرت',{category:'اسپات پلیر',answer:'ویندوز'}));
 assert(!allowedSource('spotplayer',{category:'SSProX V3'}));
 assert.equal(protectProduct('اکسپرت',{answer:'نصب اسپات پلیر'}).intent,'expert_clarify');
});
test('new vs followup',()=>{
 assert.equal(scopedTurn('همین نسخه نصب نمیشه',h('اکسپرت'),{},now).subjectHint,'SSProX اکسپرت');
 assert(!scopedTurn('اسپات پلیر رو نصب کردم',h('اکسپرت'),{},now).subjectHint);
});
test('mobile, live and tester continuity',()=>{
 const login=[...h('حساب دمو وصل نمیشه'),...h('با گوشی انجام دادم')];
 assert.equal(topicReply('اعتبار سنجی ناموفق',login,now)?.intent,'mobile_login');
 assert.equal(topicReply('توی گوشی منوی File نیست',h('حساب دمو'),now)?.intent,'mobile_menu');
 assert.equal(topicReply('ادرس انیستاگرام',h('لایو ترید'),now)?.intent,'live_page');
 assert.equal(topicReply('ویدئو بک تست',h('بک تست'),now)?.intent,'backtest_video');
 assert.equal(topicReply('اسپات پلیر اعتبارسنجی ناموفق',login,now),null);
});
test('platform follow-up and product downloads',()=>{
 assert.equal(topicReply('اکسپرت نسخه مک هم دارین؟','',now).intent,'expert_mac');
 assert.equal(topicReply('چطوری دانلودش کنم؟',h('اکسپرت'),now).intent,'expert_files');
 assert.equal(topicReply('چطوری دوره رو دانلود کنم؟',h('اکسپرت'),now),null);
 assert.match(topicReply('نصب نمیشه ارور میده',h('متاتریدر ۵'),now).answer,/متاتریدر ۵/);
 assert.equal(topicReply('اسپات پلیر نصب نمیشه ارور میده',h('متاتریدر ۵'),now),null);
});

import {answerQuestion} from '../src/support.js';
import {memory,message} from './labMemory.mjs';

for (const [label,previous,question,required,forbidden] of [
  ['Half protection', '', 'غیر فعال کردن دکمه Half چطوریه؟', /InpConfirmBeforeClose.*true/, /false/],
  ['VPS product boundary', '', 'اکسپرت SSProX همون VPS هست؟', /متاتریدر/, /اسپات|لایسنس/],
  ['continuation', 'لایو ترید کجاست؟', 'چه ساعتیه؟', /لایو.*اینستاگرام/, /آفلاین|شهریه/],
]) {
  test('support delivery without model access: '+label, async () => {
    const {env}=memory(process.cwd());
    const ctx=message(env, 10001, 1, question);
    const history=previous ? [{q:previous,a:'',at:Date.now()-1000}] : [];
    await answerQuestion(ctx,{temp_data:{ai_history:history}},true);
    assert.equal(ctx.sent.length,1);
    assert.match(ctx.sent[0],required);
    assert.doesNotMatch(ctx.sent[0],forbidden);
  });
}
