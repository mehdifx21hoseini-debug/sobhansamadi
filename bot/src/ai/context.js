import { maskFaqText } from './prompt.js';
import { normalize } from './retrieval.js';

// Same lifetime as approvedMatch and tradingHelp. Time is supplied by the
// caller so replaying a conversation never depends on the system clock.
const TTL = 30 * 60 * 1000;
const MAX_TURNS = 6;
const PROMPT_TURNS = 4;
const MAX_QUESTION = 384;
const MAX_ANSWER = 512;

function excerpt(value, limit) {
  if (typeof value !== 'string') return '';
  return maskFaqText(value.slice(0, 4096))
    .replace(/[\u200d\u2060-\u2065\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, limit).replace(/[\ud800-\udbff]$/, '');
}

const key = s => normalize(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function recent(history, now) {
  if (!Number.isSafeInteger(now) || now <= 0) return [];
  if (typeof history === 'string') {
    if (!history || history.length > 65536) return [];
    try { history = JSON.parse(history); } catch { return []; }
  }
  const turns = Array.isArray(history) ? history : history?.ai_history;
  if (!Array.isArray(turns)) return [];

  const result = [];
  let until = now;
  for (const turn of turns.slice(-MAX_TURNS).reverse()) {
    // Don't infer continuity across a broken, stale or out-of-order turn.
    const at = turn?.at;
    if (!Number.isSafeInteger(at) || at <= 0 || at > until || now - at >= TTL) break;
    const q = excerpt(turn.q, MAX_QUESTION);
    if (!q) break;
    result.unshift({ q, a: excerpt(turn.a, MAX_ANSWER), at });
    until = at;
  }
  return result;
}

export function historyForSupport(history,now) {
  return recent(history,now);
}

/** Store only real, chronological turns for the caller's private user. */
export function appendTurn(history, turn) {
  const turns = recent(history, turn?.at);
  const [next] = recent([turn], turn?.at);
  if (!next) return turns;
  if (turns.length && key(turns.at(-1).q) === key(next.q)) turns.pop();
  return [...turns, next].slice(-MAX_TURNS);
}

// Only these user-supplied subjects can extend a retrieval query. Never use
// prior model wording, arbitrary pasted text or an entire previous question.
const TERMS = {
  technical: [
    ['SSProX', /ss ?pro ?x|اس اس پرو/], ['اکسپرت', /اکسپرت|ایکسپرت/],
    ['MT4', /(?:\bmt|متا ?تریدر) ?(?:4\b|چهار)/], ['MT5', /(?:\bmt|متا ?تریدر) ?(?:5\b|پنج)/],
    ['متاتریدر', /متا ?تریدر/], ['داوجونز', /داو ?جونز|\bus30\b/],
    ['سفارش', /سفارش/], ['معامله', /معامله باز|پوزیشن|باز کردن معامله|معامله کنم/],
    ['لات', /(?:^| )لات(?: |$)/], ['حجم معامله', /حجم معامله/], ['حد سود', /حد سود/],
    ['AutoTrading', /auto ?trading|اتو ?ترید/], ['Algo Trading', /algo ?trading|[اآ]لگو ?ترید/],
    ['ژورنال', /ژورنال/], ['چارت', /چارت/], ['حد ضرر', /حد ضرر/], ['ریسک به ریوارد', /ریسک به ریوارد/], ['سشن', /سشن/],
  ],
  license: [['اسپات پلیر', /اسپات ?پلیر|spot ?player/], ['لایسنس', /لایسنس|لاینسس/]],
  media: [['ویس روانشناسی', /(?:ویس|پادکست)/], ['کتاب', /کتاب/], ['لایو ترید', /لایو ?ترید/]],
  calendar: [['تقویم اقتصادی', /تقویم|خبر اقتصادی|اخبار اقتصادی/]],
  payment: [['واریز', /واریز/], ['برداشت', /برداشت/], ['تتر', /تتر/], ['کیف پول', /کیف ?پول/],
    ['پرداخت', /پرداخت/], ['تراکنش', /تراکنش/], ['صرافی', /صرافی/]],
  course: [['دوره', /دوره|کلاس/], ['روانشناسی', /روان ?شناسی/], ['مقدماتی', /مقدماتی/],
    ['پیشرفته', /پیشرفته/], ['منتور', /منتور/]],
  account: [['احراز هویت', /احراز ?هویت/], ['افتتاح حساب', /افتتاح حساب/],
    ['ثبت نام', /ثبت ?نام/], ['ورود به سایت', /ورود به سایت/]],
};

const platform = /^(?:من |روی |برای |از )?(?:mt|متا ?تریدر) ?(4|5|چهار|پنج)(?: هم)?(?: دارم| هست| هستم| استفاده میکنم| میشه|ه)?$/;
const device = /^(?:(?:من|برای|روی|تو|توی|با) )*(ویندوز|اندروید|گوشی|موبایل|آیفون|لپ ?تاپ|windows|android|ios)(?: \d{1,2})?(?: هم)?(?: میشه| دارم| هستم| نصب میشه| کار میکنه| چطور| چی|ه)?$/;
const errorCode = /(?:خطای?|ارور|error|retcode) *(100\d\d)\b/;

function subject(text) {
  const groups = [];
  for (const [group, patterns] of Object.entries(TERMS)) {
    const terms = patterns.filter(([, pattern]) => pattern.test(text)).map(([term]) => term);
    if (group === 'technical') {
      const code = errorCode.exec(text);
      if (code) terms.push('خطا', code[1]);
      if (terms.length && /نصب/.test(text)) terms.push('نصب');
    }
    if (group === 'account' && terms.length && /بروکر/.test(text)) terms.push('بروکر');
    if (terms.length) groups.push({ group, terms });
  }
  if (groups.length===2 && groups[0].group==='media' && groups[1].terms.join(' ')==='روانشناسی') return groups[0];
  if (!groups.length && /بروکر/.test(text)) return {group:'account',terms:['بروکر']};
  // Registration for a course is one subject, not a second account request.
  if (groups.length === 2 && groups[0].group === 'course' && groups[1].group === 'account'
      && groups[1].terms.join(' ') === 'ثبت نام') {
    return { group: 'course', terms: [...groups[0].terms, 'ثبت نام'] };
  }
  return groups.length === 1 ? groups[0] : null;
}

// Full matches deliberately exclude messages with an added independent request.
const FOLLOW_UP = [
  /^(?:چرا )?(?:باز|اجرا|نصب|حل|درست|رفع|فعال|وصل|لود|انجام) (?:نشد|نمیشه|نمی شه|نمیشود)$/,
  /^(?:چی ?کار کنم|چه کار کنم|چیکار باید بکنم|قدم بعدی چیه|بعدش چی|چی میشه|چی شد|از کجا شروع کنم|بعدش چی کار کنم)$/,
  /^(?:کدوم|کدام)(?: قسمت| بخش| گزینه| منو| یکی|ش)?(?: رو بزنم| رو انتخاب کنم| بهتره| مناسبه|ه)?$/,
  /^(?:کجا|از کجا بگیرم|چجوری|نه نشد|این چیه|بعد از این چی|بعدش چی کار کنم|ندارمش|پیدا نمیکنم|نمیبینم|دانلود نشد|دانلود نمیشه|این گزینه رو ندارم|متوجه نشدم|چطور فعالش کنم|چنده|چقدره|قسطی هم داره)$/,
  /^(?:کجاست|کجاش|این کجاست|اون کجاست|از کجا|چطوری|چطور|چرا|یعنی چی|رایگانه|قیمتش چنده)$/,
  /^(?:(?:این|اون|همین|همون) (?:کار|مرحله|مراحل|کارها) (?:رو |را )?)?(?:انجامش? (?:دادم|شد)|امتحان کردم|تست کردم|زدم|کردم|نصب کردم|آپدیت کردم|روشنه|فعاله)$/,
  /^(?:(?:همون|همان|این) )?(?:خطا|ارور|پیغام|مشکل)(?: رو| را)? (?:داد|میده|می ده|دارم|اومد|هست|ادامه داره|برطرف نشد)$/,
  /^(?:نسخه قبلی|قبلی|اونو|اینو|همونو) (?:رو |را )?(?:حذف|پاک|نصب|انتخاب) کنم$/,
  /^(?:نشد|نمیشه|کار نکرد|کار نمیکنه|بالا نمیاد|پیداش نکردم|فرق نکرد|همونه)$/,
];

function implicit(text) {
  const rest = text.replace(/^(?:(?:خب|خوب|پس|یعنی|ولی|هنوز|همچنان|بازم|باز هم|دوباره|الان|برای من|واسه من) )+/, '');
  const parts = rest.split(/ (?:اما|ولی) /);
  return parts.length <= 2 && parts.every(part => FOLLOW_UP.some(pattern => pattern.test(part)));
}

const dismiss = /بی ?خیال|ولش کن|ربطی نداره|بگذریم|فراموش کن/;
const switchTopic = /(?:سوال|سؤال|موضوع|بحث) (?:دیگه|دیگر|جدید|بعدی)|راستی/;
const callback = /(?:^| )(?:همون|همان|برگردیم به|برگردیم سر|قبلا گفتم|که گفتم)(?: |$)/;
const sensitive = /شکایت|کلاهبردار|بازگشت وجه|پس گرفتن پول|هک شد|سیگنال|پشتیبان انسانی|رمز|پسورد/;

// Short platform details can refine a technical issue without becoming a
// new subject. They must never bridge e.g. a course or a payment to an EA.
function detail(text) {
  const version = platform.exec(text)?.[1];
  if (version) return { platform: /4|چهار/.test(version) ? 'MT4' : 'MT5' };
  const os = device.exec(text)?.[1];
  if (os) return { device: os };
  if (!implicit(text)) return null;
  return /نسخه قبلی|نصب کردم|آپدیت کردم/.test(text) ? { device: '' } : {};
}

function compatible(anchor, details) {
  const versions = new Set(details.map(d => d.platform).filter(Boolean));
  if (versions.size > 1 || (versions.size && anchor.group !== 'technical')) return false;
  if (details.some(d => d.device !== undefined) && !['license', 'technical'].includes(anchor.group)) return false;
  const known = anchor.terms.filter(t => t === 'MT4' || t === 'MT5');
  return !versions.size || known.length !== 1 || versions.has(known[0]);
}

function select(turns) {
  // Reserve space for the original issue, latest progress and clarifications.
  // The model cannot see a platform that survives only in the ranking query.
  const newest = turns.slice(1).reverse();
  const platformTurn = newest.find(t => platform.test(key(t.q)));
  const deviceTurn = newest.find(t => device.test(key(t.q)));
  const selected = new Map([[key(turns[0].q), turns[0]]]);
  for (const turn of [newest[0], platformTurn, deviceTurn, ...newest]) {
    if (turn && !selected.has(key(turn.q))) selected.set(key(turn.q), turn);
    if (selected.size === PROMPT_TURNS) break;
  }
  return turns.filter(t => selected.get(key(t.q)) === t);
}

/** Select history only for an identifiable follow-up. The literal question
 * belongs to the caller and must remain the sole generation input. */
export function buildTurnContext(question, history, now) {
  const raw = typeof question === 'string' ? question : '';
  const plain = { retrievalQuery: raw, history: '', followUp: false };
  if (!raw || raw.length > 160 || /[؟?][^؟?]*[\p{L}\p{N}]/u.test(raw)) return plain;
  const text = key(raw);
  if (!text || dismiss.test(text) || switchTopic.test(text) || sensitive.test(text)) return plain;
  const named = callback.test(text) && subject(text);
  const current = detail(text);
  const turns = recent(history, now);
  if (!named && !current) {
    // A follow-up can repeat the subject. Only the immediately preceding turn
    // can qualify here, and a broad word like "course" alone is insufficient.
    const last=turns.at(-1), prev=key(last?.q || '');
    if (!prev || prev===text || sensitive.test(prev) || dismiss.test(prev) ||
        !/(?:^| )(?:این|اون|هنوز|همچنان|منظورم|برای من|اما|یعنی|ولی|پس|دوباره|هم|بازم|همین|روی)(?: |$)/.test(text)) return plain;
    const a=subject(prev), b=subject(text);
    if (!a || a.group!==b?.group || !b.terms.some(t=>a.terms.includes(t) &&
        !/^(?:دوره|نصب|ثبت نام|خطا|معامله|سفارش|پرداخت)$/.test(t))) return plain;
    for (const variants of [['MT4','MT5'],['واریز','برداشت'],['پیشرفته','مقدماتی']]) {
      if (variants.some(t=>a.terms.includes(t)) && variants.some(t=>b.terms.includes(t)&&!a.terms.includes(t))) return plain;
    }
    const codes=[...new Set([...a.terms,...b.terms].filter(t=>/^100\d\d$/.test(t)))];
    if (codes.length>1) return plain;
    return {...plain,history:JSON.stringify({ai_history:[last]}),followUp:true};
  }
  const details = current ? [current] : [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const previous = key(turns[i].q);
    // A user may have supplied only a symptom before being asked which
    // platform they use. The prior answer can bind that clarification, but
    // its text must never contribute any search terms.
    if (current?.platform && i === turns.length - 1 &&
        /^(?:کار نمیکنه|باز نمیشه|اجرا نمیشه|(?:خطا|ارور) میده|مشکل دارم)$/.test(previous) &&
        /(?:کدوم|کدام|نسخه|کدومه).{0,30}(?:متا ?تریدر|mt ?[45])|mt ?4 یا mt ?5/.test(key(turns[i].a))) {
      return { ...plain, history: JSON.stringify({ ai_history: [turns[i]] }), followUp: true };
    }
    const reply = detail(previous);
    if (reply) {
      if (!named) details.push(reply);
      continue;
    }
    if (dismiss.test(previous)) return plain;
    const anchor = subject(previous);
    if (named && (!anchor || named.group !== anchor.group ||
        !named.terms.every(term => anchor.terms.includes(term)))) continue;
    if (!anchor || sensitive.test(previous) || !compatible(anchor, details)) return plain;
    const selected = named ? [turns[i]] : select(turns.slice(i));
    const terms = new Set(anchor.terms);
    if (details.some(d => d.platform)) {
      terms.delete('MT4');
      terms.delete('MT5');
    }
    for (const d of details) {
      if (d.platform) terms.add(d.platform);
      if (d.device) terms.add(d.device);
    }
    const extra = [...terms].filter(term => !text.includes(key(term)));
    return {
      retrievalQuery: [raw, ...extra].join(' '),
      history: JSON.stringify({ ai_history: selected }),
      followUp: true,
    };
  }
  return plain;
}
