import { EXECUTION } from './adapter.js';
import { isOwner } from '../owner.js';
import { parsePostLink } from '../content/notices.js';
import { dispatchWorkflow } from '../ops/dispatch.js';
import { ensureBroadcastSchema, saveDraft, confirmBroadcast, changeBroadcast, getBroadcast, latestBroadcast, report, drainBroadcast } from './store.js';

const buttons = j => ({ inline_keyboard: j.status==='draft'
  ? [[{text:'✅ تأیید نهایی و ارسال برای همه',callback_data:`BC:send:${j.id}`}],[{text:'انصراف',callback_data:`BC:cancel:${j.id}`}]]
  : [[{text:'📊 گزارش',callback_data:`BC:status:${j.id}`}],...(j.status==='running'?[[{text:'⏸ توقف',callback_data:`BC:pause:${j.id}`}]]:j.status==='paused'?[[{text:'▶️ ادامه',callback_data:`BC:resume:${j.id}`}]]:[]),...(['running','paused'].includes(j.status)?[[{text:'لغو ادامهٔ ارسال',callback_data:`BC:cancel:${j.id}`}]]:[]) ] });
const ownerPrivate = ctx => isOwner(ctx)&&ctx.chat?.type==='private';
export async function broadcastCommand(ctx) {
  if(!ownerPrivate(ctx)) return;
  await ensureBroadcastSchema(ctx.env);
  await ctx.env.DB.prepare(`INSERT INTO telegram_broadcast_sessions (owner_id,expires_at) VALUES (?,?) ON CONFLICT(owner_id) DO UPDATE SET expires_at=excluded.expires_at`).bind(String(ctx.from.id),Date.now()+30*60*1000).run();
  await ctx.reply('📣 ارسال پست کانال به کاربران ربات\n\nلینک یک پست کانال را بفرستید یا همان پست را اینجا فوروارد کنید. ربات باید ادمین آن کانال باشد. متن، عکس و ویدیو قابل فوروارد هستند. هر بار یک پست؛ آلبوم چندتایی را جداگانه ارسال کنید.\n\nاول پیش‌نمایش را فقط خودتان می‌بینید؛ ارسال همگانی فقط با تأیید نهایی شروع می‌شود. برای انصراف: /broadcast_cancel');
}
export async function broadcastStatus(ctx) {
  if(!ownerPrivate(ctx)) return;
  const j=await latestBroadcast(ctx.env,ctx.from.id);
  await ctx.reply(j?report(j):'هنوز ارسال همگانی‌ای ثبت نشده است.',j?{reply_markup:buttons(j)}:{});
}
export async function broadcastCancel(ctx) {
  if(!ownerPrivate(ctx)) return;
  await ensureBroadcastSchema(ctx.env);
  await ctx.env.DB.prepare('DELETE FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(ctx.from.id)).run();
  await ctx.reply('دریافت پست لغو شد. برای توقف یک ارسالِ شروع‌شده، از /broadcast_status و دکمهٔ توقف استفاده کنید.');
}
export async function broadcastInput(ctx,next) {
  if(!ownerPrivate(ctx) || !ctx.message || ctx.message.text?.startsWith('/')) return next();
  await ensureBroadcastSchema(ctx.env);
  const session=await ctx.env.DB.prepare('SELECT expires_at FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(ctx.from.id)).first();
  if(!session || session.expires_at<Date.now()) return next();
  const m=ctx.message, origin=m.forward_origin;
  const source=origin?.type==='channel' ? {from_chat_id:origin.chat.id,message_id:origin.message_id} : parsePostLink(m.text);
  if(!source) return ctx.reply('لینک پست کانال یا فوروارد اصلی آن را بفرستید. برای خروج: /broadcast_cancel');
  if(m.media_group_id) return ctx.reply('این پیام جزو آلبوم است. این مسیر فعلاً یک پست تکی را ارسال می‌کند؛ یک پست مستقل بفرستید.');
  try {
    const me=await ctx.api.getMe();
    const chat=await ctx.api.getChat(source.from_chat_id);
    if(chat.type!=='channel') return ctx.reply('منبع باید یک کانال تلگرام باشد.');
    const access=await ctx.api.getChatMember(chat.id,me.id);
    if(!['administrator','creator'].includes(access.status)) return ctx.reply('ابتدا ربات را در کانالِ منبع ادمین کنید.');
    if(chat.has_protected_content || m.has_protected_content) return ctx.reply('فوروارد در این کانال محدود شده است. پیش از ارسال باید محدودیت محتوای کانال برداشته شود.');
    source.from_chat_id=chat.id;
    await ctx.api.forwardMessage(ctx.chat.id,source.from_chat_id,source.message_id);
  } catch {
    return ctx.reply('پیش‌نمایش ارسال نشد. لینک و دسترسی ربات به پست را بررسی کنید. هیچ ارسال همگانی شروع نشده است.');
  }
  const j=await saveDraft(ctx.env,ctx.from.id,source);
  const count=await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM user_state WHERE blocked_at IS NULL AND CAST(telegram_user_id AS INTEGER)>0').first();
  await ctx.env.DB.prepare('DELETE FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(ctx.from.id)).run();
  await ctx.reply(`☝️ این پیش‌نمایش فقط برای شماست.\n\nحدود ${count?.n||0} کاربر ربات در فهرست‌اند. فقط کسانی که ربات را استارت کرده‌اند و هنگام ارسال عضو کانال هستند، پیام می‌گیرند.\n\nبا تأیید نهایی، ارسال همین پست بلافاصله شروع می‌شود؛ رسیدن به همه زمان می‌برد.`,{reply_markup:buttons(j)});
}
export async function broadcastCallback(ctx,next) {
  const data=ctx.callbackQuery?.data;
  if(!data?.startsWith('BC:')) return next();
  if(!ownerPrivate(ctx)) return ctx.answerCallbackQuery({text:'دسترسی ندارید.'});
  const [,action,id]=data.split(':');
  let j=await getBroadcast(ctx.env,id);
  if(!j || j.owner_id!==String(ctx.from.id)) return ctx.answerCallbackQuery({text:'این ارسال متعلق به شما نیست.'});
  await ctx.answerCallbackQuery();
  if(action==='send') {
    const result=await confirmBroadcast(ctx.env,id,ctx.from.id);j=result.job;
    if(!result.started) return ctx.reply(j.status==='draft'?'یک ارسال دیگر در جریان یا متوقف است. ابتدا آن را تمام یا لغو کنید.':'این درخواست قبلاً ثبت شده است.\n'+report(j),{reply_markup:buttons(j)});
    await ctx.editMessageReplyMarkup({reply_markup:buttons(j)}).catch(()=>{});
    await ctx.reply('✅ تأیید ثبت شد؛ ارسال شروع می‌شود. گزارش و توقف: /broadcast_status');
    const start = async () => {
      // Start one recipient immediately; dispatch still runs if that request fails.
      const [launch] = await Promise.allSettled([dispatchWorkflow(ctx.env,'telegram-broadcast.yml'),drainBroadcast(ctx.env,{limit:1})]);
      const launched=launch.status==='fulfilled'?launch.value:{ok:false};
      if(!launched.ok) await ctx.reply('صف ذخیره شد؛ راه‌اندازی ارسال سریع فعلاً پاسخ نداد. ادامهٔ ارسال از زمان‌بند پشتیبان پیگیری می‌شود. وضعیت: /broadcast_status');
    };
    const execution=ctx.update?.[EXECUTION];
    if(execution?.waitUntil) execution.waitUntil(start().catch(()=>console.error('Telegram broadcast launch failed; recovery cron will retry')));
    else await start();
    return;
  }
  if(['pause','resume','cancel'].includes(action)) {
    j=await changeBroadcast(ctx.env,id,ctx.from.id,action);
    if(action==='resume' && j.status==='running') await dispatchWorkflow(ctx.env,'telegram-broadcast.yml');
  }
  await ctx.reply(report(j)+(action==='pause'?'\nممکن است یک درخواستِ در حال ارسال تکمیل شود.':''),{reply_markup:buttons(j)});
}
