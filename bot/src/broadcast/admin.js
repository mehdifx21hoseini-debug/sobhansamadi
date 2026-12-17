import { chatRestriction, conditionalGuide, sourceGuide, voiceGuide } from '../voices/restrictions.js';
import { messageCount, messagesFor, MAX_MESSAGES } from './bundle.js';
import { EXECUTION } from './adapter.js';
import { isOwner } from '../owner.js';
import { parsePostLink } from '../content/notices.js';
import { dispatchWorkflow } from '../ops/dispatch.js';
import { ensureBroadcastSchema, confirmBroadcast, changeBroadcast, getBroadcast, latestBroadcast, report, drainBroadcast, textPayload, deliverBroadcast, collectMessage, resetCollection } from './store.js';

const buttons = j => ({ inline_keyboard: j.status==='draft'
  ? [[{text:`✅ تأیید نهایی و ارسال ${messageCount(j)} پیام برای همه`,callback_data:`BC:send:${j.id}:${messageCount(j)}`}],[{text:'انصراف',callback_data:`BC:cancel:${j.id}`}]]
  : [[{text:'📊 گزارش',callback_data:`BC:status:${j.id}`}],...(j.status==='running'?[[{text:'⏸ توقف',callback_data:`BC:pause:${j.id}`}]]:j.status==='paused'?[[{text:'▶️ ادامه',callback_data:`BC:resume:${j.id}`}]]:[]),...(['running','paused'].includes(j.status)?[[{text:'لغو ادامهٔ ارسال',callback_data:`BC:cancel:${j.id}`}]]:[]) ] });
