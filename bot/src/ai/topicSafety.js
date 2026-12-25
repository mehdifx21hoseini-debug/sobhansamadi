import {normalize} from './retrieval.js';
import {historyForSupport} from './context.js';

const text = s => normalize(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const expert = /ss ?pro ?x|ssporx|اس اس پرو|اکسپرت|ایکسپرت|ریسک لاین|\bhalf\b|هالف/;
const player = /اسپات ?پلیر|spot ?player/;
const risk = /شکایت|کلاهبردار|ناراضی|پشتیبان انسانی|هک شد|بازگشت وجه|سیگنال|واریز|برداشت/;
const half = /\bhalf\b|هالف|دکمه نصف/;
const change = /غیر ?فعال|خاموش|حذف|از کار|فعال کنم|تایید|تأیید|confirm|false|true|بردار|قطع کنم/;
const menu = 'برای دریافت فایل و آموزش، از منوی ربات «🤖 اکسپرت SSProX» رو بزنید و نسخهٔ متاتریدر ۴ یا ۵ رو انتخاب کنید.';
function direct(kind,answer) {
  return {answer,intent:kind,reason:'topic_guard',needsHuman:false,isOffTopic:false,matchedKbIds:[]};
}
export function topicReply(question,history,now=Date.now()) {
  const q=text(question);
  if (!q || risk.test(q)) return null;
  const prev=text(historyForSupport(history,now).at(-1)?.q);
  const related=prev && !risk.test(prev) && !/راستی|موضوع جدید|بی ?خیال|ولش کن|سوال دیگه|سؤال دیگه/.test(q) && q.length<90;
  if (half.test(q) && change.test(q) || related && half.test(prev) && /^(?:خودش|خود دکمه|دکمه|پس|کلا|چطور|چطوری|غیر ?فعال|تایید|تأیید|خاموش)/.test(q) && change.test(q) && !/دوره|اسپات|لایسنس|close all|اتو ترید|algo/.test(q)) {
    const confirmOnly=/(تأیید|تایید|confirm)/.test(q) && !/خود دکمه|کل دکمه|دکمه رو/.test(q);
    // SS-K120, SS-K122. Confirmation never controls button availability.
    return direct('half_confirmation',confirmOnly
      ? 'تنظیم InpConfirmBeforeClose فقط پیام تأیید Half رو کنترل می‌کنه. با true قبل از بستن نصف حجم از شما تأیید می‌گیره. با false، کلیک روی Half بدون تأیید اجرا می‌شه و خود دکمه همچنان فعاله.'
      : 'برای غیرفعال کردن خود دکمهٔ Half راه تأییدشده‌ای در راهنمای نسخهٔ ۳ نداریم. برای جلوگیری از اجرای ناخواسته، InpConfirmBeforeClose رو روی true نگه دارید تا قبل از بستن نصف حجم از شما تأیید بگیره. خاموش کردن تأیید، دکمه رو غیرفعال نمی‌کنه.');
  }
  if (expert.test(q) && player.test(q)) return direct('products','SSProX داخل متاتریدر اجرا می‌شه و اسپات‌پلیر برای تماشای دوره‌هاست. مشکل شما مربوط به اجرای اکسپرته یا پخش آموزش؟');
  if (expert.test(q) && /\bvps\b|وی ?پی ?اس|سرور (مجازی|اختصاصی)/.test(q))
    return direct('expert_vps','SSProX یک اکسپرت مدیریت ریسک برای متاتریدر ۴ و ۵ هست. خودش سرویس VPS نیست. منظورتون اینه که برای نصب به سرور نیاز دارید یا می‌خواید بدونید وقتی کامپیوتر خاموشه چه قابلیت‌هایی کار می‌کنن؟');
  if(expert.test(q) && /(?:^| )(مک|مکبوک|مکینتاش|mac|macos|macbook)(?: |$)/.test(q) && !/ارور|خطا|لایسنس|هالف|half|نصب نمیشه/.test(q)){
    return direct('expert_mac','در ربات فایل‌های SSProX برای متاتریدر ۴ و ۵ ارائه می‌شن. نسخهٔ مستقل مک در فهرست دانلود نداریم و سازگاری با نصب شما رو نمی‌تونم قطعی تأیید کنم. روی مک از کدوم نسخهٔ متاتریدر استفاده می‌کنید؟');
  }
  if(!related || /رمز|پسورد|اسپات|لایسنس/.test(prev)) return null;
  if(expert.test(prev) && /لینک دانلود|چطور.*دانلود|چجور.*دانلود|لینکش رو بده/.test(q) &&
     !/متا ?تریدر|بروکر|ویدیو|فیلم|دوره|اسپات|لایسنس|اندروید|گوشی|کتاب|نصب نمیشه|دانلود نمیشه/.test(q))
    return direct('expert_files','فایل SSProX رو از خود ربات می‌گیرید. «🤖 اکسپرت SSProX» رو بزنید، اگر ثبت شماره خواست از دکمهٔ «ارسال شماره موبایل» استفاده کنید و بعد MT4 یا MT5 رو انتخاب کنید. ویدیوی آموزش، فایل نصب و دفترچهٔ راهنما براتون میاد.');
  const terminal=/^(?:من )?(?:متا ?تریدر|mt) ?(4|5|چهار|پنج)(?: دارم| هست| استفاده میکنم)?$/.exec(prev);
  if(terminal && /نصب/.test(q) && /خطا|ارور|error|went wrong/.test(q) && !/اکسپرت|اسپات|دوره|بروکر|گوشی|اندروید|متا ?تریدر|mt[45]/.test(q)){
    const version=/4|چهار/.test(terminal[1])?'۴':'۵';
    return direct('terminal_install','برای نصب متاتریدر '+version+'، آخرین فایل نصب رو از سایت رسمی بروکرتون بگیرید. این پیام به‌تنهایی علت خطا رو مشخص نمی‌کنه. خطا موقع دانلود فایل میاد یا وقتی فایل نصب رو اجرا می‌کنید؟');
  }
  if (/لایو|live trade/.test(prev) && !/دوره|کلاس|پشتیبان|سیگنال|اکسپرت|بروکر/.test(q)) {
    if (/ساعت چند|چه ساعت|کی برگزار|چه زمانی|چه موقع|کی برگذار/.test(q))
      return direct('live_time','برای لایو بعدی ساعت قطعی ندارم. لایوهای استاد در اینستاگرام برگزار می‌شن. از بخش «ویدیوهای لایو ترید» ربات می‌تونید صفحهٔ رسمی رو پیدا کنید.');
    if (/کدوم پیج|کدام پیج|اینستاگرام|انیستاگرام|اینستا گرام|آدرس پیج|ادرس پیج|لینک پیج/.test(q))
      return direct('live_page','برای پیدا کردن پیج رسمی لایوها، از منوی ربات «ویدیوهای لایو ترید» رو بزنید و لینک اینستاگرام استاد رو باز کنید.');
  }
  if (/پیشرفته/.test(prev) && /دوره|مجموعه|آموزش/.test(prev) && /^(?:خب |پس )?(?:چقدر|چقد|هزینه|قیمت|شهریه|چند تومن)/.test(q) && !/بروکر|اکسپرت|مقدماتی|رایگان|برداشت|تتر|کلاس دیگه|خصوصی|کتاب/.test(q))
    return direct('course_price','برای اطلاع از شهریهٔ دورهٔ پیشرفته، از منوی ربات «شرکت در مجموعه آموزشی پیشرفته» رو انتخاب کنید و فرم رو تکمیل کنید تا همکاران آکادمی برای توضیح هزینه و شرایط با شما تماس بگیرن.');
  if (/مارکت ?واچ|market ?watch|متا ?تریدر|\bmt[45]/.test(prev) && /show ?all|شو ?آل/.test(q) && !/صرافی|کیف پول|توکن|موبایل/.test(q))
    return direct('market_watch','در متاتریدر دسکتاپ، با Ctrl+M پنجرهٔ Market Watch رو باز کنید. داخل فهرست نمادها راست‌کلیک کنید و Show All رو بزنید. این گزینه برای نمایش نمادهاست و برای جست‌وجوی بروکر کاربرد نداره.');
  if (/حساب دمو|متا ?تریدر|حساب معاملاتی/.test(prev) && /رمز|پسورد/.test(q) && /جمیل|جیمیل|gmail/.test(q))
    return direct('account_password','خیر، برای ورود به حساب معاملاتی از رمز همون حساب که نزد بروکر دارید استفاده کنید. رمز جیمیل رو وارد نکنید و هیچ رمزی رو اینجا نفرستید.');
  if (/ثبت ?نام.*بروکر/.test(prev) && /^(اینو|این|ویدیو|فیلم|آموزش|اون|ویدیو رو|فیلم رو) (دیدم|نگاه کردم)$/.test(q))
    return direct('broker_video','در کدوم مرحلهٔ ثبت‌نام بروکر گیر کردید؟ اگر خطایی می‌بینید، متن خطا رو بدون اطلاعات شخصی بفرستید.');
  const lastTwo=historyForSupport(history,now).slice(-2).map(t=>text(t.q));
  if(/گوشی|موبایل|اندروید|آیفون/.test(prev) && lastTwo.some(t=>/حساب دمو|حساب معاملاتی|بروکر/.test(t)) &&
     !/اکسپرت|لایسنس|دوره|اسپات|صرافی|سایت/.test(prev+' '+q) && /اعتبار ?سنجی|ورود ناموفق|احراز هویت|لاگین/.test(q))
    return direct('mobile_login','این خطا موقع ورود به حساب معاملاتی روی گوشی پیش میاد؟ لطفاً نام سرور انتخاب‌شده رو با مشخصات حساب نزد بروکر تطبیق بدید. از متاتریدر ۴ استفاده می‌کنید یا ۵؟ نیازی به ارسال رمز نیست.');
  if(/حساب دمو|حساب معاملاتی/.test(prev) && /گوشی|موبایل|اندروید|آیفون/.test(q) && /file|منوی فایل/.test(q) && !expert.test(q))
    return direct('mobile_menu','منوی File مربوط به نسخهٔ دسکتاپ متاتریدره. برای راهنمایی ورود به حساب روی گوشی، بفرمایید از متاتریدر ۴ استفاده می‌کنید یا ۵ و گوشی‌تون اندرویده یا آیفون؟');
  if(/بک ?تست|back ?test/.test(prev) && /^(ویدیو|ویدئو|فیلم|آموزش)(ی)? (بک ?تست|back ?test)$/.test(q))
    return direct('backtest_video','برای آموزش بک‌تست، دنبال ویدیوی تمرین دستی هستید یا کار با تستر متاتریدر؟');
  if(expert.test(prev) && /^(روی |با )?(لپتاپ|لبتاپ|لپ تاپ|کامپیوتر)( هم)? چی$/.test(q))
    return direct('expert_desktop','برای لپ‌تاپ، نسخهٔ دسکتاپ متاتریدر لازمه. '+menu);
  return null;
}
export function allowedSource(query,row){
  const q=text(query), label=text(row.category+' '+row.question), body=text(row.answer);
  if(expert.test(q)&&!player.test(q)) return !player.test(label+' '+body)&&!/لایسنس دوره/.test(label);
  if(player.test(q)&&!expert.test(q)) return !expert.test(label+' '+body);
  return true;
}
export function protectProduct(query,result){
  const q=text(query),answer=text(result.answer);
  if(risk.test(q)||result.needsHuman||!answer) return result;
  if(expert.test(q)&&!player.test(q)&&player.test(answer))
    return direct('expert_clarify','SSProX داخل متاتریدر اجرا می‌شه. از نسخهٔ ۴ استفاده می‌کنید یا ۵ و دقیقاً در کدوم مرحله مشکل دارید؟');
  if(player.test(q)&&!expert.test(q)&&expert.test(answer))
    return direct('player_clarify','برای راهنمایی اسپات‌پلیر، لطفاً بفرمایید از چه دستگاهی استفاده می‌کنید و چه خطایی می‌بینید؟');
  return result;
}

// For short elliptical follow-ups, carry a confirmed topic only, not prior replies.
export function scopedTurn(question,history,turn,now=Date.now()){
  const q=text(question);
  if(turn.followUp || !q || q.length>85 || risk.test(q) ||
     /رمز|پسورد|شماره|کد ملی|موضوع جدید|راستی|بی خیال|پشتیبان|سیگنال|قیمت دلار/.test(q))return turn;
  const prior=historyForSupport(history,now).slice(-3).reverse();
  const topics=[
    [expert,'SSProX اکسپرت',/نصب|تنظیم|دانلود|خطا|نسخه|پنل|فایل|اجرا|آپدیت|دکمه|متا ?تریدر|لپ ?تاپ|اندروید|گوشی/],
    [player,'اسپات پلیر',/نصب|خطا|اجرا|نسخه|پخش|فعال ?سازی|گوشی|اندروید|ویندوز/],
    [/لایو|live trade/,'لایو ترید',/پیج|ساعت|زمان|آرشیو|ضبط/],
    [/دوره.*پیشرفته|مجموعه.*پیشرفته/,'دوره پیشرفته',/ثبت نام|شهریه|هزینه|چند ساعت|جلسه/],
    [/باز کردن حساب|حساب دمو|متا ?تریدر|مارکت واچ|market watch/,'متاتریدر',/سرور|اعتبار سنجی|وصل|نصب|مارکت واچ|show all|حساب دمو/]
  ];
  if(topics.some(([rx])=>rx.test(q)) || /بروکر|صرافی|اکانت جدید|مقدماتی|رایگان|ویدیوهای|بورس|تتر|ویزای|دوره|سیستم جدید|لایسنس|لایو/.test(q))return turn;
  if(!/هم|همین|روی|این|اون|هنوز|بازم|انجام دادم|میشه|چقدر|چطوری|چی|کجا|نصب کردم|خطا می|نمیشه|میزنه|میکنه|میخوام|دیدم/.test(q))return turn;
  for(const item of prior){
    const p=text(item.q);
    if(!p||risk.test(p)||/رمز|پسورد|راستی|بی خیال|موضوع جدید/.test(p))break;
    const matches=topics.filter(([rx])=>rx.test(p));
    if(matches.length){
      if(matches.some(([rx])=>rx===expert)&&matches.some(([rx])=>rx===player))break;
      const [,label,compatible]=matches[0];
      if(!compatible.test(q))break;
      return {...turn,followUp:true,subjectHint:label,retrievalQuery:question+' '+label};
    }
    if(!/^(من |الان |خب )?(این |روی |با |تازه |همین )?(برنامه|نسخه|گوشی|تنظیمات|نصب کردم|انجام دادم|دیدم)/.test(p))break;
  }
  return turn;
}
