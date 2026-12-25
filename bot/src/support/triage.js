import {policyReply} from '../ai/academyPolicies.js';
import {productHelp} from './productHelp.js';
// Handle narrowly defined requests before prompting. Never use a contact in
// an answer, a confidence score, or a tutorial click as evidence of a case.
import {normalize} from '../ai/retrieval.js';

export function triage(text, turns=[], transferUntil=0) {
  const clean = s => normalize(s).replace(/[؟?!.،,]+/g,' ').replace(/\s+/g,' ').trim();
  const q = clean(text).replace(/^سلام /,'');
  const previous = turns.at(-1);
  const prev = clean(previous?.q);
  const reply = (answer,reason='clarify')=>({answer,reason,needsHuman:false,intent:'support_'+reason,matchedKbIds:[]});
  const follow = (answer,context=false)=>({...reply(answer,'personal_case'),needsHuman:true,
    relatedQuestion:context ? previous?.q : undefined});

  if (/برداشت غیر ?مجاز|حسابم? (?:هم )?(?:هک|مسدود|بلوکه) شد|از حسابم .{0,20}بدون اجازه/.test(q))
    return follow('برای پیگیری فوری با پشتیبانی رسمی ارائه‌دهنده حساب تماس بگیرید. رمز و کد تأیید رو برای کسی نفرستید.');
  if (/^(?:مشکلم |مشکل من )?(?:هنوز )?(?:حل نشد|برطرف نشد|درست نشد|حل نشده|پاسخ نگرفتم|کسی جواب نداد|جواب ندادن)$/.test(q))
    return follow('متأسفم که هنوز مشکل برطرف نشده. لطفاً آخرین نتیجه رو هم برای پیگیری بنویسید.',true);
  if (/^(?:آیدی|ایدی|ای دی|آی دی|لینک) پشتیبان(?:ی)? (?:لایسنس|اسپات ?پلیر)(?: چیه| چیست| کجاست| رو بدید)?$/.test(q))
    return reply('برای ارتباط با پشتیبانی لایسنس به این شناسه پیام بدید.\n@samadiforex','contact');
  if (/^(?:آیدی|ایدی|ای دی|آی دی|لینک|یوزرنیم|شناسه) (?:تلگرام )?پشتیبان(?:ی)?(?: (?:آکادمی|اکادمی))?(?: رو| را)?(?: چیه| چیست| کجاست| بدید| بدین| بفرستید| میخوام)?$/.test(q))
    return reply('برای ارتباط با پشتیبانی آکادمی به این شناسه پیام بدید.\n@sobhansforex','contact');
  if (/^(?:دوره |کلاس |شرایط )?منتورینگ$/.test(q))
    return reply('درباره شرایط ثبت‌نام می‌پرسید یا می‌خواید با منتورتون در ارتباط باشید؟');
  if (/^(?:اینایی که فرستادی|اینها|اینا|این|اینم|اینایی که فرستادید) (?:برای|واسه|روی) (?:موبایل|گوشی|اندروید)(?:م| هم)? (?:هست|میشه|کار میکنه)$/.test(q) ||
      /^(?:نه )?(?:فقط )?(?:بهم )?(?:بگو |بگید )?(?:برای|روی|واسه) (?:اندروید|گوشی|موبایل)(?:م| هم)? (?:هست|میشه|کار میکنه)$/.test(q)) {
    if (/اسپات|لایسنس|لاینسس/.test(prev))
      return reply('برای تماشای دوره‌ها، آکادمی لایسنس اندروید ارائه می‌ده. برای آیفون با پشتیبانی لایسنس در ارتباط باشید.\n@samadiforex','device');
    if (/اکسپرت|ss ?pro ?x/.test(prev) && !/دوره/.test(prev))
      return reply('اکسپرت SSProX روی متاتریدر موبایل اجرا نمی‌شه. برای اجرای اون به نسخه دسکتاپ متاتریدر نیاز دارید.','device');
    if (/اندروید/.test(q))
      return reply('اگر منظورتون اکسپرت SSProX هست، روی اندروید اجرا نمی‌شه. برای تماشای دوره‌ها با اسپات‌پلیر، آکادمی لایسنس اندروید ارائه می‌ده. اگر فایل دیگه‌ای مدنظرتونه، اسمش رو بفرمایید.');
    return reply('منظورتون فایل اکسپرت هست یا ویدیوهای دوره؟ گوشی‌تون اندرویده یا آیفون؟');
  }
  if (/^(?:(?:سوال|سؤال|پرسش|پیام)(?:م| من|مو| منو)? )?(?:جواب داده نشد|پاسخ داده نشد|جواب نگرفتم|هنوز حل نشده|مشکلم حل نشد|هنوز حل نشد|جوابمو ندادید|جوابمو ندادین)$/.test(q))
    return follow('حق دارید پاسخ روشن بگیرید. '+(prev?'موضوع رو برای پیگیری به پشتیبانی ارجاع می‌دم.':'لطفاً خود سؤال رو هم همین‌جا بنویسید تا پشتیبانی بتونه پیگیری کنه.'),true);
  if (/^(?:لطفا )?(?:به پشتیبانی وصل کن|پشتیبانی می ?خوام|با اپراتور صحبت کنم|بفرست(?:ش)? برای پشتیبانی)$/.test(q))
    return follow('برای پیگیری، لطفاً جزئیات سؤال رو هم بنویسید.\n@sobhansforex',true);
  if (/هیچ ?کس (?:پاسخ ?گو|جواب ?گو) نیست|کسی (?:جواب|پاسخ) نمیده/.test(q))
    return follow('متأسفم که منتظر موندید. برای پیگیری، لطفاً جزئیات سؤال رو همین‌جا بنویسید.\n@sobhansforex');
  return policyReply(q,turns) || productHelp(q,turns,prev,transferUntil);
}

