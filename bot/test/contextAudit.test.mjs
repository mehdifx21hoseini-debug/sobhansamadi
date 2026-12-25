import test from 'node:test';
import assert from 'node:assert/strict';
import { appendTurn, buildTurnContext } from '../src/ai/context.js';
import { buildSystemPrompt, splitFaqPrompt } from '../src/ai/prompt.js';
import { buildIndex, rank } from '../src/ai/retrieval.js';

const now = 1_800_000_000_000;
const turn = (q, a = 'پاسخ نمونه', at = now - 1000) => ({ q, a, at });
const context = (q, history) => buildTurnContext(q, history, now);
const selected = result => JSON.parse(result.history).ai_history;
const issue = turn('موقع نصب اکسپرت SSProX خطای ۱۰۰۲۶ دارم', 'نسخه متاتریدر شما چیه؟');
function independent(q, history) {
  assert.deepEqual(context(q, history), { retrievalQuery: q, history: '', followUp: false }, q);
}

test('all seven audit follow-ups carry a relevant user subject, never a pasted exchange', () => {
  for (const [q, past, expected] of [
    ['چرا باز نشد؟', 'روی داوجونز معامله باز نمیشه', 'داوجونز'],
    ['پس الان چی کار کنم؟', 'برای احراز هویت بروکر مشکل دارم', 'احراز هویت'],
    ['کدوم قسمت؟', 'تقویم اقتصادی رو پیدا نمیکنم', 'تقویم اقتصادی'],
    ['این کار رو انجام دادم.', 'اسپات پلیر فعال نمیشه', 'اسپات پلیر'],
    ['دوباره همون خطا رو داد.', issue.q, '10026'],
    ['یعنی نسخه قبلی رو حذف کنم؟', issue.q, 'SSProX'],
    ['پس برای من کدوم مناسبه؟', 'دوره مقدماتی یا پیشرفته رو ثبت نام کنم؟', 'مقدماتی'],
  ]) {
    const row = turn(past, 'متن پاسخ نمونه');
    const result = context(q, JSON.stringify({ ai_history: [row] }));
    assert.equal(result.followUp, true, q);
    assert.ok(result.retrievalQuery.startsWith(q + ' '));
    assert.ok(result.retrievalQuery.includes(expected), q);
    assert.ok(!result.retrievalQuery.includes(past));
    assert.ok(!result.retrievalQuery.includes(row.a));
    assert.deepEqual(selected(result), [row]);
  }
});

test('natural device, platform and error replies preserve the technical thread', () => {
  for (const q of ['برای ویندوز ۱۰ هم میشه؟', 'همچنان همون ارور رو دارم', 'MT5 دارم', 'متاتریدر ۵',
    'پس الان چي كار كنم؟', 'انجامش دادم ولی درست نشد', 'هنوز باز نمی‌شه!']) {
    const result = context(q, { ai_history: [issue] });
    assert.match(result.retrievalQuery, /10026/, q);
    assert.deepEqual(selected(result), [issue]);
  }
  const platform = turn('MT5 دارم', 'لطفاً پیام سرور را بررسی کنید');
  const step = turn('کدوم قسمت؟', 'از بخش ژورنال');
  const result = context('همچنان همون ارور رو دارم', [issue, platform, step]);
  assert.match(result.retrievalQuery, /MT5/);
  assert.match(result.retrievalQuery, /10026/);
  assert.deepEqual(selected(result), [issue, platform, step]);
  assert.match(context('برای ویندوز ۱۰ هم میشه؟', [turn('نصب اسپات پلیر')]).retrievalQuery, /اسپات پلیر/);
});

test('a direct answer to a platform question can bind a vague symptom, without copying bot terms', () => {
  const prior = turn('ارور میده', 'کدوم نسخه متاتریدر، MT4 یا MT5؟');
  const result = context('MT5 دارم', [turn('قیمت دوره'), prior]);
  assert.deepEqual(selected(result), [prior]);
  assert.equal(result.retrievalQuery, 'MT5 دارم');
  assert.equal(context('MT5 دارم', [turn('ارور میده', '')]).followUp,true);
  const both = context('MT5 دارم', [turn('اکسپرت روی MT4 یا MT5 نصب میشه؟')]);
  assert.doesNotMatch(both.retrievalQuery, /MT4/);
  assert.match(both.retrievalQuery, /اکسپرت/);
});

