import { ea, featureHelp, orderError, panelControl, sensitive as safety, errorCode } from "./ssproxFacts.js";
import {normalize} from "./retrieval.js";

const dow = /داو\s*جو?ن[زس]?|dow\s*jones|\b(?:us[ ._-]*30|dj(?:ia|i|30)|wall\s*street\s*30|ws30)(?!\d)/i;
const mt = /اکسپرت|ایکسپرت|اس اس پرو|ss\s*pro\s*x|متا\s*تریدر|\bmt\s*[45]|متاتریدر/;
const symbol = /نماد|سمبل|شاخص|جفت ?ارز|طلا|نزدک|ناسداک|نقره|نفت|\b(?:ger30|ger40|dax|xauusd|nas100|eurusd|gold)\b/;
const failure = /نمی|نمیشه|نمیده|نشد|خراب|نمیکن|مشکل|ایراد|ارور|خطا|نیست|رد کرد|رد می|غیرفعال|غیر فعال|خاموش|کار نکرد|ندارم|اشتباه|نادرست|نمیاد|نشون ند|not working|failed|disabled|close[ -]?only|فقط بست/;
const risk = /ریسک\s*(?:به|تو|و)?\s*ریوارد|risk[ -]*(?:to|2|:)?[ -]*reward|\br:r\b/;
const session = /سشن|سیشن|\bsessions?\b/;
const order = /معامل|پوزیشن|اُ?ردر|سفارش|ترید|خرید|فروش|launch|لانچ|order/;
const auto = /(?:الگو|آلگو|اتو|آتو|algo|auto)\s*(?:ترید|trad)/;
const activity = /مشکل|ایراد|کار ?نم|کار نکرد|قطع|ارور|خطا|اشتباه|نشون نم|نمیاد|نمایش.{0,9}نم|رسم نم|نمیبینم|به هم ریخت|بهم ریخت|خراب/;
const panel = /چارت|پنل|نمودار|ابزار|\btools\b/;
const str = s => normalize(s).replace(/\s+/g,' ').trim();
const previousTurn = history => {
  try {
    const turn=(typeof history==='string'?JSON.parse(history):history)?.ai_history?.at(-1);
    const age=Date.now()-turn?.at;
    return age>=0 && age<1800000 && turn.q?.length<=650 ? str(turn.q) : '';
  } catch {return '';}
};

