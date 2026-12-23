import test from 'node:test';
import assert from 'node:assert/strict';
import { askFaq } from '../src/ai/faq.js';
import { expertHelp } from '../src/ai/expertHelp.js';
import { tradingHelp } from '../src/ai/tradingHelp.js';

const ask = (question, history) => askFaq({}, { question, history });
const history = (q, age = 0) => JSON.stringify({ ai_history: [{ q, at: Date.now() - age }] });
const reinstall = /حذف کنید|نصب مجدد|سایت رسمی بروکر|آخرین فایل/;

// Synthetic, no credentials. Exercise the reviewed FAQ path with the model unavailable.
const scenarios = [
  ['اکسپرت MT4 معامله باز نمیکنه ارور ۱۳۱', /حجم/, /حداقل/, /گام/],
  ['متاتریدر چهار خطای ١٣٠ در سفارش', /حد ضرر/, /فاصله/],
  ['MT4 خطای 4109 موقع ارسال سفارش', /AutoTrading/, /Allow live trading/],
  ['در MT5 سفارش با خطای ۱۰۰۱۹ رد میشه', /مارجین/, /ریسک/],
  ['اکسپرت معامله باز نمیکنه، خطای 10027', /Algo Trading/, /مجوز/],
  ['SSProX MT5 خطای 10030 موقع سفارش', /اجرا/, /نماد/],
  ['کد 10010 در MT5', /بخشی/, /History/, /تکرار نکنید/],
  ['کد ۱۰۰۱۰ در اکسپرت SSProX متاتریدر ۴', /داخلی/, /متن/, /تکرار نکنید/],
  ['MT5 ارور 10012 میده، سفارش رو دوباره بزنم؟', /Trade/, /History/, /تکرار نکنید/],
  ['در MT4 خطای ۱۲۸ موقع سفارش', /Trade/, /History/, /تکرار نکنید/],
  ['اکسپرت SSProX در MT5 روی حساب نتینگ سفارش پندینگ ثبت نمیشه', /Hedging/, /P-Launch/],
  ['اکسپرت MT5 نتینگ چرا معامله دوم روی همین نماد باز نمیشه؟', /Netting/, /سفارش/],
  ['SSProX چرا Half روی ۰٫۰۳ لات کار نمی‌کنه؟', /۰٫۰۱/, /۰٫۰۲/, /Hedging/],
  ['اکسپرت Trail TP کار نمی‌کنه', /حد ضرر/, /پله/, /هر بار/],
  ['اکسپرت ریسک فری چرا ضرر شد؟', /ورود/, /کمیسیون/, /لغزش/],
  ['اکسپرت چرا خط هدف هست ولی حد سود ثبت نشده؟', /Show TP Line/, /TP:On/, /ستون/],
  ['SSProX چرا Target R روی حد سود پندینگ اثر نداره؟', /InpRiskReward/, /Target R/, /اعشار/],
  ['اکسپرت چرا حجم لات با ریسک من فرق داره؟', /اکوئیتی/, /گام/, /حداقل/, /برآورد/],
  ['اکسپرت کندل تایم کار نمیکنه', /Candle Timer/, /Tools/, /اتصال/],
  ['SSProX پندینگ با پاک کردن خط‌ها لغو میشه؟', /Trade/, /سفارش/],
];
for (const [q, ...checks] of scenarios) {
  test(q, async () => {
    const result = await ask(q);
    assert.ok(result?.answer);
    assert.equal(result.needsHuman, false);
    for (const check of checks) assert.match(result.answer, check);
    assert.doesNotMatch(result.answer, reinstall);
  });
}