test('a topic switch, mixed question or competing platform cannot revive the previous intent', () => {
  for (const q of ['راستی کدوم قسمت؟', 'یه سوال دیگه، چرا باز نشد؟', 'بی‌خیال، پس الان چی کار کنم؟',
    'همچنان تقویم اقتصادی کار نمیکنه', 'چرا باز نشد؟ ثبت نام دوره چطوره؟',
    'همون اکسپرت و برداشت تتر چی؟', 'این کار رو انجام دادم و پولم نرسید', 'شکایت از همون اکسپرت',
    'برای خرید طلا سیگنال بده', 'سلام', 'باشه', 'عدد ۱۰۰۲۶', issue.q]) independent(q, [issue]);
  for (const q of ['MT5 دارم', 'برای ویندوز ۱۰ هم میشه؟', 'یعنی نسخه قبلی رو حذف کنم؟']) {
    independent(q, [issue, turn('هزینه دوره روانشناسی چقدره؟')]);
  }
  independent('MT5 دارم', [turn('خطای ۱۰۰۲۶ در MT4')]);
  independent('چرا باز نشد؟', [issue, turn('هوا چطور است؟')]);
  independent('کدوم قسمت؟', [issue, turn('بی‌خیال اکسپرت')]);
  independent('چرا باز نشد؟', [turn('قیمت دوره و نصب اکسپرت؟')]);
  independent('کدوم قسمت؟', [turn('مشکل دارم', 'پاسخ قدیمی درباره SSProX')]);
  const after = context('کدوم قسمت؟', [issue, turn('تقویم اقتصادی کجاست')]);
  assert.doesNotMatch(JSON.stringify(after), /SSProX/);
  assert.match(after.retrievalQuery, /تقویم/);
});

test('only an explicit reference searches across intervening topics, matching platform and subject', () => {
  const prior = turn('خطای ۱۰۰۲۶ روی اکسپرت MT5');
  const history = [prior, turn('دانلود اکسپرت MT4'), turn('دوره روانشناسی'), turn('تقویم اقتصادی')];
  const result = context('برگردیم به همون اکسپرت MT5', history);
  assert.deepEqual(selected(result), [prior]);
  assert.match(result.retrievalQuery, /10026/);
  assert.doesNotMatch(JSON.stringify(result), /MT4|تقویم|دوره/);
  independent('همون اسپات پلیر چی شد؟', history);
});

test('replays are pure, bounded, private to the input and keep the original issue with latest progress', () => {
  const original = Object.freeze([Object.freeze(issue)]);
  let history = appendTurn(original, turn('MT5 دارم'));
  for (const q of ['کدوم قسمت؟', 'انجام دادم', 'کار نکرد', 'چرا باز نشد؟']) {
    history = appendTurn(history, turn(q));
  }
  history = appendTurn(history, turn('چرا باز نشد!', 'پاسخ جدید', now));
  assert.equal(history.length, 7);
  assert.equal(history.at(-1).a, 'پاسخ جدید');
  const result = context('پس الان چی کار کنم؟', history);
  assert.deepEqual(selected(result), [issue, ...history.slice(1,5), history.at(-1)]);
  assert.match(result.retrievalQuery, /MT5/);
  assert.deepEqual(context('پس الان چی کار کنم؟', history), result);
  independent('پس الان چی کار کنم؟', []);
  assert.equal(original.length, 1);
  const clipped = appendTurn(history, { ...turn('آ'.repeat(5000), 'ب'.repeat(5000), now), extra: 'omit' });
  assert.equal(clipped.length, 8);
  assert.equal(clipped[0].q, issue.q);
  assert.equal(clipped.at(-1).q.length, 384);
  assert.equal(clipped.at(-1).a.length, 512);
  assert.ok(!('extra' in clipped.at(-1)));
  independent('همون اکسپرت چی شد؟', [...clipped, ...Array(3).fill(turn('نشد', '', now))]);
});

