import {normalize} from '../ai/retrieval.js';
import {policies} from '../ai/academyPolicies.js';
import {contactGuidance} from './guidance.js';

const license='برای راهنمایی درباره لایسنس دوره، لطفاً به @samadiforex پیام بدید.';
const receipt='لطفاً رسید پرداخت و اطلاعات ثبت‌نام دوره رو مستقیم برای پشتیبانی لایسنس به آیدی @samadiforex بفرستید. همکارانم بعد از بررسی، دوره رو فعال می‌کنند و لایسنس دسترسی رو در اختیارتون می‌ذارن.';
const entries=[
 ['اگر اینترنت ایران ملی بشه، ارتباط با آکادمی و بروکر معتمد چطور برقرار می‌شه؟','در صورت ملی شدن اینترنت، دانشجوهای دوره پیشرفته می‌تونن ارتباطشون رو با مجموعه در «بله» ادامه بدن. بروکر معتمد هم برای این شرایط راه اتصال در نظر گرفته. برای روش اتصال در زمان اختلال، راهنمای رسمی همون موقع بروکر رو دنبال کنید.'],
 ['می‌تونم با استاد صمدی حضوری ملاقات کنم؟','امکان هماهنگی ملاقات حضوری خصوصی با استاد صمدی وجود نداره. استاد هر چند وقت یک‌بار برای دانشجوهای دوره پیشرفته دورهمی برگزار می‌کنند. این برنامه‌ها اطلاع‌رسانی می‌شن و عزیزانی که دعوت می‌شن، اونجا امکان دیدار با استاد رو دارن.'],
 ['امکان مراجعه حضوری به دفتر آکادمی هست؟','امکان مراجعه حضوری به دفتر آکادمی وجود نداره. مشاوره‌ها تلفنی انجام می‌شن.'],
 ['هزینه دوره رو واریز کردم، رسید پرداخت رو برای دریافت دوره کجا بفرستم؟',receipt],
 ['مشکل لایسنس دوره رو از کجا پیگیری کنم؟',license]
];
export const serviceRows=entries.map(([question,answer],i)=>({id:-226001-i,question,answer,category:'تأیید آکادمی · خدمات'}));
export const serviceInstruction='مشکلات عادی لایسنس و ارسال رسید دوره فقط از مسیر @samadiforex انجام می‌شود. در صورت شکایت، نرسیدن پاسخ پشتیبانی، تراکنش ناموفق یا درخواست صریح بررسی انسانی، پیگیری را حفظ کن. مراجعه حضوری به دفتر یا قرار خصوصی با استاد امکان‌پذیر نیست. برای اینترنت ملی لینک یا روش اتصال نساز.';
const clean=s=>normalize(s).replace(/[آأ]/g,'ا').replace(/[؟!،,.\s‌]+/g,' ').trim();
const licenseTopic=/لای ?سن[سز]|لاینسس|لایسینس|لایسنس|لاینس|لایسنص|licen[cs]e|اسپات ?پلیر|spot ?player/;
const course=/شهریه|کلاس|دوره|مجموعه|اکادمی|ثبت ?نام/;
const external=/بروکر|صرافی|کیف پول|تتر|شارژ حساب|حساب معاملاتی|soft ?4|سافت ?فور/;
const failed=/پشتیبان.*(?:سکوت|جوابی نداد|جواب نداد|نمی ?تونم.*پیام)|جواب.{0,14}(?:نداد|نگرفتم|نمی ?د|نیست)|پاسخ.{0,14}(?:نداد|نگرفتم|نمی ?د|نیست)|بی ?پاسخ|نمی ?تونم پیام|امکان ارسال پیام ندارم|اجازه چت|پشتیبانی.*حل نشد/;
const incident=/خودکشی|هک شدن|دسترسی غیر ?مجاز|پرداخت.*(?:ناموفق|تکراری)|ناراضی|شکایت|کلاهبردار|بازگشت وجه|برگشت پول|استرداد|پس گرفتن پول|هک شد|برداشت غیر ?مجاز|کسر شد|کم شد|تراکنش ناموفق|پرداخت ناموفق|پرداخت.*(?:اشتباه|دو بار|دوبار)|پولم کم|تراکنش.*(?:خطا|برگشت|ناموفق)|دو بار.*پرداخت|دوبار.*پرداخت|واریز نشد|(?:پول|وجه|مبلغ|واریز|پرداخت).*(?:نرسید|مسدود|ننشست|ناموفق|برنگشت)|معامله باز دارم|پشتیبان انسانی|اپراتور|به پشتیبانی وصل|بفرست برای پشتیبانی/;
const paid=/رسید.*(?:واریز|پرداخت)|رسیدم رو|واریزی.*(?:کردم|فرستادم)|(?:واریز|پرداخت|کارت به کارت).{0,30}(?:کردم|کردیم|انجام شد|انجام دادم|شده|موفق بود)|پرداختم|رسید (?:پرداخت|بانکی|واریز)|فیش|رسید.*(?:بفرست|ارسال)/;
const direct=(answer,intent,extra={})=>({answer,intent,reason:'service_policy',needsHuman:false,matchedKbIds:[],...extra});
const rule=(index,extra={})=>direct(serviceRows[index].answer,'service_'+(index+1),{matchedKbIds:[serviceRows[index].id],...extra});
const ticket=(answer,extra={})=>direct(answer,'service_followup',{needsHuman:true,reason:'personal_case',...extra});
const decline='متأسفم که هنوز پاسخی نگرفتید. برای پیگیری با پشتیبانی مجموعه در ارتباط باشید.\n@sobhansforex';
const mentorQuestion='شما دانشجوی دوره پیشرفته هستید؟';

