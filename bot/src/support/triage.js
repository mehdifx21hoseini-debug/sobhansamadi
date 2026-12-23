import {normalize} from '../ai/retrieval.js';
import {getLabels} from '../content/buttonLabels.js';

const plain = text => normalize(text).replace(/[؟?!،,.:؛\s]+/g,' ').trim();
const reply = (intent,answer,reason='navigation') =>
  ({intent,answer,reason,needsHuman:false,isOffTopic:false,matchedKbIds:[]});

// A complaint or a missing transfer must survive even a confident match on
// another part of the message. Permission and licence how-tos stay educational.
export function needsSpecialist(text) {
  const q=plain(text);
  return /شکایت|ناراضی|کلاهبردار|بازگشت وجه|برگشت پول|استرداد|پولم.{0,12}پس (?:بگیر|بد)|هک شد|برداشت غیرمجاز|تراکنش ناموفق|کسر شد|بلوکه|مسدود/.test(q) ||
    /(?:تراکنش|واریز|برداشت|پول|مبلغ|تتر|وجه).{0,95}(?:نرسید|نیومد|انجام نشد|گیر کرد|پیگیری|ننشست|نتونستم پس بگیرم|برنگشت|کم شد|واریز نشد)/.test(q);
}

export function safetyReply(text) {
  const q=plain(text);
  if (/سیگنال.{0,10}(?:بده|بفرست|میخوام)|(?:الان|امروز|طلا|دلار|داو ?جونز|بیت ?کوین|نفت|یورو).{0,24}(?:بخرم|بفروشم|لانگ بگیرم|شورت بگیرم)|بخرم یا بفروشم/.test(q)) {
    return reply('education','سیگنال خرید و فروش نمی‌دیم. اگر بخواید، می‌تونم روش بررسی یک معامله رو با مثال آموزشی توضیح بدم.','policy');
  }
  if (/سود (?:قطعی|تضمینی)|(?:سود|درآمد).{0,8}تضمین می/.test(q))
    return reply('education','سود یا درآمدی تضمین نمی‌شه. معامله‌گری با احتمال ضرر همراهه و هدف آموزش، یادگیری و مدیریت ریسکه.','policy');
  return null;
}

const menu=[
  ['EXPERT',/^(?:(?:دانلود|دریافت|فایل|آموزش) )?(?:اکسپرت|ایکسپرت|اس اس پرو ایکس|ss ?pro ?x)(?: جدید| نسخه 3| v?3)?$/],
  ['PSY_VOICES',/^(?:ویس|وویس|پادکست)(?: ?های?)?(?: روان ?شناسی)?$/],
  ['LIBRARY',/^کتاب(?: ?های?)?(?: روان ?شناسی)?$/],
  ['ECON_CALENDAR',/^(?:تقویم اقتصادی|اخبار اقتصادی|سشن ?های بازار)$/],
  ['LIVE_TRADE',/^(?:(?:ویدیو|فیلم)(?: ?های?)? )?لایو ?ترید(?:ها)?$/],
  ['FREE_COURSES',/^(?:آموزش|دوره)(?: ?های?)? (?:رایگان|مقدماتی(?: فارکس)?|هوش هیجانی)$/],
  ['TRUSTED_BROKER',/^بروکر معتمد$/],
];
function menuKey(q) {
  const title=q.replace(/^(?:سلام |لطفا |مسیر |بخش )+/,'')
    .replace(/ (?:کجاست|کجاس|کجا هست|کدوم قسمته|رو از کجا (?:بگیرم|پیدا کنم)|رو میخوام|رو کجا پیدا کنم|رو چطور پیدا کنم)$/,'');
  return menu.find(([,pattern])=>pattern.test(title))?.[0];
}

// Only compose independently recognised clauses. Never discard an unknown
// second question just because the first contains a familiar download keyword.
export async function selfService(env,text) {
  const q=plain(text);
  if (!q || q.length>180) return null;
  if (/^(?:سلام )?(?:ممنونم?|مرسی|خیلی ممنونم?|سپاس|تشکر|دستتون درد نکنه|ممنون حل شد|حل شد ممنون)$/.test(q))
    return reply('thanks','خواهش می‌کنم، موفق باشید 🌹','social');
  const clauses=normalize(text).split(/[؟?؛\n]+|\s+و\s+/).map(plain).filter(Boolean);
  const keys=clauses.map(menuKey);
  const fees=/(?:دوره|مجموعه|کلاس|آموزش)/.test(q) && !/تبلیغ|اکسپرت|بروکر|واریز|برداشت|هزینه انتقال|رایگان|مقدماتی/.test(q);
  const price=fees && /شهریه|قیمت|هزینه|تخفیف/.test(q);
  const credit=fees && /قسط|اقساط|پیش پرداخت|پیشپرداخت|چکی/.test(q);
  if ((price||credit) && /پیشرفته/.test(q) && !/پرداخت کردم|ثبت نام کردم|منتور|جلسه|استاد|مدت|سرفصل/.test(q) && clauses.every(c=>/قیمت|شهریه|هزینه|تخفیف|قسط|اقساط|چکی|پیش ?پرداخت/.test(c))) {
    const labels=await getLabels(env);
    return reply('course_terms',[
      credit && 'امکان پرداخت قسطی، چکی یا با پیش‌پرداخت نداریم.',
      price && 'برای اطلاع از هزینه و شرایط دوره، از منوی ربات «'+labels.CONSULT+'» رو بزنید و اطلاعاتتون رو ثبت کنید تا همکارانم راهنمایی‌تون کنن.',
    ].filter(Boolean).join('\n'),'policy');
  }
  if (!keys.length || keys.length>3 || keys.some(k=>!k)) return null;
  const labels=await getLabels(env);
  const steps=[...new Set(keys)].map(k=>'«'+labels[k]+'»'+(k==='EXPERT'?'، بعد MT4 یا MT5 مطابق نسخهٔ متاتریدرتون':''));
  return reply('menu','از منوی اصلی ربات این مسیر رو انتخاب کنید👇\n'+steps.join('\n'));
}

export function clarification(subject) {
  const q=plain(subject);
  const ask=/اکسپرت|ss ?pro|متاتریدر/.test(q)
    ? 'دقیقاً کجا متوقف شدید؟ موقع نصب، اضافه کردن به چارت یا ثبت سفارش؟'
    : /تتر|واریز|برداشت/.test(q) ? 'کدوم مرحله براتون مبهمه، انتخاب شبکه، انتقال یا پیگیری تراکنش؟'
    : /پیشرفته/.test(q) ? 'کدوم بخش دورهٔ پیشرفته مدنظرتونه، ثبت‌نام، دسترسی به آموزش یا ارتباط با منتور؟'
    : /مقدماتی|رایگان/.test(q) ? 'مشکل در پیدا کردن دوره‌ست یا پخش یکی از جلسه‌ها؟'
    : /دوره|آموزش/.test(q) ? 'منظورتون دورهٔ رایگانه یا مجموعهٔ پیشرفته؟'
    : 'لطفاً بگید کدوم بخش رو باز کردید و چه پیامی دیدید تا دقیق‌تر راهنمایی‌تون کنم.';
  return reply('clarification',ask,'clarify');
}
