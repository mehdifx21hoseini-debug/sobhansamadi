// Prefer a narrow, reviewed answer. Ambiguous or mixed topics stay on the normal FAQ path.
import { answers } from './approvedAnswers.js';
import { normalize } from './retrieval.js';

const byId = new Map(answers.map(x => [x.id,x]));
const clean = s => normalize(s).replace(/[،,؟?!؛.\s]+/g,' ').trim();
const exact = new Map(answers.filter(x=>!['002','009','028'].includes(x.id)).map(x=>[clean(x.question),x.id]));
const expert = /اکسپرت|ایکسپرت|ss\s*pro\s*x|اس اس پرو/;
const dax = /\bger\s*(?:30|3o|40)\b|\bdax\b|(?:^| )دکس(?: |$)|شاخص.*[آا]لمان/;
const screen = /کادر ریسک|کندل ?تایم|candle timer/;
const attachment = /عکس|تصویر|اسکرین/;
const software = /soft\s*4\s*fx|سافت ?فور ?اف ?ایکس/;
const unaddressed = /جواب (?:نمی|نداد|نگرف)|پاسخ (?:نمی|نداد|نگرف)|بی ?پاسخ/;
const payment = /واریز|برداشت|تراکنش|تتر|صرافی|کیف ?پول|\bbnb\b/;
const course = /اسپات ?پلیر|spot ?player|لایسنس|دوره/;
const issue = /خطا|ارور|مشکل|نمیتون|نمی تون|نمیشه|کار ?نم|جواب ?نم|قبول ?نم|رد می/;
const human = /(?:وصل|ارتباط|صحبت|تماس).*(?:ادمین|انسان|پشتیبان|مدیر|یه نفر|یک نفر)|(?:ادمین|انسان|پشتیبان|مدیر|یه نفر|یک نفر).*(?:وصل|ارتباط|صحبت|تماس)|talk to a human/;
const historyTTL = 30 * 60 * 1000;

function context(history) {
  let obj=history;
  if (typeof obj==='string') {
    try { obj=JSON.parse(obj); } catch { return ''; }
  }
  const last=obj?.ai_history?.at?.(-1);
  // Only the same private conversation's latest user turn may supply a missing subject.
  return last?.at && Date.now()>=last.at && Date.now()-last.at<historyTTL ? clean(last.q) : '';
}

export const isReviewedQuestion = question => exact.has(clean(question));

