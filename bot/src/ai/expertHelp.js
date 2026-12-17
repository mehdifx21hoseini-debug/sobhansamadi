import { normalize } from "./retrieval.js";

const expert = /ss\s*pro\s*x|اس\s*اس\s*پرو|اکسپرت|ژورنال|ریسک لاین|کندل تایم/;
const manual = /(?:معامل|ترید|پوزیشن|ورود|اردِ?ر|سفارش)\S*\s*(?:های?\s*)?دستی|دستی.*(?:معامل|ترید|پوزیشن|وارد)|manual trade/;
const journal = /ژورنال|زورنال|ژرنال|journal/;
const display = /(?:عدد|اعداد|رقم|ارقام|فونت|نوشته|حروف).*(?:شکل|اشکال|علامت|ناخوانا|عجیب|مربع|خراب|نامفهوم|درست.*نم|به هم|بهم ریخته|کار نم)|(?:اشکال|مربع|ناخوانا).*اعداد/;
const panel = /کندل تایم|کادر ریسک|پنل|اکسپرت|candle\s*tim|ss\s*pro/;
const digits = s => s.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));

export function expertTopic(question) {
  const q = normalize(question);
  return expert.test(q) || /\b1002[67]\b|auto\s*trading disabled by (?:server|client)/.test(q);
}

// Reviewed answers for known ambiguities. No trading state is inferred from a message.
export function expertHelp(question) {
  const q = normalize(question).replace(/\s+/g," ").trim();
  if (/شکایت|ناراضی|کلاهبردار|واریز|برداشت|اسپات پلیر|لایسنس|هک شد|بازگشت وجه/.test(q)) return null;
  if (!expertTopic(question) && !/متا\s*تریدر|\bmt\s*[45]\b|^10010$|(?:کد|ارور|خطا|error|retcode)\s*10010|ارزش ?تیک|tick value|کادر ریسک|candle timer|زورنال|ژرنال|journal/.test(q)) return null;
  let answer;
  const server = /\b10026\b|auto\s*trading disabled by server/.test(q);
  const terminal = /\b10027\b|auto\s*trading disabled by client/.test(q);
  if (server || terminal) {
    answer = [
      server && "خطای 10026 در MT5 یعنی سرور اجازهٔ معاملهٔ خودکار نمی‌ده. روشن کردن «Algo Trading» به‌تنهایی این محدودیت رو برطرف نمی‌کنه. از پشتیبانی بروکر بخواید مجوز حساب رو برای همون نماد بررسی کنه.",
      terminal && "خطای 10027 در MT5 یعنی معاملهٔ خودکار در ترمینال غیرفعاله. وضعیت «Algo Trading» و مجوز اجرای اکسپرت در تنظیمات همون چارت رو بررسی کنید.",
    ].filter(Boolean).join("\n");
  } else if (journal.test(q) && manual.test(q) && /ثبت|ذخیره|ضبط|اضافه|نمیاد|نمایش|وارد کردن|record/.test(q)) {
    answer = "ژورنال ثبت همهٔ معاملات دستی یا قبلی رو تضمین نمی‌کنه. برای سوابق قبلی، «History» متاتریدر رو ببینید. برای معاملهٔ جدید از طریق پنل، قبل از «Launch» گزینهٔ «Recording» رو روشن کنید.\nبرای ثبت در ژورنال، فیلتر مالکیت رو تغییر ندید. این کار ممکنه مدیریت اکسپرت رو به معاملات دیگه هم گسترش بده.";
  } else if (panel.test(q) && display.test(q)) {
    answer = "برای بررسی نمایش نادرست اعداد، لطفاً نسخهٔ متاتریدر، نسخهٔ ویندوز و یک نمونه از علامت‌هایی که به‌جای عدد می‌بینید رو تایپ کنید. فعلاً تنظیمات زبان سیستم رو تغییر ندید.";
  } else if (/ارزش ?تیک|tick value/.test(q) && /همخوان|ناهماهنگ|مغایرت|زیان|اختلاف|مطابقت/.test(q)) {
    answer = "وقتی ارزش تیک با زیان محاسبه‌شده هم‌خوان نیست، فعلاً به حجم پیشنهادی برای معاملهٔ واقعی تکیه نکنید. مشخصات قرارداد نماد و نرخ تبدیل ارز سود به ارز حساب رو در «Market Watch» بررسی کنید.\nبرای بررسی دقیق‌تر، نام نماد، نسخهٔ متاتریدر و متن کامل خطا رو بدون اطلاعات حساب بفرستید.";
  } else if (/\b10010\b/.test(q) && !/متا\s*تریدر\s*(?:[45]|چهار|پنج)|\bmt\s*[45]\b|metatrader\s*[45]/.test(q)) {
    answer = "کد 10010 در MT4 و MT5 معنی یکسانی نداره. کدوم نسخه رو دارید و متن کامل پیام چیه؟ قبل از بررسی وضعیت واقعی سفارش دوباره اون رو ارسال نکنید.";
  }
  if (!answer && /اکسپرت|ss\s*pro\s*x|اس\s*اس\s*پرو/.test(q) && !/\b100\d\d\b/.test(q)) {
    if (/(?:نسخه|تحت|تریدر|روی)\s*(?:ی |‌)?وب(?: |$)|موبایل|گوشی|اندروید|آیفون/.test(q)
        && /اجرا|استفاده|نصب|کار میکن|فعال میش/.test(q) && !/اعلان|نوتیف|هشدار|کنترل از راه دور|ریموت/.test(q)) {
      answer = "SSProX روی متاتریدر وب یا موبایل اجرا نمی‌شه. برای نصب روی کامپیوتر، از بخش اکسپرت ربات فایل متناسب با نسخهٔ دسکتاپ متاتریدر خودتون (MT4 یا MT5) رو بگیرید.";
      if (/ویندوز\s*(?:7|هفت)|32\s*بیت/.test(q))
        answer += "\nقبل از نصب، سازگاری نسخهٔ دسکتاپ متاتریدر با ویندوزتون رو از بروکر بپرسید.";
    } else if (/(?:الگو|آلگو|اتو|algo|auto)\s*(?:ترید|trad).{0,14}(?:فعال|روشن|on\b)/.test(q)
        && /(?:معامله|پوزیشن|سفارش).{0,18}(?:باز|ارسال|ثبت) نم/.test(q)) {
      answer = "اول در بخش Trade و History بررسی کنید سفارشی ثبت نشده باشه. تا روشن شدن وضعیت، سفارش رو تکرار نکنید.\nاگر مجوز کلی روشنه، مجوز معاملهٔ خودکار در تنظیمات اکسپرت روی همون چارت رو هم بررسی کنید. از تب Experts یا Journal، کد و متن خطای همون لحظه رو همراه نسخهٔ متاتریدر و بدون اطلاعات حساب بفرستید.";
    }
  }
  if (!answer) return null;
  return {answer, needsHuman:false, reason:"", intent:"ssprox", matchedKbIds:[], isOffTopic:false};
}

export function formatExpertAnswer(question, answer) {
  if (!expertTopic(question) && !expertTopic(answer)) return answer;
  // Repair thousands separators in MT5 error codes, never in prices or lot sizes.
  return answer.replace(/(?:کد|ارور|خطا|error|retcode)(?:های|ی)?[\s:«#]*([1۱١][0۰٠][.,،٬٫]?[0۰٠][0-9۰-۹٠-٩]{2})(?![0-9۰-۹٠-٩])/gi,
    (whole,code)=>whole.replace(code,digits(code).replace(/\D/g,"")));
}