test('10010 resolves a platform-only reply and a recent platform, never a stale or unrelated turn', async () => {
  assert.match((await ask('خطای 10010')).answer, /کدوم نسخه/);
  assert.match((await ask('متاتریدر پنج', history('اکسپرت کد 10010 داد'))).answer, /بخشی/);
  assert.match((await ask('ارور ۱۰۰۱۰', history('اکسپرت MT4 سفارش نمیفرسته'))).answer, /داخلی/);
  assert.match((await ask('ارور ۱۰۰۱۰', history('اکسپرت MT4 سفارش نمیفرسته', 1800001))).answer, /کدوم نسخه/);
  assert.equal(await ask('MT5', history('قیمت دوره 10010 تومنه؟')), null);
  assert.equal(await ask('MT4', history('اکسپرت 10010', 1800001)), null);
});

test('platform conflicts, monetary values and unrelated or sensitive topics are not diagnosed as order failures', async () => {
  for (const q of [
    'دوره 10027 تومنه؟', 'مبلغ 10026 در حساب', 'MT5 موجودی 10010 دلار', 'قیمت طلا ۱۳۱ بود',
    'MT4 لات ۰٫۱۳۱', 'اکسپرت شماره تیکت من 10010 هست', 'کد ۱۰۰۱۹ برای ثبت نام', 'MT4 خطای 10027', 'MT5 کد ۱۳۱', 'MT5 کد ۱۰۰۱۴ و ۱۰۰۱۶ چه فرقی دارن؟',
    'واریز من مشکل داره ارور 10027', 'اکسپرت سیگنال بده با چه حجم لاتی بخرم؟',
    'از اکسپرت شکایت دارم Half کار نمیکنه', 'SSProX ژورنال بعد از Half چرا ثبت نشد؟',
    'نسخه ۲ اکسپرت Half چطوری کار می‌کنه؟', 'چطور روی سایت با خطای ۱۳۰ وارد بشم؟',
  ]) {
    assert.ok(!tradingHelp(q, null, expertHelp(q)), q);
    const result = await ask(q);
    assert.ok(!result || result.needsHuman || result.reason === 'policy', q);
  }
  const known = { needsHuman: true, reason: 'personal_case' };
  assert.equal(tradingHelp('اکسپرت Trail TP کار نمیکنه', null, known), known);
});

test('Dow contract check stays first without recommending replacement on a volume rejection', async () => {
  const {answer} = await ask('در MT4 روی داوجونز معامله باز نمیشه خطای ۱۳۱');
  assert.match(answer,/^برای داوجونز.*سررسید/);
  assert.match(answer,/حجم/);
  assert.doesNotMatch(answer,reinstall);
});

test('other reviewed platform codes retain their distinct meanings', async () => {
  for (const [platform, codes] of [
    ['MT4', {132:/بازار بسته/, 133:/مجاز نیست/, 134:/مارجین/}],
    ['MT5', {10008:/ثبت شده/, 10011:/پردازش/, 10014:/حجم/, 10016:/فاصله/, 10018:/بازار بسته/, 10028:/قفل/, 10031:/ارتباط/}],
  ]) {
    for (const [code, meaning] of Object.entries(codes)) {
      const {answer} = await ask(platform+' ارور '+code);
      assert.match(answer, meaning);
      assert.match(answer, /تکرار نکنید/);
      assert.doesNotMatch(answer, reinstall);
    }
  }
});

test('legacy buttons and mixed questions can fall through, genuine startup and permission routes still work', async () => {
  for (const q of ['اکسپرت نسخه ۲ هالف کار نمیکنه','اکسپرت چرا دکمه Half و Trail TP کار نمیکنن؟','اکسپرت روی موبایل Half کار نمیکنه']) {
    assert.equal(await ask(q), null, q);
  }
  assert.match((await ask('اکسپرت روی متاتریدر ۵ کار نمی‌کنه')).answer,/سایت رسمی بروکر/);
  assert.match((await ask('اکسپرت Auto trading disabled by server')).answer,/10026/);
  assert.match((await ask('ارور ۱۰۰۲۷')).answer,/10027/);
  assert.match((await ask('روی داوجونز معامله باز نمیشه')).answer,/سررسید/);
  assert.equal((await ask('ارور ۱۰۰۲۶ روی داوجونز')).approvedId,'076');
});