export function relatedDetail(pending,question,ctx){
  if (!pending?.id || pending.expires<=Date.now() || ctx.chat?.type!=='private' ||
      String(ctx.chat.id)!==String(ctx.from.id))return false;
  const q=normalize(question).trim(), prev=normalize(pending.subject);
  if(q.length<4 || /^(?:ممنون|مرسی|سلام|باشه|سپاس|حل شد|تمام)[. !]*$/.test(q) ||
    /^(?:آیدی|ایدی|ای دی|آی دی|لینک|شماره) پشتیبان/.test(q))return false;
  // A new financial or account incident needs a fresh notification.
  if (/مسدود|هک شد|شکایت جدید|کسر شد|بلوکه|برداشت غیر ?مجاز|پرداخت جدید/.test(q))return false;
  if(/شکایت جدید|موضوع جدید|سوال دیگه|مشکل دیگه|موضوع دیگه/.test(q))return false;
  // Only an immediate request to review the same regulatory claim. The actual
  // ticket must still be open and editable, otherwise send a fresh notice.
  if(/مجوز|رگولاتور|misa/.test(prev) && /^(?:سلام )?(?:لطفا )?بررسی کنید[.!؟]*$/.test(q) &&
     pending.expires-Date.now()>25*60000)return true;
  if(pending.replyId && ctx.message?.reply_to_message?.message_id===pending.replyId)return true;
  const subjects=[/vpn|وی ?پی ?ان|فیلتر ?شکن|کشور.*ثبت ?نام|ثبت ?نام.*کشور/,
    /لایسنس|لاینسس|اسپات ?پلیر/,/اکسپرت|ss ?pro ?x|متا ?تریدر|mt ?[45]/,
    /شهریه|پرداخت.*دوره|دوره.*پرداخت/, /واریز|برداشت|تراکنش/];
  const same=subjects.some(rx=>rx.test(prev)&&rx.test(q));
  const detail=/توضیح تکمیلی|در ادامه|همون مشکل|مشکلم اینه|منظورم|اینم توضیح|مشکل من|توضیح بیشتر|در مورد همون/;
  return (same && (detail.test(q)||/خطا|تناقض|نشد|نمیشه|کار نمیکنه|هنوز|نرسید/.test(q))) ||
    (detail.test(q) && !subjects.some(rx=>rx.test(q)) && !/پرداخت|مسدود|کسر شد|شکایت/.test(q));
}
