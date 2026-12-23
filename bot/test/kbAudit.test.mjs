import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { syncAndRebuild } from '../src/ai/source.js';
import assert from 'node:assert/strict';
import { currentKnowledgeRows, invalidateKbCache, loadKb } from '../src/ai/kb.js';
import { buildIndex, rank } from '../src/ai/retrieval.js';
import { SEED } from '../src/ai/seed.js';
import { SSPROX } from '../src/ai/ssproxKb.js';
import { answers, generalAnswers } from '../src/ai/approvedAnswers.js';

const approved = generalAnswers.map(row => ({ ...row, category: 'تأیید آکادمی · ' + row.category }));
const mirror = [
  ...SEED.filter(row => !['اکسپرت', 'SSProX'].includes(row.category)), ...SSPROX, ...approved,
].map((row, i) => ({ ...row, id: i + 1 }));
const corpus = currentKnowledgeRows(mirror);
const lexical = rows => ({ rows, index: buildIndex(rows), vectors: new Map() });
const kb = lexical(corpus);

// Synthetic paraphrases. Each label identifies one target in the shipped sources.
const cases = [
  ['پیش نیاز دوره روان شناسی چیه؟', 'آیا برای دوره روانشناسی پیش'],
  ['كتاب هاي روان شناسي رو از كجا بگيرم؟', 'کتاب‌های روانشناسی'],
  ['ویس های روانشناسی کجاست؟', 'ویس‌های روانشناسی'],
  ['پیش نیاز کلاس پیشرفته چیه؟', 'پیش‌نیاز دوره پیشرفته'],
  ['دوره مقدماتی چند جلسه س؟', 'دوره مقدماتی شامل'],
  ['شرایط ثبت نام دوره پیشرفته', 'چطور می‌توانم برای دورهٔ پیشرفته'],
  ['پرداخت اقساطی هم دارین؟', 'آیا امکان پرداخت قسطی'],
  ['اگه بخوام ثبت نام رو لغو کنم چی؟', 'آیا امکان لغو'],
  ['بعد دوره مدرک میدین؟', 'آیا بعد از پایان دوره گواهینامه'],
  ['لایسنس روی چند دستگاه فعال میشه؟', 'آیا می‌توان لایسنس'],
  ['اسپات پلیر مشکل داره', 'مشکل لایسنس یا Spot Player'],
  ['اسپات‌پلیر روی چه پلتفرمی اجرا میشه؟', 'دوره‌ها روی چه پلتفرمی'],
  ['شماره تماس پشتیبانی بروکر', 'چطور با پشتیبانی بروکر'],
  ['منتورم جواب نمیده', 'منتور جواب نمیده'],
  ['ساعت پاسخگویی منتورینگ', 'منتورینگ برای چه کسانی'],
  ['تقويم اقتصادي چه اطلاعاتي ميده؟', 'تقویم اقتصادی ربات'],
  ['کانال اطلاع رسانی رسمی کجاست؟', 'کانال رسمی اطلاع‌رسانی'],
  ['کارمزد انتقال ارز دیجیتال چقدره؟', 'انتقال ارز دیجیتال'],
  ['فرق اکوئیتی و بالانس', 'اکوئیتی (Equity)'],
  ['فری مارجین یعنی چی؟', 'فری مارجین (Free Margin)'],
  ['مارکت واچ نماد رو پیدا نکردم', 'اگه نماد یا شاخصی'],
  ['خطای ۱۰۰۲۶ از سروره؟', 'با اینکه Algo Trading'],
  ['نصب اکسپرت روی متاتریدر ۵', 'فایل ex5 روی'],
  ['نصب اكسپرت روي متاتريدر ٤', 'فایل ex4 روی'],
  ['ریسک فری اکسپرت چیه؟', 'Risk Free چیست'],
  ['تریل تی پی چطور کار میکنه؟', 'Trail TP حد'],
  ['دکمه هاف چیکار میکنه؟', 'Half کار'],
  ['کلوز آل با Esc چه فرقی داره؟', 'Close All و Esc'],
  ['میانبرهای اکسپرت کار نمیکنن', 'کلید R یا Tab'],
  ['پوشه عکس های ژورنال کجاست؟', 'پوشه ژورنال'],
  ['کندل تایم رو چطور جابجا کنم؟', 'کندل تایم کجاست'],
  ['حد ضرر روزانه کل حساب رو قفل میکنه؟', 'حد ضرر روزانه معامله'],
];

function measure(t, knowledge) {
  const ranks = cases.map(([query, prefix]) => {
    const targets = mirror.filter(r => r.question.startsWith(prefix));
    assert.equal(targets.length, 1, prefix);
    return rank(knowledge, null, query).findIndex(r => r.question === targets[0].question &&
      r.answer === targets[0].answer && r.category === targets[0].category) + 1;
  });
  const hits = k => ranks.filter(r => r && r <= k).length;
  t.diagnostic(JSON.stringify({ rows: knowledge.rows.length, count: cases.length, ranks, top1: hits(1), top3: hits(3), top15: hits(15) }));
  return hits;
}

test('Persian retrieval against the bundled mirror without embeddings', t => {
  const hits = measure(t, kb);
  assert.ok(hits(1) >= 29);
  assert.equal(hits(3), cases.length);
});