export const contract = 'برای داوجونز اول نام کامل نماد و سررسید رو در Market Watch و Specification با آخرین اطلاعیهٔ بروکر تطبیق بدید. قرارداد قبلی ممکنه فقط اجازهٔ بستن معامله بده.';
export const permission = 'برای معامله با اکسپرت، دکمهٔ AutoTrading در MT4 یا Algo Trading در MT5 و مجوز معامله در تب Common اکسپرت رو بررسی کنید.';
export const reinstall = 'اگر مجوزها فعاله و مشکل باقیه، اول تنظیمات رو ذخیره کنید. وقتی مدیریت معامله‌ای به پنل وابسته نیست، SSProX فعلی رو از چارت بردارید و فقط فایل خودش رو از پوشهٔ Experts حذف کنید.\nاز بخش «اکسپرت SSProX» ربات، آخرین فایل MT4 یا MT5 رو متناسب با متاتریدرتون دوباره بگیرید، نصب و روی دمو تست کنید.';
const chartInstall = reinstall.replace('اگر مجوزها فعاله و مشکل باقیه','اگر مشکل ادامه داشت');
export const riskHelp = 'در Tools گزینهٔ Risk to Reward رو روشن کنید. در تنظیماتش Style رو بررسی کنید. برای حالت Fibonacci تعداد TP Levels و رنگ خطوط، و برای حالت TradingView مقدار Target R و رنگ باکس رو ببینید.';
export const sessionHelp = 'در Tools گزینهٔ Sessions رو روشن کنید و داخل تنظیماتش سشن موردنظر و Lines رو انتخاب کنید. روی M15 و با اتصال فعال بررسی کنید. زمان‌ها به وقت چارت بروکره و با تغییر ساعت بازارها ممکنه جابه‌جا بشه.';
export const noRepeat = 'قبل از تکرار سفارش، Trade و History رو ببینید. اگر مشکل موند، نام نماد و پیام Experts یا Journal رو بدون اطلاعات حساب بنویسید.';
const autoOn = /(?:الگو|آلگو|اتو|آتو|algo|auto)\s*(?:ترید|trad).{0,14}(?:فعال|روشن|on\b)/;
function classify(question, history) {
  const q=str(question);
  if (!q || safety.test(q) || q.length>650) return null;
  const prev=previousTurn(history);
  const related=q.length<90 && /همون|هنوز|بازم|ادامه داره|روشنه|فعاله|درسته|فقط روی|فقط تو|همین|حل نشد/.test(q);
  const subject=related && !mt.test(q) && !symbol.test(q) && !dow.test(q) && !/دوره|سایت|ویدیو|ویس|تقویم|مینی ?اپ/.test(q) ? prev+' '+q : q;
  const hasDow=dow.test(subject);
  const chart=mt.test(subject)||panel.test(subject);
  const marketApp=/مینی ?اپ|تقویم|داخل ربات|توی ربات|زمان خبر/.test(q) && !chart;
  const expert=chart||auto.test(subject);
  const problem=failure.test(subject);
  const tools=problem && !marketApp && (chart||activity.test(subject));
  const rr=tools && risk.test(subject);
  const sessions=tools && session.test(subject);
  if (!sessions && !rr && /ژورنال|ثبت سوابق|تاریخچه|بستن دستی|بستن معاملاتم|بسته نم|ببندم|چرا بسته|میان ?بر|شورت ?کات|دانلود|پاک شد/.test(subject)) return null;
  const opening=/(?:باز|ارسال|ثبت|اجرا|گرفتن|بگیرم|بزنم|لانچ|launch|order|رد کرد|رد می|غیرفعال|غیر فعال|معامله (?:کنم|نم|روی)|انجام معامله|نمیزن|نمی زن|اجازه)/.test(subject);
  const blocked=problem && (
      ((hasDow||symbol.test(subject)) && /باز نم|نمی ?تونم.{0,15}باز|کار ?نم|معامله نم|معامله کنم/.test(subject))
      || (hasDow && /ارور|خطا|مشکل/.test(subject)) ||(order.test(subject) && opening)||auto.test(subject)||/فقط بست|close[ -]?only/.test(subject)
      || ((chart || /ربات/.test(subject)) && symbol.test(subject) && /کار ?نم|کار نکرد/.test(subject))
      || (mt.test(subject) && /معامل|پوزیشن|سفارش/.test(subject) && /انجام نم|نمیگیر|نمی گیر|نمی زن|نمیزن/.test(subject)) || (hasDow && /باز نم|کار نم/.test(subject)));
  const contractQuestion=hasDow && /سررسید|قرارداد|منقضی/.test(q);
  if (!rr && !sessions && !blocked && !contractQuestion) return null;
  // Don't paper over known broker or order errors with a reinstall.
  const explicit=!!errorCode(subject) || /\b100\d{2}\b|disabled by (?:server|client)|مارجین|اعتبار کافی|market closed|بازار بسته|invalid stops|invalid volume|موجودی کافی|سرور.*اجازه|رمز اینوستور|investor|حجم نامعتبر/.test(subject);
  if (marketApp || (!hasDow && explicit)) return null;
  if (!rr && !sessions && !hasDow && !expert && !symbol.test(subject) &&
      !/(معامل|پوزیشن|سفارش).{0,20}(?:باز|ارسال|ثبت) نم|نم.{0,20}(?:معامل|پوزیشن|سفارش).{0,10}باز/.test(subject)) return null;
  const manual=/معامله دستی|دستی معامله|بدون اکسپرت|گوشی|موبایل|تحت وب/.test(subject);
  const installed=/بعد (?:از )?نصب مجدد|دوباره نصب کردم|نصب مجدد کردم|حذف کردم.{0,30}نصب|نسخه جدید.{0,12}نصب کردم/.test(q);
  return {hasDow,rr,sessions,blocked,explicit,manual,installed,enabled:autoOn.test(q)&&!/غیر ?فعال|فعال نیست|خاموش/.test(q)};
}