export async function serviceReply(env,text,turns){
 const q=clean(text).replace(/^سلام /,''), last=turns.at(-1), prev=clean(last?.q||''), a=last?.a||'';
 const licenseQ=licenseTopic.test(q) && !external.test(q);
 const hasReceipt=!external.test(q) && ((course.test(q) && paid.test(q)) ||
    (/^(?:شهریه|دوره|دوره پیشرفته|ثبت ?نام)(?: بود)?$/.test(q) && /واریز کردم/.test(prev) && /شارژ حساب بروکر/.test(a)) ||
    (course.test(prev) && !external.test(prev) && /^(?:مبلغ رو |هزینه رو )?(?:پرداخت|واریز) کردم$/.test(q)));
 if(/برداشت غیر ?مجاز|حسابم? .*هک شد|شکایت.*منتور|منتور.*ناراضی/.test(q))return null;
 if(incident.test(q))return ticket('لطفاً برای پیگیری موضوع با پشتیبانی آکادمی در ارتباط باشید.\n@sobhansforex');
 if(failed.test(q) && (licenseQ||/پشتیبان|همکار|تیم/.test(q)||/پشتیبانی لایسنس|@samadiforex/.test(a)))
   return ticket(decline,/پشتیبانی لایسنس|@samadiforex/.test(a)?{relatedQuestion:last.q}:{});
 if(failed.test(q))return null;
 if(hasReceipt && /پیگیری|بررسی کنید|فعال نشد|هنوز.*نگرفتم|تایید نشده|انجام نشده/.test(q))
   return ticket(receipt,{licenseContact:true});
 if(hasReceipt){
   if(/پشتیبانی لایسنس/.test(a))return rule(3,{licenseContact:true,answer:'برای همین پرداخت، رسید و مشخصات ثبت‌نام رو در گفت‌وگو با @samadiforex بفرستید. اگر قبلاً فرستادید و پاسخی نگرفتید، همین‌جا بگید.'});
   return rule(3,{licenseContact:true});
 }
 if(/پیگیری.*پرداخت|پرداخت.*پیگیری|تماس بگیرید|تماس بگیرین|مستقیم صحبت|جواب داده نشد/.test(q))return null;
 if(/(?:نت|اینترنت) (?:ملی|داخلی)|ملی شدن (?:نت|اینترنت)|قطع اینترنت بین الملل/.test(q) && !/پولم|برداشت|واریز|معامله باز|بروکر دیگر|بروکر دیگه|الپاری|وینزور|صرافی/.test(q))
   return rule(0);
 if(/استاد|صمدی/.test(q) && /ملاقات|دیدار|دورهمی|دور همی|حضوری|دفتر.*خدمت|خدمت.*برسم|از نزدیک.*ببین/.test(q))
   return rule(1,/دفتر|مراجعه/.test(q)?{answer:serviceRows[1].answer+' '+serviceRows[2].answer}:{});
 const phone=/شماره (?:تلفن|تماس)|تلفنی.*صحبت/.test(q) && !/تغییر|کد تایید|خطا|اشتباه|موبایل|شماره تماس من/.test(q);
 const office=/حضوری.*مراجعه|بیام دفتر|رفتن به دفتر|مراجعه ?(?:ی )?حضوری|حضوری.*(?:دفتر|اکادمی|مشاوره)|مشاوره حضوری|حضوری.*بیام/.test(q);
 if((phone||office) && !external.test(q) && !licenseQ){
   const details=(await contactGuidance(env)).split('☎️')[1];
   const lead=office?serviceRows[2].answer:'برای صحبت با همکاران آکادمی از راه تماس زیر اقدام کنید.';
   return direct(lead+'\n'+(details?'☎️'+details:'@sobhansforex'),'phone',office?{matchedKbIds:[serviceRows[2].id]}:{});
 }
 if(!external.test(q) && /^(?:فیش|رسید)(?: پرداخت| واریز)?(?:م)? (?:رو |را )?(?:کجا|برای کی|به کی)/.test(q))
   return rule(3,{licenseContact:true,answer:'اگر منظورتون پرداخت هزینه دوره‌ست، رسید رو مستقیم به @samadiforex بفرستید. برای پرداخت‌های دیگه لطفاً بفرمایید مربوط به چه خدمتیه.'});
 if(licenseQ && /(?:پشتیبان|همکار).*(?:دسترسی ندارم|پیام.*نمیشه|جوابگو نیست|پاسخگو نیست)/.test(q))return ticket(decline);
 if(licenseQ)return null; // Preserve SpotPlayer diagnostics and platform policy.
 if(/^(?:من )?(?:یه )?اکسپرت(?: ss ?pro ?x)?$/.test(q))
   return direct('برای دریافت SSProX و آموزش نصب، دکمه زیر رو بزنید و نسخه متاتریدرتون رو انتخاب کنید. اگر موقع اجرا مشکل داشتید، بفرمایید در کدوم مرحله‌ست.','expert_menu',{academyButton:'expert'});
 if(/^(?:📚 ?|🎓 ?)?(?:دوره|مجموعه)(?: اموزشی)? پیشرفته$/.test(q)){
   if(/واریز کردم|پرداخت کردم|رسید پرداخت/.test(prev+' '+a))return rule(3,{licenseContact:true});
   return direct('مجموعه پیشرفته شامل آموزش‌های تخصصی و منتورینگ روزانه‌ست. برای درخواست مشاوره یا ثبت‌نام از دکمه زیر استفاده کنید.','advanced_menu',{academyButton:'advanced'});
 }
 if(/شبی[حه] ?ساز|سافت پرو ایکس/.test(q) && turns.slice(-3).some(t=>/بک ?تست|back ?test/.test(clean(t.q))) && !/خطا|ارور|نصب/.test(q))
   return direct(a.includes('Soft4FX')?'اسم ابزار شبیه‌ساز Soft4FX هست. برای راهنمایی فنی از پشتیبانی رسمی نرم‌افزار کمک بگیرید.':policies[3]+' SSProX برای مدیریت معاملات در بازار زنده‌ست.','simulator',{matchedKbIds:[-225003],academyButton:'soft'});
 if(/ایمیل/.test(q) && /پسورد|رمز/.test(q) && /صحیح نیست|اشتباه|نادرست/.test(q) && /ثبت ?نام/.test(q))
   return direct('این خطا رو موقع ثبت‌نام می‌بینید یا موقع ورود؟ لطفاً اسم سایت یا برنامه رو بگید و رمزتون رو نفرستید.','registration_step');
 if(/^https:\/\/apps\.apple\.com\/\S+\/youtube\/\S+$/i.test(text.trim()))
   return direct('برای نصب یوتیوب راهنمایی می‌خواید یا دنبال یک ویدیوی آموزشی هستید؟','clarify_link');
 if(/صرافی/.test(q) && /منظورم/.test(q) && !/نرسید|پرداخت|واریز|برداشت|مشکل|خطا/.test(q))
   return direct('درباره افتتاح حساب در صرافی می‌پرسید یا واریز و برداشت؟','exchange_step');
 if(/^(?:من )?ثبت ?نام کردم$/.test(q))
   return direct('برای دوره آکادمی ثبت‌نام کردید یا بروکر؟ الان برای کدوم مرحله راهنمایی می‌خواید؟','signup_step');
 if(!/دو متا|دوتا|دو تا/.test(q) && /ژورنال/.test(q) && /نصب/.test(q) && /نمی|خطا|ارور/.test(q) && !/همچنان|هنوز|مجدد|دوباره|حل نشد/.test(q))
   return direct('فایل SSProX رو روی متاتریدر ۴ نصب می‌کنید یا ۵؟ لطفاً متن دقیق خطا رو بدون اطلاعات حساب بفرستید.','journal_install',{lesson:'expert',step:'review'});
 if(/اسپرد|\bsp ?[:=]/.test(q) && /مارجین|margin/.test(prev) && !/پولم|ضرر|اشتباه/.test(q))
   return direct('عدد اسپرد به‌تنهایی علت رد سفارش رو مشخص نمی‌کنه. برای بررسی خطای مارجین لطفاً سطر مربوط به همون سفارش رو از تب Experts بدون مشخصات حساب بفرستید.','margin_detail');
 if(/متا ?تریدر|mt ?[45]/.test(q) && /اندروید/.test(q) && /می ?خوا|میخام/.test(q) && !/مشکل|خطا|نصب نشد|بروکر|واریز|معامله|سرور|پولم|برداشت|رمز/.test(q))
   return direct(q===prev?'برای کار با گوشی، خود برنامه متاتریدر رو از منبع رسمی بگیرید. اگر هدفتون اجرای اکسپرته، نسخه دسکتاپ لازمه.':'منظورتون نصب خود متاتریدر روی اندرویده یا اجرای SSProX؟ اکسپرت روی متاتریدر موبایل اجرا نمی‌شه و به نسخه دسکتاپ نیاز داره.','mobile_terminal');
 if(/^(?:من )?منتور (?:نه دارم|ندارم)$/.test(q))return direct(mentorQuestion,'mentor_status');
 if(a===mentorQuestion && /منتور/.test(prev)){
   if(/^(بلی|بله|اره|هستم)$/.test(q))return direct(policies[23],'mentor_restore',{licenseContact:true,matchedKbIds:[-225023]});
   if(/^(خیر|نه|نیستم)$/.test(q))return direct(policies[22],'mentor_session',{academyButton:'site',matchedKbIds:[-225022]});
 }
 if(/ریسک ?لاین|risk ?line/.test(q) && /اشتباه|غلط|درست نیست/.test(q) && /محاسبه|درصد|دلار/.test(q))
   return ticket('تا روشن شدن علت اختلاف، برای معامله واقعی به این محاسبه اتکا نکنید. لطفاً نام نماد، نسخه متاتریدر، عدد مورد انتظار و عدد نمایش‌داده‌شده رو بدون اطلاعات حساب بفرستید تا بررسی کنیم.');
 return null;
}

// A direct reply to an old staff message must also respect the license-only channel.
export function privateLicenseRedirect(text){
 const q=clean(text);
 if(!q||external.test(q)||incident.test(q)||failed.test(q)||/پیگیری|بررسی کنید|حل نشد|تماس بگیرید/.test(q))return null;
 if(course.test(q)&&paid.test(q))return receipt;
 return licenseTopic.test(q)?license:null;
}

export function routeLicense(text,result){
 if(!result || result.intent==='service_followup' || result.licenseContact || result.approvedId==='044' || result.approvedId==='050')return result;
 const q=clean(text);
 if((result.needsHuman || result.answer?.includes('@sobhansforex')) && licenseTopic.test(q) && !external.test(q) && !incident.test(q) && !failed.test(q) && !/پیام دادم|به پشتیبانی وصل|جواب داده نشد|پیگیری پرداخت/.test(q))return rule(4,{licenseContact:true});
 return result;
}