function classify(q,prev) {
  if (exact.has(q)) return exact.get(q);
  if (/^(?:\+?[0-9][0-9 -]{6,17}|@[a-z0-9_]{5,32})$/.test(q)) return '009';
  if (!q || q.length>500 || /شکایت|ناراضی|هک شد|کلاهبردار|بازگشت وجه|برگشت پول|مبلغ کم شد|خودکشی|تهدید/.test(q)) return;
  if (payment.test(q)) {
    if (/bnb|بی ?ان ?بی/.test(q) && /تراست|trust/.test(q) && /صفر|نیومد|نرسید|نشون نم/.test(q)) return '080';
    if (/کسر شد|نرسید|واریز نشد|ننشست|نیومد|انجام نشد|بلوکه|گیر کرد|ناموفق|پیگیری|مسدود/.test(q)) return;
    if (/برداشت/.test(q) && /تماس|زنگ بزن/.test(q) && /بروکر|معتمد|تتر/.test(q)) return '026';
    if (/برداشت/.test(q) && (/trc ?20/.test(q) && /bep ?20/.test(q) || /تغییر شبکه|مستقیم.*صرافی/.test(q) && /بروکر|معتمد/.test(q))) return '025';
    if (/آدرس عمومی|ادرس عمومی/.test(q) && /بروکر/.test(q) && /واریز|صرافی|تترلند/.test(q) && !/برداشت/.test(q)) return '051';
    return;
  }
  if (/منتور/.test(q) && /دانشجو|دوره پیشرفته|فوروارد ?تست/.test(q) &&
      /گم|دست دادم|پاک کردم|پریده|دوباره.*ارتباط/.test(q)) return '085';
  if (/همکاری/.test(q) && (expert.test(q) || /همکاری/.test(prev))) return '054';
  if (/همکاری/.test(prev) && (human.test(q)||/فوروارد|فقط خودت پیام|فقط ربات/.test(q))) return '056';
  if (/نتیجه|پیگیری/.test(q) && /ارجاع|پیگیری قبلی|پشتیبانی.*(?:قبلی|دیروز)|قبلا.*پشتیبانی/.test(q)) return '029';
  if (/پشتیبانی/.test(q) && /ارجاع|نتیجه|پیگیری/.test(prev) && /گزینه|زدم|زدن/.test(q)) return '029';
  if (unaddressed.test(q) && (/(?:لایسنس|اسپات ?پلیر|samadiforex)/.test(q) ||
      (q.length<55 && /لایسنس|اسپات ?پلیر|دوره.*پاک|samadiforex/.test(prev)))) return '050';
  if (course.test(q) && /کامپیوتر|سیستم|ویندوز|لپ ?تاپ/.test(q) && /پاک شد|حذف شد/.test(q)) return '044';
  if (software.test(q)) {
    if (/بک ?تست|بکتست/.test(q) && /متا ?تریدر|دانشجو|منتور/.test(q)) return '082';
    if (/نصب/.test(q)|| (q.length<22 && /نصب/.test(prev))) return '022';
  }
  if (/ثبت ?نام/.test(q) && /بروکر/.test(q) && issue.test(q)) {
    if (/موبایل|تلفن|شماره|پیامک/.test(q)) return '069';
    if (!/احراز|مدرک|ایمیل/.test(q)) return '081';
  }
  if (/سهام|بورس/.test(q) && /طلا/.test(q) && /پس ?انداز|سرمایه/.test(q) && /شروع|ندارم|یادگیری|مدیریت/.test(q)) return '001';

  if (/\b1002[67]\b|auto ?trading disabled by/.test(q)) {
    if (/10027|disabled by client|\bmt ?4\b/.test(q)) return;
    if (/^10026$|auto ?trading disabled by server|کد|ارور|خطا|error|retcode|اکسپرت|متاتریدر|mt ?5/.test(q)) return '076';
    return;
  }
  if (dax.test(q) || (dax.test(prev) && q.length<75 && /عکس|بازم همینجا/.test(q))) {
    if (attachment.test(q)||/بازم همینجا/.test(q)) return '037';
    if (/ضرر|زیان|محاسبه|ارزش تیک/.test(q)) return '027';
    if (expert.test(q) || /ربات.*ورژن/.test(q)) return '017';
  }
  if (attachment.test(q) && (screen.test(q)|| (q.length<70 && screen.test(prev)))) return '046';
  if (screen.test(q) && /اعداد|عدد|ارقام/.test(q) && /اشکال|شکل|عجیب|ناخوانا|علامت|مربع/.test(q)) return '062';
  if (/بلوتوث/.test(q) && /ارسال|انتقال|بفرست|بفرستم/.test(q) && /لپ ?تاپ|کامپیوتر|ویندوز/.test(q)) return '049';
  if (/روبیکا|کابل|انتقال فایل|اشتراک|فوروارد کردن فایل/.test(q) && /لپ ?تاپ|اشتراک|انتقال|کامپیوتر/.test(q)
      && (expert.test(q)||expert.test(prev)||/روبیکا/.test(q))) return '042';
  if (expert.test(q)) {
    if (/common/.test(q) && /تیک|اجازه|مجوز|فعال/.test(q)) return '079';
    if (/میان ?بر|شورت ?کات|short ?cut/.test(q) && /کوچک|کوچیک|جمع شد|مینیمایز|pending/.test(q)) return '083';
    if (/حد (?:ضرر|زیان) روزانه|دست بی ?قرار/.test(q) && /دستی|بروکر|متاتریدر|قفل/.test(q)) return '035';
    if (/انقضا|منقضی|اکسپایر|ایکسپایر|expired/.test(q)) return '011';
    if (/دانلود/.test(q) && /ناقص|نیمه|ناتمام/.test(q)) return '074';
    if (/آخرین (?:پیام|پیغام)|اخرین (?:پیام|پیغام)/.test(q) && /نصب/.test(q)) return '067';
    if (/تحت وب|متا ?تریدر وب|نسخه وب/.test(q) && /ویندوز ?7|32 ?بیت/.test(q)) return '087';
    if (/دانلود|دریافت فایل|از کجا بگیر/.test(q) && !/دانلود (?:کرد|شد)|مشکل|خطا|ارور|مجوز|استفاده|پنل|کندل|میانبر|ژورنال|چارت|قدیمی|اشتباه|موبایل|گوشی|نصب|انقضا|اجرا|نسخه 2|ورژن 2/.test(q)
        || /^(?:(?:سلام )?(?:ورژن|نسخه) (?:جدید|3|سوم) (?:اکسپرت|ssprox)|(?:اکسپرت|ssprox) (?:ورژن|نسخه) (?:جدید|3|سوم))$/.test(q)) return '007';
  }
  if (q.length<72 && /^(?:این )?(?:نسخه|ورژن)/.test(q) && expert.test(prev) && /منقضی|اکسپایر|ایکسپایر/.test(q)) return '011';
  if (/(?:\br\b.*(?:تب|tab)|ریسک لاین.*tab)/.test(q) && issue.test(q) ||
     /(?:فوروارد|بفرست).*پشتیبانی/.test(q) && /\br\b.*(?:تب|tab)/.test(prev)) return '015';
  if (/پیدا(?:ش)? نمی/.test(q+" "+(q.length<30 && human.test(q)?prev:'')) && q.length<48 && !expert.test(q)) return '013';
  if (/^(?:سلام )?(?:رایگ[ا]?ن|مجانی)(?:ه| هست| هستش| است)?$/.test(q)) {
    if (expert.test(prev)) return '007';
    if (!prev || /^سلام$/.test(prev)) return '004';
  }
  if (human.test(q) && q.length<85) return '063';
  if (/^(?:لطفا )?(?:بفرستش|بفرست ش|فوروارد کن|ارسال کن)(?: برا| به| برای)? ?(?:پشتیبانی|ادمین)$/.test(q) && prev) return '028';
  if (/^(?:کمک|راهنمایی|مشکل دارم|سوال دارم|سؤال دارم)$/.test(q)) return '009';
}

export function approvedReply(question,history) {
  const code=classify(clean(question),context(history));
  const item=byId.get(code);
  if (!item) return null;
  if (item.route!=='human_followup' && /درخواست بازگشت|استرداد|پس گرفتن پول|پولم.*پس|تراکنش ناموفق|واریز نشد|هک شد|شکایت|ناراضی/.test(clean(question))) return null;
  const needsHuman=item.route==='human_followup';
  return {answer:item.answer, approvedId:item.id, needsHuman, reason:needsHuman?'personal_case':item.route==='context_rule'?'reviewed_context':'approved',
    intent:item.category, isOffTopic:false, matchedKbIds:[]};
}
