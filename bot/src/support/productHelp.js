import {normalize} from '../ai/retrieval.js';

const softName = /(?:soft|سافت)[\s_-]*(?:4|four|for|فور|فر)[\s_-]*(?:f[\s_-]*x|اف ?(?:ایکس|اکس))/i;
const softHelp = 'برای Soft4FX فعلاً راهنمای تخصصی تأییدشده‌ای در آکادمی نداریم. برای نصب، فعال‌سازی یا رفع خطا، لطفاً از پشتیبانی رسمی خود نرم‌افزار کمک بگیرید. اگر خطایی می‌بینید، نسخه برنامه و متن خطا رو بدون اطلاعات حساب براشون بفرستید.';
const caution = 'لطفاً بدون آموزش کافی و تسلط بر مدیریت ریسک وارد حساب واقعی نشید. ابتدا در حساب دمو تمرین کنید.';
const broker = /بروکر|وی ?ام|wm ?markets?/;
const exchange = /صرافی|تترلند/;
const wallet = /تراست ?(?:ولت|والت)|trust ?wallet/;
const otherProvider = /بایننس|binance|کوکوین|kucoin|آلپاری|alpari|وینزور|windsor|خارجی|بروکر دیگه|صرافی دیگه|سایر بروکر/;
const policy = [
  'برای بروکر معتمد آکادمی VPN لازم نیست و نیازی به IP ثابت ندارید. معمولاً روشن یا خاموش بودن VPN تفاوتی نداره.',
  'برای کار با صرافی معرفی‌شده در آموزش، VPN رو خاموش کنید.',
  'برای تراست ولت طبق راهنمای آکادمی از VPN استفاده کنید.'
];
export const connectionPolicy = policy.join(' ')+' این توصیه‌ها رو به سرویس‌های دیگه تعمیم ندید و مقررات هر سرویس رو رعایت کنید.';
const vpn = /وی ?پی ?ان|vpn|فیلتر ?شکن|(?:آی ?پی|ای ?پی|ip) ?ثابت/;
const risk = /پولم|کم شد|کسر|واریز کردم|برداشت کردم|نرسید|ننشست|تراکنش ناموفق|مسدود|بسته شد|هک|بلوکه|ناراضی|شکایت|پرداخت کردم|جواب نداد|پاسخ نداد|مشکل حل نشد|پیگیری|استرداد|بازگشت وجه|واریز نشد|برداشت نشد/;
const real = /(?:حساب|اکانت) ?(?:ریل|ریال|واقعی|لایو|real)|real account/;
export function productHelp(q,turns,prev,transferUntil){
  const local=(answer,reason,extra={})=>({answer,reason,needsHuman:false,intent:reason,matchedKbIds:[],...extra});
  const last=turns.at(-1)?.a||'';
  if (/^\+?[0-9][0-9 -]{4,}$/.test(q) && !/^(?:10010|10026|10027)$/.test(q))
    return local('این عدد مربوط به چه بخشی از رباته؟ لطفاً موضوع رو توضیح بدید و رمز یا کد تأیید نفرستید.','clarify',{hideNumber:true});
  if (risk.test(q)) return null;
  if (softName.test(q) || ((softName.test(prev)||last.includes('برای Soft4FX')) &&
    /نصب|فعال ?سازی|دانلود|لایسنس|خطا|ارور|بک ?تست|نسخه|متاتریدر|^mt ?[45]$/.test(q) && !/اسپات|اکسپرت|ss ?pro|بروکر|دوره آموزشی/.test(q))){
    const course=/دانشجو|دوره|تمرین|منتور/.test(q);
    return local(softHelp+(course?'\nاگر دانشجوی دوره پیشرفته هستید و سؤالتون درباره تمرین بک‌تسته، بعد از دیدن آموزش همون بخش، از منتورتون درباره ابزار تمرین بپرسید.':''),'soft4fx');
  }
  const account = real.test(q) || /(?:حساب|اکانت) ?(?:دمو|آزمایشی|demo)|demo account/.test(q);
  const follow = /^(?:ریل|واقعی|real|دمو|demo)$/.test(q) && /حساب|افتتاح/.test(prev+' '+last);
  const issue = /ارور|خطا|تایید|تأیید|قبول|چقدر طول|نمی|نشد|پسورد|رمز|اکسپرت|معامله|لاگین|وصل|متصل|مشکل|لایسنس|احراز|دیدم|گیر کرد|پشتیبان|کارمزد|حداقل|سقف|آدرس|شبکه|دوره پیشرفته|منتور/;
  const opening = follow || ((account || /^(?:آموزش )?افتتاح حساب$|افتتاح حساب$|افتتاح حساب.*بروکر|ثبت ?نام.*بروکر|بروکر.*ثبت ?نام/.test(q)) &&
    /باز ?کن|باز ?کردن|می ?خوا(?:ه)?م حساب (?:ریل|واقعی|دمو)$|حساب (?:ریل|واقعی|دمو) می ?خوا(?:ه)?م$|بساز|ساخت|افتتاح|آموزش|اموزش|فیلم|ویدیو|ثبت ?نام|^حساب (?:ریل|واقعی|دمو)$/.test(q));
  const deposit = /واریز|برداشت/.test(q) && /آموزش|اموزش|فیلم|ویدیو|چطور(?:ی)? (?:واریز|برداشت) کنم|^واریز و برداشت$/.test(q);
  if (!vpn.test(q) && (opening || deposit) && !issue.test(q) && !otherProvider.test(q) &&
      !/شهریه|پرداخت|دوره روان|کارت به کارت|اسپات|ثبت نام دوره/.test(q)) {
    const title=opening ? 'افتتاح حساب دمو و واقعی'+(deposit?' و واریز و برداشت':'') : 'واریز و برداشت';
    return local('آموزش '+title+' در بخش «بروکر معتمد» قرار داره. برای دریافت ویدیو از دکمه زیر استفاده کنید.'+(opening?'\n\n'+caution:''),
      'broker_training',{brokerLesson:opening?'signup':'deposit',includeDeposit:opening && deposit});
  }
  const recent=turns.slice(-3).findLast(t=>vpn.test(normalize(t.q)));
  const access=vpn.test(q) || (recent && /سرویس|صرافی|VPN/.test(last) && /^(?:همون |برای |توی |در |نه |موقع )?(?:بروکر|صرافی|تترلند|وی ?ام|wm ?markets?|تراست|trust|انتقال|ثبت ?نام|واریز|برداشت|احراز هویت|ورود)(?:.{0,30})?$/.test(q));
  if(!access || /اکسپرت|اسپات|پرداخت|پشتیبان|خطا|ناموفق|نمی ?تونم|گیر کرد|نشد|بلاک|هزینه|شهریه|کارت به کارت/.test(q))return null;
  if(otherProvider.test(q))return local('برای این سرویس، قوانین اتصال و تغییر IP رو از پشتیبانی رسمی خودش بررسی کنید.','access_policy');
  const country=/کشور/.test(q) && /تناقض|تضاد|ثبت ?نام|ایران/.test(q);
  const transfer=/انتقال|واریز|برداشت/.test(q);
  if (/کیف پول/.test(q) && !wallet.test(q) && !broker.test(q) && !exchange.test(q))
    return local('از کدوم کیف پول استفاده می‌کنید؟ راهنمای اتصال آکادمی مربوط به تراست ولته.','access_policy');
  const selected=[broker.test(q)||country,exchange.test(q),wallet.test(q)];
  const lines=policy.filter((_,i)=>selected[i]);
  if(country)lines.unshift('کشور محل اقامت رو مطابق مدارک واقعی خودتون وارد کنید. محل اتصال اینترنت، کشور محل اقامت شما رو تعیین نمی‌کنه.');
  if(lines.length)return local(lines.join('\n')+(opening?'\n'+caution:''),country?'registration':'access_policy',opening?{brokerLesson:'signup',includeDeposit:deposit}:{});
  if(transfer) {
    const repeated=transferUntil>Date.now();
    const text=repeated?'برای کدوم مرحله می‌پرسید؟ قبل از تغییر IP، اسم سرویس و مرحله انتقال رو بفرمایید.':policy.join('\n');
    return local(text,'access_policy',{transferUntil:Date.now()+86400000,...(/واریز|برداشت/.test(q)?{brokerLesson:'deposit'}:{})});
  }
  if(!/لازم|نیاز|روشن|خاموش|نیلز|ثابت/.test(q))return null;
  return local('برای کدوم سرویس می‌پرسید؟ بروکر معتمد، صرافی یا تراست ولت؟','access_policy');
}