test('expired, missing, malformed, oversized and future state cannot supply context', () => {
  for (const broken of [undefined, '', '{', ' '.repeat(65537) + JSON.stringify([issue]), null,
    { ai_history: 'bad' }, [issue, null], [issue, { q: issue.q }], [turn(issue.q, '', now + 1)],
    [turn(issue.q, '', now - 1800000)], [turn(issue.q, '', now), turn('انجام دادم')]]) {
    independent('چرا باز نشد؟', broken);
  }
  independent('کدوم قسمت؟', [issue, ...Array(10).fill(turn('نشد'))]);
  assert.equal(buildTurnContext('چرا باز نشد؟', [issue]).followUp, false);
});

test('prior contact, password and token fields stay out of excerpts and retrieval', () => {
  const row = turn('اکسپرت fake@example.invalid @fake_user https://example.invalid ۱۲۳۴۵۶۷۸۹ رمز: demo-only',
    'اکسپرت ABCDEFGHIJKLMNOPQRSTUVWXYZ password: fictional');
  const stored = appendTurn([], row);
  for (const value of [stored, context('کدوم قسمت؟', [row])]) {
    assert.doesNotMatch(JSON.stringify(value), /fake|example|۱۲۳|demo-only|ABCDEF|fictional/);
  }
});

test('offline lexical retrieval recovers a missing subject without importing assistant claims', () => {
  const rows = [
    { id: 1, question: 'کدوم قسمت دوره', answer: 'آموزش مقدماتی' },
    { id: 2, question: 'SSProX اکسپرت خطا 10026 نصب', answer: 'پیام سرور' },
  ];
  const kb = { rows, index: buildIndex(rows), vectors: new Map() };
  const q = 'کدوم قسمت؟';
  const result = context(q, [turn(issue.q, 'برداشت تتر')]);
  assert.doesNotMatch(result.retrievalQuery, /برداشت|تتر/);
  assert.equal(rank(kb, null, q)[0].id, 1);
  assert.equal(rank(kb, null, result.retrievalQuery)[0].id, 2);
});

test('the prompt receives four distinct relevant turns separately from instructions', () => {
  const turns = [
    turn('تقویم اقتصادی'), issue, turn('MT5 دارم'), turn('کدوم قسمت؟', 'پاسخ اول'),
    turn('انجام دادم'), turn('کدوم قسمت؟', 'پاسخ دوم'),
  ];
  const question = 'همچنان همون ارور رو دارم';
  const result = context(question, turns);
  const { systemPrompt, recentHistory } = buildSystemPrompt({ upd: { question, history: result.history }, rows: [] });
  assert.deepEqual(recentHistory, [issue, turns[2], turns[4], turns[5]].map(({q,at})=>({q,at})));
  const { instructions, history } = splitFaqPrompt(systemPrompt);
  assert.match(history, /MT5 دارم/);
  assert.doesNotMatch(history, /تقویم|پاسخ اول|همچنان/);
  assert.ok(!instructions.includes(issue.q));
});

test('Related follow-ups can mention the subject again without crossing to another platform or error',()=>{
  const past=turn('اکسپرت MT4 روی چارت نصب نیست');
  assert.equal(context('ولی روی MT4 اکسپرت هنوز باز نمیشه؟',[past]).followUp,true);
  independent('ولی روی MT5 اکسپرت هنوز باز نمیشه؟',[past]);
  independent('ولی روی اکسپرت خطای ۱۰۰۲۷ دارم',[issue]);
  independent('برای من اکسپرت نصب نشد',[past,turn('کتاب روانشناسی')]);
  assert.match(context('کجا؟',[turn('پادکست روانشناسی دارید؟')]).retrievalQuery,/ویس/);
});