test('all non-retired seed, manual and approved mirror questions find their own ID', t => {
  const first = mirror.filter(row => rank(kb, null, row.question)[0]?.id === row.id);
  t.diagnostic(`First place on original wording: ${first.length}/${mirror.length}`);
  assert.equal(first.length, mirror.length);
});

const unsupported = ['!!!', 'آب و هوای فردا چطوره؟', 'پایتخت پرتغال', 'طرز پخت فسنجان', '🛸', 'چه خبر؟'];
test('no signal supplies no evidence, while weak vector fallback still works', t => {
  const lengths = unsupported.map(q => rank(kb, null, q).length);
  t.diagnostic(`Unrelated probes, rows returned: ${lengths.join(', ')}`);
  assert.ok(lengths.every(n => n === 0));
  const sample = lexical(corpus.slice(0, 3));
  sample.vectors.set(sample.rows[1].id, [0.01, 1]);
  assert.deepEqual(rank(sample, [1, 0], '???'), [sample.rows[1]]);
  assert.deepEqual(rank(sample, [0, -1], '???'), []);
  assert.deepEqual(rank(sample, [1], '???'), []);
});

test('reject stale, mislabelled or incomplete evidence, retain real IDs and distinct sources', () => {
  const reviewed = { ...approved[0], id: 1 };
  const duplicate = { ...reviewed, id: 2, embedding: '[1,2]' };
  const personal = answers.find(r => r.route === 'human_followup');
  const faq = { id: 3, question: 'سوال', category: 'عمومی', answer: 'پاسخ' };
  const rows = currentKnowledgeRows([
    reviewed, duplicate, faq, { ...faq, id: 4 }, { ...faq, id: 5, answer: 'متن متفاوت' },
    { ...reviewed, id: 6, answer: 'قدیمی' },
    { ...personal, id: 7, category: 'تأیید آکادمی · ' + personal.category },
    { ...faq, id: 8, question: 'SS Pro X نسخه ۲' },
    { ...faq, id: 9, answer: '[نیازمند تکمیل توسط مدیر]' },
    { ...faq, id: 10, answer: ' ' },
    { ...SSPROX[0], id: 11, answer: 'قدیمی', embedding: '[3,4]' },
  ]);
  assert.deepEqual(rows.filter(r => r.id > 0).map(r => r.id), [2, 3, 5]);
  assert.equal(rows.find(r => r.id === -30000).embedding, undefined);
  assert.equal(currentKnowledgeRows([]).length, SSPROX.length);
});

const binding = all => ({ prepare: () => ({ all }) });
const record = (id, embedding) => ({ id, question: 'نمونه', answer: 'پاسخ', embedding });

test('cache is shared only within the same binding and rejects malformed vectors', async () => {
  invalidateKbCache();
  let reads = 0;
  const DB = binding(async () => {
    reads++;
    return { results: [record(10, '[1,2]')] };
  });
  const first = await loadKb({ DB });
  const other = await loadKb({ DB: binding(async () => ({ results: [record(20, '[1,null]')] })) });
  assert.equal(other.rows[0].id, 20);
  assert.equal(other.vectors.size, 0);
  assert.equal(await loadKb({ DB }), first);
  assert.equal(reads, 1);
  assert.deepEqual(first.vectors.get(10), [1, 2]);
  assert.ok(!('embedding' in first.rows[0]));
});

test('a late read cannot overwrite the post-sync cache', async () => {
  invalidateKbCache();
  let release;
  const old = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const DB = binding(() => ++calls === 1 ? old : { results: [record(2)] });
  const pending = loadKb({ DB });
  invalidateKbCache();
  const fresh = await loadKb({ DB });
  release({ results: [record(1)] });
  await pending;
  assert.equal((await loadKb({ DB })).rows[0].id, 2);
  assert.equal(fresh.rows[0].id, 2);
  assert.equal(calls, 2);
});

test('Persian retrieval after offline source sync including default bot sections', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const DB = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        run() { return { meta: db.prepare(sql).run(...args) }; },
        first() { return db.prepare(sql).get(...args); },
        all() { return { results: db.prepare(sql).all(...args) }; },
      };
    },
    async batch(statements) { for (const statement of statements) await statement.run(); },
  };
  invalidateKbCache();
  const sync = await syncAndRebuild({ DB });
  assert.equal(sync.embedded, 0);
  const loaded = await loadKb({ DB });
  assert.ok(loaded.rows.some(r => r.category === 'بخش‌های ربات'));
  const hits = measure(t, loaded);
  assert.ok(hits(1) >= 27);
  assert.ok(hits(3) >= 31);
  assert.equal(hits(15), cases.length);
});

test('Pasted English tabs without spaces and transliterated expiry preserve approved evidence',()=>{
  const rows=currentKnowledgeRows(generalAnswers.map((x,i)=>({...x,id:i+1,category:'تأیید آکادمی · '+x.category})));
  for(const [text,code] of [['تبcommonاکسپرت مجوزش چیه؟','079'],['ورژن دانلودی ایکسپایر شده','011']]){
    const target=generalAnswers.find(r=>r.id===code);
    assert.ok(rank(lexical(rows),null,text).slice(0,3).some(r=>r.answer===target.answer));
  }
});
