// Local form guidance only: questions and credentials never leave this flow for AI.
const clean=value=>value.trim().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').replace(/\s+/g,' ');
export function isFormQuestion(text){
 if(typeof text!=='string'||text.length>3000)return false;
 const value=clean(text);
 if(/^(?:راهنما|کمک|سوال|سؤال|سوال دارم|سؤال دارم|help|\/help|\/راهنما)$/iu.test(value))return true;
 if(/^(?:investor(?:\s+password)?|password|server|login|account number|broker|mt[45])\s*\?$/iu.test(value))return true;
 if(/^(?:(?:how|where|what|why|which|can|could|do|does|is|are|should|would)\s+|i\s+(?:don['’]?t\s+know|need\s+help|can['’]?t\s+find|forgot)\b)/iu.test(value))return true;
 if(/(?:^|[\s،؟?])(?:آیا|چطور|چطوری|چگونه|کجا|کجاست|کجاس|ازکجا|کدام|کدوم|کدومو|چیکار|چیه|چیست|چرا|سوال|سؤال|کمک|راهنمایی|نمیدونم|نمیدانم)(?:$|[\s،؟?])/u.test(value)||/(?:نمی (?:دونم|دانم)|بلد نیستم|یادم نیست|پیدا (?:کنم|نمی کنم|نمیکنم|نمیشه)|از کجا|چی (?:بزنم|بنویسم|هست|انتخاب)|فراموش کردم|متوجه نشدم|ندارم)/u.test(value))return true;
 // ASCII question marks can be part of a legitimate Investor password. A bare
 // secret (including several internal spaces) is never classified by '?' alone.
 return /؟/.test(value)&&/[\u0600-\u06ff]/u.test(value)||/\?$/.test(value)&&/\s/.test(value)&&!/^[\x20-\x7e]*$/.test(value);
}
const guides={
 invited:'هر مرحله یک سؤال دارد. پاسخ را بنویسید یا دکمهٔ مناسب را بزنید؛ پیش از ثبت نهایی می‌توانید اطلاعات را اصلاح کنید.',
 name:'نام و نام خانوادگی خود دانشجو را بنویسید؛ فارسی یا انگلیسی پذیرفته است.',
 latin:'این نام با حروف انگلیسی است. اگر املای پیشنهادی درست است تأیید کنید؛ در غیر این صورت املای درست را بنویسید.',
 platform:'نسخهٔ برنامهٔ حسابتان را انتخاب کنید: MetaTrader 4 برابر MT4 و MetaTrader 5 برابر MT5 است.',
 broker:'بروکر همان شرکتی است که حساب معاملاتی را در آن باز کرده‌اید. نامش را فارسی یا انگلیسی بنویسید.',
 type:'Demo حساب آزمایشی با پول مجازی است؛ Real حساب واقعی است. نوع همان حسابی را انتخاب کنید که اطلاعاتش را می‌فرستید.',
 login:'شماره‌حساب یا Login در مشخصات حساب متاتریدر، ایمیل افتتاح حساب یا کابین بروکر دیده می‌شود؛ شماره موبایل نیست.',
 server:'در بخش ورود به حساب در متاتریدر، نام Server را کپی کنید. معمولاً در ایمیل افتتاح حساب یا کابین بروکر هم آمده است؛ نام کامل را بفرستید.',
 password:'رمز Investor یا Read-only فقط برای مشاهدهٔ حساب است. آن را در ایمیل افتتاح حساب یا کابین بروکر بررسی کنید. اگر ندارید، از بخش تغییر رمز حساب یا پشتیبانی بروکر برای ساخت رمز Investor کمک بگیرید؛ رمز اصلی را نفرستید.',
 review:'اطلاعات را بررسی کنید؛ برای تغییر هر قسمت «اصلاح اطلاعات» و برای ثبت «تأیید نهایی» را بزنید.',
 edit:'قسمتی را که می‌خواهید تغییر کند انتخاب کنید؛ اطلاعات دیگر حفظ می‌شود.',
};
export function formHelp(phase,text='',explicit=false){
 const value=clean(typeof text==='string'?text:'');let topic=phase==='second'?'password':phase,recognized=explicit||/^(?:راهنما|کمک|help|\/help|سوال دارم|سؤال دارم)$/iu.test(value);
 if(/(?:password|investor|read.?only|پسورد|رمز|اینوستور)/iu.test(value)){topic='password';recognized=true;}
 else if(/(?:server|سرور)/iu.test(value)){topic='server';recognized=true;}
 else if(/(?:broker|بروکر|کارگزاری)/iu.test(value)){topic='broker';recognized=true;}
 else if(/(?:login|شماره.?حساب|شماره اکانت|اکانت)/iu.test(value)){topic='login';recognized=true;}
 else if(/(?:mt\s*[45]|متاتریدر|پلتفرم|metatrader)/iu.test(value)){topic='platform';recognized=true;}
 else if(/(?:demo|real|دمو|واقعی|آزمایشی|نوع حساب|فرقشون|فرق این)/iu.test(value)){topic='type';recognized=true;}
 else if(/(?:name|نام|اسم|لاتین|انگلیسی)/iu.test(value)){topic=phase==='latin'?'latin':'name';recognized=true;}
 else if(/(?:از کجا|ازکجا|چطور|چطوری|چگونه|نمیدونم|نمیدانم|نمی (?:دونم|دانم)|بلد نیستم|پیدا|where|how|don['’]?t know)/iu.test(value))recognized=true;
 if(topic==='password'&&/(?:بساز|ساخت|تغییر|عوض|کامپیوتر|ویندوز|متاتریدر|desktop|change|create)/iu.test(value))return 'در متاتریدر کامپیوتر به Tools → Options → Server → Change بروید و گزینهٔ Change investor (read only) password را انتخاب کنید. اگر این گزینه در دسترس نبود، از کابین یا پشتیبانی بروکر کمک بگیرید؛ رمز اصلی را اینجا نفرستید.';
 return recognized?(guides[topic]||guides.invited):'برای این سؤال از منتورتان راهنمایی بگیرید. اطلاعات قبلی محفوظ است؛ سپس پاسخ همین مرحله را بفرستید.';
}