// A terminal that cannot load the EA is different from an order being rejected.
function startupHelp(q,history){
  const previous=previousTurn(history);
  const followup=q.length<65 && /^(?:هنوز |بازم |باز هم |ولی |اصلا )*(?:اجرا|بالا|باز |لود|نصب|کار |فعال|نمایش)/.test(q);
  const subject=!ea.test(q) && followup ? previous+' '+q : q;
  if(!ea.test(subject) || safety.test(subject) || panelControl(subject) || /گوشی|موبایل|اندروید|آیفون|ایفون|(?:^| )وب(?: |$)|تحت ?وب|مرورگر|android|iphone|ios|webtrader|سفارش|معامل|پوزیشن|اُ?ردر|ریسک|ژورنال|سشن|سیشن|لایسنس|لاینسس|\b100\d\d\b|disabled by server|مارجین|بازار بسته|استراتژی تستر/.test(subject)
      || auto.test(subject) || symbol.test(subject) || dow.test(subject))return;
  if(!/(?:اجرا|بارگذاری|لود|فعال|باز|نصب|راه اندازی|کار|نمایش|اضافه|وصل|شناسایی|اعمال) ?(?:اصلا )?(?:نمی|نشد|نیست)|بالا ?نم|نمی ?تونم.{0,30}(?:اجرا|نصب|فعال)|نمی ?(?:اد|یاد) (?:روی|رو) ?چارت|(?:روی|رو) ?چارت.{0,10}(?:نمیاد|نمی اید|نمی یاد)|cannot load|failed to load|old build|نسخه.*متا ?تریدر.*قدیمی/.test(q))return;
  const updated=/(?:آپدیت|اپدیت|به ?روز) ?(?:کردم|هست|شده|کرده)|آخرین نسخه.{0,15}متا ?تریدر.{0,15}(?:دارم|گرفتم|نصب کردم)/.test(q);
  const steps=[
    !updated && 'ممکنه نسخهٔ متاتریدرتون قدیمی باشه. اول از داخل برنامه به‌روزش کنید یا آخرین نسخهٔ همون MT4 یا MT5 رو از سایت رسمی بروکرتون بگیرید.',
    'وقتی معامله‌ای به اکسپرت وابسته نیست، متاتریدر رو ببندید و دوباره باز کنید. برای MT4 از فایل ex4 و برای MT5 از ex5 استفاده کنید.',
    'اگه باز هم اجرا نشد، تنظیمات رو ذخیره کنید و فقط نسخهٔ قبلی SSProX رو از چارت و پوشهٔ Experts بردارید. فایل جدید رو از بخش «اکسپرت SSProX» ربات بگیرید و روی دمو امتحان کنید.',
    'اگر حل نشد، نسخهٔ متاتریدر و متن خطای تب Experts یا Journal رو بدون اطلاعات حساب بفرستید.',
  ];
  return {answer:steps.filter(Boolean).join('\n\n'),intent:'اکسپرت SSProX',reason:'troubleshooting',needsHuman:false,isOffTopic:false,matchedKbIds:[]};
}

export function tradingHelp(question,history,known) {
  const q=str(question);
  if (!known && /(?:عکس|تصویر|اسکرین)/.test(q) && /بفرستم|ارسال کنم|بفرستیم|میتونی.*بررسی/.test(q)
      && !safety.test(q) && (mt.test(q)||mt.test(previousTurn(history))||dow.test(q)||symbol.test(q))) {
    return {answer:'می‌تونید یک عکس تکی و برش‌خورده از خطای متاتریدر بفرستید. اول اطلاعات حساب، موجودی و رمزها رو بپوشونید. بعد روی «بررسی همین عکس» بزنید. تحلیل با Gemini و برای هر کاربر فقط یک‌باره. اگر قبلاً عکس رو بررسی کردید، متن خطا رو بنویسید.',intent:'اکسپرت SSProX',reason:'troubleshooting',needsHuman:false,isOffTopic:false,matchedKbIds:[]};
  }
  if (known?.needsHuman || known?.isOffTopic || q.length>650 || safety.test(q)) return known;
  // Resolve a specific rejection or a V3 control before generic startup/reinstall advice.
  if (!known || (!known.approvedId && errorCode(q)==='10010')) {
    const error=orderError(q,previousTurn(history));
    const answer=error || featureHelp(q);
    if (answer) return {answer:error && dow.test(q) ? contract+'\n\n'+answer : answer,
      intent:'اکسپرت SSProX',reason:'troubleshooting',needsHuman:false,isOffTopic:false,matchedKbIds:[]};
  }
  if (!known && (errorCode(q) || (ea.test(q) && panelControl(q) && !risk.test(q) && !session.test(q)))) return;
  const startup=!known && startupHelp(q,history);
  if(startup)return startup;
  const f=classify(question,history);
  if (known?.approvedId && !['017','027','076'].includes(known.approvedId)) return known;
  if (!f || (known?.intent==="ssprox" && !f.hasDow)) return known;
  const lines=[];
  if (f.hasDow) lines.push(contract);
  if (known?.answer) lines.push(known.answer);
  if (f.rr) lines.push(riskHelp);
  if (f.sessions) lines.push(sessionHelp);
  if (f.blocked && f.manual && !known?.answer) lines.push('زمان فعالیت نماد، وضعیت اتصال و مجوز معاملهٔ حساب رو در بروکر بررسی کنید.');
  if (f.blocked && !f.explicit && !f.manual && !f.rr && !f.sessions && !f.enabled && !known?.answer?.includes("10027")) lines.push(permission);
  if (!f.explicit && !f.manual && !f.installed && (f.blocked||f.rr||f.sessions)) {
    lines.push(f.rr||f.sessions?chartInstall:reinstall);
  }

  if (f.blocked && !known?.answer && !f.rr && !f.sessions) lines.push(noRepeat);
  if (f.installed && (f.rr||f.sessions)) lines.push('لطفاً نسخهٔ متاتریدر و تنظیماتی که انتخاب کردید رو بنویسید تا دقیق‌تر بررسی کنیم.');
  return {...known,answer:[...new Set(lines)].join('\n\n'),intent:'اکسپرت SSProX',reason:known?.reason||'troubleshooting',
    needsHuman:false,isOffTopic:false,matchedKbIds:known?.matchedKbIds||[]};
}
