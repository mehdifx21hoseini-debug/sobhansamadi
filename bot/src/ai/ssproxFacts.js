// Inputs are normalized by retrieval.js. Keep V3 support separate from the archived V2 implementation.
export const ea = /اکسپرت|ایکسپرت|اس\s*اس\s*پرو|ss\s*pro\s*x|expert advisor/;
const mt4 = /\b(?:mt|metatrader)\s*4\b|متا\s*(?:تریدر\s*)?(?:4\b|چهار)/;
const mt5 = /\b(?:mt|metatrader)\s*5\b|متا\s*(?:تریدر\s*)?(?:5\b|پنج)/;
export const sensitive = /شکایت|ناراضی|کلاهبردار|واریز|برداشت|تراکنش|لایسنس|اسپات ?پلیر|سیگنال|هک شد|بازگشت وجه|همکاری|بخرم|بفروشم|نقطه ورود|پیشنهاد خرید|رمز حساب|پسورد|خسارت|جبران ضرر|ارجاع|وصل.*پشتیبان|برگشت پول|استرداد|کسر شد|مسدود|بلوکه|خودکشی|تهدید|تضمین سود|پیشنهاد (?:فروش|معامله)|چند لات (?:بزنم|بگیرم)/;
const unrelated = /دوره|تومن|تومان|ریال|قیمت محصول|پیامک|فاکتور|تخفیف|شماره حساب|کد تایید|ثبت ?نام|سایت|تقویم|منتور/;
const platformOnly = /^(?:(?:من|نسخه|روی) )?(?:(?:mt|metatrader) ?[45]|متا ?(?:تریدر ?)?(?:[45]|چهار|پنج))(?: دارم| هست| هستم|ه)?[.؟! ]*$/;
const errorPrefix = /(?:خطا|ارور|کد|پیغام|پیام|error|code|retcode)(?:ی)?[\s:#«=]*$/;
const expertError = /auto\s*trading disabled by (?:server|client)/;

export function platform(q) {
  const four = mt4.test(q), five = mt5.test(q);
  if (four && five) return 'both';
  return four ? 'MT4' : five ? 'MT5' : '';
}

// A number in an amount, price, lot size or ticket is not a return code.
export function errorCode(q) {
  if (unrelated.test(q) || /(?:مبلغ|موجودی|تیکت|قیمت)\s*\d|\d\s*دلار/.test(q)) return '';
  const matches = [...q.matchAll(/(?<![\w.٫])(?:100\d\d|4109|128|13[0-4])(?!\w|[.٫]\d)/g)];
  if (matches.length !== 1) return '';
  const [{0: code, index}] = matches;
  const before = q.slice(0, index).trim();
  if (errorPrefix.test(before) || platformOnly.test(before)) return code;
  if (code.length === 5 && (q === code || ea.test(before) && /(?:اکسپرت|ایکسپرت|ss ?pro ?x|اس اس پرو ایکس)$/.test(before))) return code;
  return '';
}

export function permissionError(q) {
  if (mt4.test(q) || unrelated.test(q)) return false;
  return expertError.test(q) || /^1002[67]$/.test(errorCode(q)) ||
    (/\b10026\b/.test(q) && /\b10027\b/.test(q) && /خطا|ارور|کد|retcode/.test(q));
}

// Platform codes from SSPX-V3 manual KB and SX3-SEND-006/007/010/011.
// An acknowledgement does not establish a fill, its size or protection.
const volume = 'حجم معتبر نیست. حداقل، حداکثر و گام حجم رو در «Specification» همون نماد با حجم سفارش مقایسه کنید.';
const stops = 'قیمت حد ضرر یا حد سود می‌تونه نامعتبر باشه. جهت و حداقل فاصلهٔ مجاز رو در مشخصات نماد بررسی کنید. برای سفارش پندینگ، قیمت ورود رو هم ببینید.';
const closed = 'بازار بسته‌ست. ساعت مجاز معاملهٔ همین نماد رو به وقت سرور بروکر بررسی کنید.';
const margin = 'مارجین آزاد کافی نیست. مارجین لازم برای حجم سفارش با مبلغ ریسک تا حد ضرر فرق داره. مارجین آزاد و مشخصات قرارداد نماد رو بررسی کنید.';
const uncertain = 'نتیجهٔ درخواست قطعی نیست. از روی این پیام نمی‌شه گفت سفارشی ثبت نشده.';
const errors4 = {
  128: 'زمان انتظار پاسخ تموم شده. ' + uncertain,
  130: stops, 131: volume, 132: closed,
  133: 'معامله مجاز نیست. محدودیت حساب یا نماد رو از بروکر بپرسید.',
  134: margin,
  4109: 'معامله مجاز نیست. دکمهٔ «AutoTrading» و مجوز «Allow live trading» رو روی همون چارت بررسی کنید.',
  10010: 'در پیام داخلی SSProX این عدد می‌تونه نشونهٔ خطا باشه. برای تشخیص، متن کامل خطا رو بدون اطلاعات حساب بنویسید.',
};
const errors5 = {
  10008: 'سفارش ثبت شده، اما اجرای کامل حجم از این کد مشخص نیست.',
  10010: 'بخشی از درخواست اجرا شده. حجم انجام‌شده و وضعیت باقی‌مونده رو بررسی کنید.',
  10011: 'در پردازش درخواست خطا پیش اومده. ' + uncertain,
  10012: 'زمان انتظار پاسخ تموم شده. ' + uncertain,
  10014: volume, 10016: stops, 10018: closed, 10019: margin,
  10028: 'درخواست در حال پردازشه و قفل شده. ' + uncertain,
  10030: 'روش اجرای حجم سفارش برای این نماد پشتیبانی نمی‌شه. نام دقیق نماد و متن پیام «Experts» رو بدون اطلاعات حساب برای بررسی با بروکر در میون بذارید.',
  10031: 'ارتباط با سرور معامله قطع شده. ' + uncertain,
};
const verify = 'تا وضعیت سفارش و حجم واقعی رو در «Trade» و «History» بررسی نکردید، سفارش رو تکرار نکنید.';

export function orderError(q, previous) {
  if (unrelated.test(q) || sensitive.test(q)) return;
  const prev = sensitive.test(previous) || unrelated.test(previous) ? '' : previous;
  const reply = platformOnly.test(q) && errorCode(prev) === '10010';
  const code = reply ? '10010' : errorCode(q);
  if (!code) return;
  const version = platform(q) || (code === '10010' && q.length < 50 ? platform(prev) : '');
  if (version === 'both' || (code === '10010' && !version)) return;
  if (!version && !ea.test(q) && !/متا ?تریدر|سفارش|معامل|پوزیشن|retcode/.test(q) &&
      !(code.length === 5 && /خطا|ارور|error/.test(q))) return;
  const source = version || (code.length === 5 ? 'MT5' : 'MT4');
  const message = (source === 'MT5' ? errors5 : errors4)[code];
  if (!message) return;
  return 'کد ' + code + ' در ' + source + '\n' + message + '\n\n' + verify;
}

// Guide pages 15–20, 24–27, 30–34, 36–40, 47, 59. No inference about an actual trade.
const pending = /پندینگ|سفارش معلق|\bpending\b|\bp[ -]?launch\b/;
const half = /\bhalf\b|هالف|نصف (?:حجم|معامل|پوزیشن)|نصفه بستن/;
const trail = /تریل ?تی ?پی|\btrail ?tp\b/;
const riskFree = /ریسک ?فری|\brisk ?free\b/;
const timer = /کندل ?تایم|تایمر کندل|candle ?timer/;
export function panelControl(q) {
  return half.test(q) || trail.test(q) || riskFree.test(q) || pending.test(q) || timer.test(q) ||
    /حد سود|حد ضرر|پندینگ|نتینگ|هجینگ|netting|hedging|close all|دکمه|\btp\b|target ?r|ژورنال|journal/.test(q);
}
const legacy = /(?:نسخه|ورژن|\bv)\s*(?:[12]\b|یک|دو|قدیمی)/;
export function featureHelp(q) {
  if (!ea.test(q) || legacy.test(q) || errorCode(q) || unrelated.test(q) || sensitive.test(q) ||
      /ژورنال|journal|دانلود|نصب|آموزش ویدیو|عکس|تصویر|میان ?بر|شورت ?کات|close all|گوشی|موبایل|اندروید|آیفون|تحت وب|\b100\d\d\b/.test(q)) return;
  if (!mt4.test(q) && /نتینگ|هجینگ|\b(?:netting|hedging)\b/.test(q) &&
      (pending.test(q) || half.test(q) || /باز نم|ورود|معامل|سفارش|پوزیشن/.test(q))) {
    return 'در MT5 دکمه‌های «P-Launch» و «Half» مخصوص حساب «Hedging» هستن. حتی اگه روی نماد معامله‌ای ندارید، این محدودیت پندینگ باقی می‌مونه.\n\nدر حساب «Netting» اگه روی همون نماد پوزیشن یا سفارش فعال دارید، پنل جلوی ورود جدید بازار رو می‌گیره. وضعیت نماد رو در «Trade» ببینید و نوع حساب رو از بروکر بپرسید.';
  }
  if (half.test(q) && (trail.test(q) || riskFree.test(q))) return;
  if (half.test(q)) {
    return 'برای «Half» هم حجم خروج و هم باقی‌مونده باید با حداقل و گام حجم نماد سازگار باشن. مثلاً اگه هر دو ۰٫۰۱ لات باشن، حجم ۰٫۰۱ قابل تقسیم نیست و از ۰٫۰۳ در صورت اجرا ۰٫۰۱ بسته می‌شه و ۰٫۰۲ می‌مونه.\n\nهر معاملهٔ مشمول همین نماد جدا بررسی می‌شه. در MT5 این دکمه مخصوص حساب «Hedging» هست.';
  }
  if (trail.test(q) || riskFree.test(q)) {
    const lines = [];
    if (riskFree.test(q)) lines.push('«Risk Free» برای جلو آوردن حد ضرر تا حوالی قیمت وروده. در حالت پیش‌فرض فقط معاملات خود اکسپرت روی همین نماد بررسی می‌شن.\nکمیسیون، سوآپ و لغزش قیمت می‌تونن باعث بشن نتیجه دقیقاً صفر نشه.');
    if (trail.test(q)) lines.push('«Trail TP» هر بار که دکمه رو می‌زنید، بالاترین پلهٔ کامل و مجاز رو برای جلو بردن حد ضرر بررسی می‌کنه و حد سود رو تغییر نمی‌ده. اندازهٔ هر پله فاصلهٔ ورود تا حد ضرر اولیه‌ست.');
    lines.push('اگه فاصلهٔ مجاز بروکر رعایت نشه، ممکنه حد ضرر تغییر نکنه. ستون «SL» رو در «Trade» بررسی کنید.');
    return lines.join('\n\n');
  }
  if (pending.test(q) && /خط(?!ا)|p[ -]?line/.test(q) && /لغو|پاک|حذف|بردار/.test(q))
    return 'برداشتن خط‌های ورود و حد ضرر از چارت، سفارش پندینگ ثبت‌شده رو لغو نمی‌کنه. وضعیت همون سفارش رو در «Trade» و سوابقش رو در «History» بررسی کنید و تا روشن شدن نتیجه، سفارش رو تکرار نکنید.';
  if (/حد سود|\btp\b|target ?r|inpriskreward|خط هدف/.test(q)) {
    if (/target ?r|inpriskreward/.test(q) && (pending.test(q) || /تفاوت|فرق/.test(q)))
      return 'برای سفارش بازار، نسبت هدف از «Target R» در تنظیمات «Risk to Reward» میاد.\n\nبرای پندینگ با حد سود روشن، مبنا «InpRiskReward» در «Inputs» هست. این نسبت حداقل یکه و تا یک رقم اعشار رو به پایین محاسبه می‌شه.';
    if (/خط(?!ا)|پیش ?نمایش|ثبت نشد|ثبت نم|فعال کردم/.test(q))
      return '«Show TP Line» فقط پیش‌نمایش هدف رو نشون می‌ده. برای دیدنش «Risk to Reward» رو روشن کنید و در حالت بازار خط ریسک رو روی چارت بذارید.\n\nبرای ارسال حد سود، قبل از سفارش وضعیت «TP:On» رو بررسی کنید. اگه بعد از ورود روشنش کنید، به معاملهٔ قبلی حد سود اضافه نمی‌شه.\n\nبرای اطمینان، ستون «TP» رو در «Trade» ببینید و سفارش رو تکرار نکنید.';
  }
  if (/حجم|(?:^| )لات|\blots?\b/.test(q) && /ریسک|حد ضرر|گام|حداقل/.test(q) && /اختلاف|فرق|تغییر|کمتر|بیشتر|زیاد|ثابت|نمیخونه|محاسبه|حساب می/.test(q))
    return 'ریسک درصدی از اکوئیتی حساب محاسبه می‌شه و ریسک مبلغی به ارز حسابه. با بودجهٔ ثابت، هرچه فاصلهٔ ورود تا حد ضرر بیشتر باشه، حجم خام کمتر می‌شه.\n\nحداقل و گام حجم نماد می‌تونن باعث اختلاف بشن. حتی حداقل لات ممکنه بیشتر از بودجه‌تون ریسک داشته باشه.\n\nمبلغ کنار حد ضرر، برآورد زیان تا اون قیمته. اگه با بودجه‌تون هم‌خوان نیست، سفارش نفرستید.';
  if (timer.test(q) && /کار نم|نمیاد|نمایش|صفر|خط تیره|کجاست|رنگ|اندازه/.test(q))
    return 'در «Tools» گزینهٔ «Candle Timer» رو بررسی کنید. در تنظیمات همون ردیف، «Position» محل نمایش رو تعیین می‌کنه.\n\nبرای اندازه و رنگ، «Font Size» و «Timer Color» رو ببینید. اگه زمان نمیاد، اتصال بروکر و تایم‌فریم چارت رو بررسی کنید.';
}
