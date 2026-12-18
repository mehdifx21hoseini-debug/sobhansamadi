import { getUserState } from '../db.js';
import { defineSchema } from '../schemaGate.js';
import { inspectTradingScreen } from '../ai/gemini.js';
import { contract, permission, reinstall, riskHelp, sessionHelp, noRepeat } from '../ai/tradingHelp.js';
import { approvedReply } from '../ai/approvedMatch.js';
import { expertHelp } from '../ai/expertHelp.js';

const ddl='CREATE TABLE IF NOT EXISTS trading_photo_usage (user_id TEXT PRIMARY KEY, used_at INTEGER NOT NULL)';
const ensure=defineSchema('trading_photo_usage',ddl,env=>env.DB.prepare(ddl).run());
const limit=2*1024*1024;
const ttl=15*60;
const typeText='لطفاً متن خطا، نام نماد و نسخهٔ متاتریدر رو بدون اطلاعات حساب تایپ کنید.';
const used='برای هر کاربر فقط یک عکس بررسی می‌شه. برای ادامهٔ بررسی متنی محدودیتی ندارید. '+typeText;
const unavailable='فعلاً بررسی تصویر ممکن نیست. '+typeText;
const consent='برای عیب‌یابی متاتریدر فقط یک عکس از هر نفر با Gemini بررسی می‌شه. اگر رمز، شماره حساب، موجودی یا اطلاعات شخصی دیده می‌شه این دکمه رو نزنید و اول عکس رو برش بدید. اگر ترجیح می‌دید، متن خطا رو تایپ کنید.';
const manualConsent='اگر عکس بدون اطلاعات خصوصی است و با تحلیل یک‌باره توسط Gemini موافقید، روی خود عکس ریپلای کنید و بنویسید «بررسی عکس».';
const privateOwner=ctx=>ctx.chat?.type==='private' && ctx.from?.id===ctx.chat.id && !ctx.from?.is_bot;
function ownPhoto(ctx,msg) {
  return privateOwner(ctx) && msg?.chat?.type==='private' && msg.chat.id===ctx.chat.id &&
    msg.from?.id===ctx.from.id && !msg.business_connection_id && !msg.forward_origin && !msg.media_group_id &&
    Array.isArray(msg.photo) && msg.photo.length && !/رمز|پسورد|pass(?:word)?|license|لایسنس|عبارت بازیابی|کد تأیید/i.test(msg.caption||'');
}
function fresh(msg) {
  const age=Date.now()/1000-msg.date;
  return age>=-30 && age<=ttl;
}
async function alreadyUsed(ctx) {
  await ensure(ctx.env);
  return !!await ctx.env.DB.prepare('SELECT 1 FROM trading_photo_usage WHERE user_id=?').bind(String(ctx.from.id)).first();
}

export async function offerPhoto(ctx) {
  const msg=ctx.message;
  if (!ownPhoto(ctx,msg)) return ctx.reply('برای عیب‌یابی، یک عکس تکی و بدون اطلاعات شخصی از خطای متاتریدر بفرستید. '+typeText);
  if (!ctx.env.GEMINI_API_KEY) return ctx.reply(unavailable);
  try { if(await alreadyUsed(ctx)) return ctx.reply(used); }
  catch { return ctx.reply(unavailable); }
  return ctx.reply(consent,{
    reply_parameters:{message_id:msg.message_id},
    reply_markup:{inline_keyboard:[[{text:'بررسی همین عکس',callback_data:'MTIMG:'+msg.message_id}]]},
  });
}

async function download(ctx,photo) {
  const best=photo.filter(p=>p.width<=1600 && p.height<=1600 && (!p.file_size||p.file_size<=limit))
    .sort((a,b)=>b.width*b.height-a.width*a.height)[0];
  if (!best) return null;
  const file=await ctx.api.getFile(best.file_id);
  if(!/^photos\/[\w.-]+\.jpe?g$/i.test(file.file_path||'') || !file.file_size || file.file_size>limit) return null;
  const response=await fetch('https://api.telegram.org/file/bot'+ctx.env.BOT_TOKEN+'/'+file.file_path,
    {signal:AbortSignal.timeout(6000),redirect:'error'});
  if(!response.ok||Number(response.headers.get('content-length'))>limit) return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  return bytes.length<=limit && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? bytes : null;
}