const ownerPrivate = ctx => isOwner(ctx)&&ctx.chat?.type==='private';
export async function broadcastCommand(ctx) {
  if(!ownerPrivate(ctx)) return;
  await resetCollection(ctx.env,ctx.from.id);
  await ctx.env.DB.prepare(`INSERT INTO telegram_broadcast_sessions (owner_id,expires_at,mode) VALUES (?,?,'auto') ON CONFLICT(owner_id) DO UPDATE SET expires_at=excluded.expires_at,mode='auto'`).bind(String(ctx.from.id),Date.now()+30*60*1000).run();
  await ctx.reply('📣 ارسال همگانی برای کاربران ربات\n\nمتن خودتان را همین‌جا بفرستید، یا پست کانال را فوروارد کنید و یا لینک پست را بفرستید. ربات باید ادمین کانالِ منبع باشد.\n\nاگر فقط می‌خواهید یک لینک را به‌صورت متن ارسال کنید، دکمهٔ «متن مستقیم» را بزنید. می‌توانید تا سه پیام را یکی‌یکی بفرستید. بعد از هر پیام، دریافت آن تأیید می‌شود. هر کاربر پیام‌ها را به‌ترتیب دریافت می‌کند. فوروارد آلبوم چندتایی پشتیبانی نمی‌شود.\n\nاول پیش‌نمایش را فقط خودتان می‌بینید؛ ارسال همگانی فقط با تأیید نهایی شروع می‌شود. برای انصراف: /broadcast_cancel',{
    reply_markup:{inline_keyboard:[[{text:'✍️ متن مستقیم',callback_data:'BC:mode:text'},{text:'↪️ فوروارد کانال',callback_data:'BC:mode:forward'}]]},
  });
}
export async function broadcastStatus(ctx) {
  if(!ownerPrivate(ctx)) return;
  const j=await latestBroadcast(ctx.env,ctx.from.id);
  await ctx.reply(j?report(j):'هنوز ارسال همگانی‌ای ثبت نشده است.',j?{reply_markup:buttons(j)}:{});
}
export async function broadcastCancel(ctx) {
  if(!ownerPrivate(ctx)) return;
  await resetCollection(ctx.env,ctx.from.id);
  await ctx.reply('جمع‌آوری پیام‌ها لغو شد. برای توقف یک ارسالِ شروع‌شده، از /broadcast_status و دکمهٔ توقف استفاده کنید.');
}
export async function broadcastInput(ctx,next) {
  if(!ownerPrivate(ctx) || !ctx.message || ctx.message.text?.startsWith('/')) return next();
  await ensureBroadcastSchema(ctx.env);
  const session=await ctx.env.DB.prepare('SELECT expires_at,mode,draft_id FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(ctx.from.id)).first();
  if(!session || session.expires_at<Date.now()) return next();
  if(session.draft_id) {
    const collecting=await getBroadcast(ctx.env,session.draft_id);
    if(!collecting || collecting.status!=='draft') return ctx.reply('انتخاب این مجموعه بسته شده است. برای مجموعهٔ جدید: /broadcast');
    if(messageCount(collecting)>=MAX_MESSAGES) return ctx.reply('سه پیام دریافت شده است. تأیید نهایی را بزنید یا با /broadcast_cancel این مجموعه را لغو کنید.');
  }
  const m=ctx.message, origin=m.forward_origin;
  const mode=session.mode||'auto';
  let source=mode!=='text' && origin?.type==='channel' ? {from_chat_id:origin.chat.id,message_id:origin.message_id}
    :mode!=='text'?parsePostLink(m.text):null;
  const direct=!source && mode!=='forward' && typeof m.text==='string';
  if(!source && !direct) return ctx.reply(mode==='forward'?'لینک پست کانال یا فوروارد اصلی آن را بفرستید. برای خروج: /broadcast_cancel':'متن خودتان یا فوروارد/لینک پست کانال را بفرستید. برای خروج: /broadcast_cancel');
  if(m.media_group_id) return ctx.reply('این پیام جزو آلبوم است. این مسیر فعلاً یک پست تکی را ارسال می‌کند؛ یک پست مستقل بفرستید.');
  let forwarding=false;
  try {
    if(direct) {
      source=textPayload(m);
      // Use the identical raw delivery path: menu link rewrites must not change a preview.
      const preview=await deliverBroadcast(ctx.env,{kind:'text',payload:JSON.stringify(source)},String(ctx.chat.id));
      if(!preview.ok) throw new Error('Preview rejected');
    } else {
      const me=await ctx.api.getMe();
      const chat=await ctx.api.getChat(source.from_chat_id);
      if(chat.type!=='channel') return ctx.reply('منبع باید یک کانال تلگرام باشد.');
      const access=await ctx.api.getChatMember(chat.id,me.id);
      if(!['administrator','creator'].includes(access.status)) return ctx.reply('ابتدا ربات را در کانالِ منبع ادمین کنید.');
      if(chat.has_protected_content || m.has_protected_content) return ctx.reply('فوروارد در این کانال محدود شده است. پیش از ارسال باید محدودیت محتوای کانال برداشته شود.');
      source.from_chat_id=chat.id;
      forwarding=true;
      await ctx.api.forwardMessage(ctx.chat.id,source.from_chat_id,source.message_id);
    }
  } catch (error) {
    if(forwarding) {
      const rule=await chatRestriction(ctx,error);
      if(rule) {
        const guide=rule==='voice'?voiceGuide:rule==='source'?sourceGuide:conditionalGuide;
        return ctx.reply(guide+'\n\nپیش‌نمایش ارسال نشد و هیچ ارسال همگانی شروع نشده است.');
      }
    }
    return ctx.reply(direct?'پیش‌نمایش متن ارسال نشد. متن و قالب‌بندی آن را بررسی کنید؛ هیچ ارسال همگانی شروع نشده است.':'پیش‌نمایش ارسال نشد. لینک و دسترسی ربات به پست را بررسی کنید. هیچ ارسال همگانی شروع نشده است.');
  }
  let j;
  try { j=await collectMessage(ctx.env,ctx.from.id,source,ctx.message.message_id); }
  catch { return ctx.reply('پیام در مجموعه ثبت نشد؛ ممکن است انتخاب بسته شده باشد یا سه پیام قبلاً دریافت شده باشند. وضعیت: /broadcast_status'); }
  const count=await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM user_state WHERE blocked_at IS NULL AND CAST(telegram_user_id AS INTEGER)>0').first();

  const n=messageCount(j);
  const sequence=messagesFor(j).map((m,i)=>`${i+1}. ${m.kind==='text'?'متن مستقیم':'فوروارد کانال'}`).join('\n');
  await ctx.reply(`✅ ${n} پیام از حداکثر ${MAX_MESSAGES} پیام دریافت شد.\n\nترتیب ارسال برای هر کاربر:\n${sequence}\n\nحدود ${count?.n||0} کاربر ربات در فهرست‌اند؛ عضویت کانال هنگام ارسال بررسی می‌شود.\n\n${n<MAX_MESSAGES?'می‌توانید پیام بعدی را بفرستید، یا اگر مجموعه کامل است تأیید نهایی را بزنید.':'هر سه پیام آماده‌اند؛ برای شروع، تأیید نهایی را بزنید.'}\nتا پیش از تأیید نهایی هیچ ارسال همگانی‌ای انجام نمی‌شود.`,{reply_markup:buttons(j)});
}
export async function broadcastCallback(ctx,next) {
  const data=ctx.callbackQuery?.data;
  if(!data?.startsWith('BC:')) return next();
  if(!ownerPrivate(ctx)) return ctx.answerCallbackQuery({text:'دسترسی ندارید.'});
  const [,action,id,revision]=data.split(':');
  if(action==='mode' && ['text','forward'].includes(id)) {
    await ensureBroadcastSchema(ctx.env);
    await ctx.env.DB.prepare(`INSERT INTO telegram_broadcast_sessions (owner_id,expires_at,mode) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET expires_at=excluded.expires_at,mode=excluded.mode`).bind(String(ctx.from.id),Date.now()+30*60*1000,id).run();
    await ctx.answerCallbackQuery();
    return ctx.reply(id==='text'?'✍️ متن پیام را بنویسید. لینک‌های داخل متن هم عیناً به‌صورت متن ارسال می‌شوند. پس از پیش‌نمایش، تأیید نهایی می‌گیریم.':'↪️ لینک پست کانال یا فوروارد اصلی آن را بفرستید. پس از پیش‌نمایش، تأیید نهایی می‌گیریم.');
  }
  let j=await getBroadcast(ctx.env,id);
  if(!j || j.owner_id!==String(ctx.from.id)) return ctx.answerCallbackQuery({text:'این ارسال متعلق به شما نیست.'});
  await ctx.answerCallbackQuery();
  if(action==='send') {
    const expected=Number(revision||1);
    if(j.status==='draft' && expected!==messageCount(j)) return ctx.reply('بعد از این پیش‌نمایش، پیام دیگری اضافه شده است. مجموعهٔ به‌روز را بررسی و دوباره تأیید کنید.',{reply_markup:buttons(j)});
    const result=await confirmBroadcast(ctx.env,id,ctx.from.id,expected);j=result.job;
    if(!result.started) return ctx.reply(j.status==='draft'?'یک ارسال دیگر در جریان یا متوقف است. ابتدا آن را تمام یا لغو کنید.':'این درخواست قبلاً ثبت شده است.\n'+report(j),{reply_markup:buttons(j)});
    await ctx.env.DB.prepare('DELETE FROM telegram_broadcast_sessions WHERE owner_id=? AND draft_id=?').bind(String(ctx.from.id),id).run();
    await ctx.editMessageReplyMarkup({reply_markup:buttons(j)}).catch(()=>{});
    await ctx.reply('✅ تأیید ثبت شد؛ ارسال مجموعه به‌ترتیب برای هر کاربر شروع می‌شود. گزارش و توقف: /broadcast_status');
    const start = async () => {
      // Start one recipient immediately; dispatch still runs if that request fails.
      const [launch] = await Promise.allSettled([dispatchWorkflow(ctx.env,'telegram-broadcast-fast.yml'),drainBroadcast(ctx.env,{limit:1,requestLimit:1})]);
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
    if(action==='resume' && j.status==='running') await dispatchWorkflow(ctx.env,'telegram-broadcast-fast.yml');
  }
  await ctx.reply(report(j)+(action==='pause'?'\nممکن است درخواست‌های در حال ارسال تکمیل شوند؛ هر فوروارد گروهی می‌تواند شامل هر سه پیام باشد.':''),{reply_markup:buttons(j)});
}