export function screenAdvice({issue,dow}) {
  const lines=dow?[contract]:[];
  const reinstallTools=reinstall.replace('اگر مجوزها فعاله و مشکل باقیه','اگر مشکل ادامه داشت');
  const advice={
    server_disabled:approvedReply('10026').answer,
    client_disabled:expertHelp('10027').answer+'\n'+reinstall,
    close_only:'به نظر می‌رسه نماد در حالت فقط بستن قرار داره. وضعیت مجاز بودن سفارش جدید رو از بروکر بپرسید.',
    market_closed:'پیام بسته بودن بازار دیده می‌شه. ساعت معاملهٔ همین نماد و تعطیلات رو در برنامهٔ بروکر بررسی کنید.',
    insufficient_funds:'احتمالاً مارجین آزاد برای حجم درخواستی کافی نیست. مشخصات نماد و مارجین لازم رو بررسی کنید و سفارش رو تکرار نکنید.',
    invalid_stops:'فاصله و جهت حد ضرر و حد سود رو با حداقل فاصلهٔ مجاز نماد در Specification مقایسه کنید.',
    invalid_volume:'حداقل، حداکثر و گام حجم مجاز نماد رو در Specification بررسی کنید.',
    session_settings:sessionHelp+'\n'+reinstallTools,
    risk_settings:riskHelp+'\n'+reinstallTools,
    unsupported_web:'در متاتریدر تحت وب امکان اجرای SSProX وجود نداره. برای نصب از نسخهٔ دسکتاپ سازگار استفاده کنید.',
    trade_rejected:[permission,reinstall,noRepeat].join('\n'),
    unreadable_digits:approvedReply('اعداد کادر ریسک ناخواناست').answer,
  };
  if(Object.hasOwn(advice,issue))lines.push(advice[issue]);
  else lines.push('از روی تصویر نمی‌تونم علت رو با اطمینان تشخیص بدم. '+typeText);
  return 'راهنمای بررسی تصویر\n\n'+lines.join('\n\n');
}

// Keep only a usage marker. A second click or a second photo can never start another AI call.
async function diagnose(ctx,msg) {
  if(!ownPhoto(ctx,msg)||!fresh(msg)) return 'این عکس برای بررسی در دسترس نیست یا زمانش گذشته. '+typeText;
  if(!ctx.env.GEMINI_API_KEY) return unavailable;
  try {
    if(await alreadyUsed(ctx)) return used;
    const bytes=await download(ctx,msg.photo);
    if(!bytes) return 'دریافت عکس ممکن نشد. یک عکس تکی و کم‌حجم از بخش خطا بفرستید. '+typeText;
    const claim=await ctx.env.DB.prepare('INSERT OR IGNORE INTO trading_photo_usage(user_id,used_at) VALUES (?,?) RETURNING user_id')
      .bind(String(ctx.from.id),Date.now()).first();
    if(!claim) return used;
    try {return screenAdvice(await inspectTradingScreen(ctx.env,bytes));}
    catch {return 'درخواست بررسی عکس ارسال شد ولی نتیجه قابل استفاده نبود. برای جلوگیری از هزینهٔ تکراری، عکس دوباره پردازش نمی‌شه. '+typeText;}
  } catch {return unavailable;}
}

export async function photoCallback(ctx) {
  const reply=ctx.callbackQuery?.message;
  if(!privateOwner(ctx)||reply?.chat?.id!==ctx.from.id||reply?.from?.id!==ctx.me?.id)
    return ctx.answerCallbackQuery('این دکمه برای شما نیست.');
  await ctx.answerCallbackQuery().catch(()=>{});
  const msg=reply.reply_to_message;
  if(!msg || ctx.callbackQuery.data!=='MTIMG:'+msg.message_id) return ctx.reply(manualConsent);
  await ctx.editMessageReplyMarkup({reply_markup:undefined}).catch(()=>{});
  return ctx.reply(await diagnose(ctx,msg));
}

export async function photoText(ctx,next) {
  if(!privateOwner(ctx)||!ctx.message?.reply_to_message?.photo || !/^بررسی (?:همین )?عکس$/.test(ctx.message?.text?.trim()))return next();
  const state=await getUserState(ctx.env,ctx.from.id);
  if(state?.current_flow && state.current_flow!=='faq')return next();
  return ctx.reply(await diagnose(ctx,ctx.message.reply_to_message));
}
