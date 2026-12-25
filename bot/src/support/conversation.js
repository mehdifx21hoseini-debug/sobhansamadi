import {privateLicenseRedirect} from './servicePolicy.js';
import { OWNER_ID } from '../owner.js';
import { bareSupport } from './entry.js';
import {followupManagers,followupResponders,policy} from './followup.js';
import {supportCardParts,supportReplyKeyboard} from './cards.js';
import {ensureSupportRoutes,rememberSupportRoute,waitSupportSlot} from './routes.js';
import {ensureFollowupSchema,noticeBlock} from './followup.js';
import {createSupportTicket} from '../db.js';
import {ensureCrmSchema} from '../crm/schema.js';
import {memberFetch} from '../channelMembership.js';
import {EXECUTION} from '../broadcast/adapter.js';
import {completeSupportCase,deliveredSupportReply,answeredSupportKeyboard,answeredText,responderLabel} from './completion.js';

const esc=s=>String(s||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const stamp=()=>new Date().toISOString();
const nonce=()=>crypto.randomUUID().replaceAll('-','').slice(0,12);
async function api(env,method,payload,notice=null){
  if(!await waitSupportSlot(env,payload.chat_id))return{ok:false,error_code:429};
  if(notice){
    const blocked=await noticeBlock(env,notice);
    if(blocked)return {blocked};
  }
  const r=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify(payload)});
  return r.json();
}
async function ticket(env,id){
  return await env.DB.prepare('SELECT * FROM crm_support_tickets WHERE ticket_id=?').bind(id).first()
    || await env.DB.prepare('SELECT * FROM support_tickets WHERE ticket_id=?').bind(id).first();
}

// Only new event-driven notices are eligible. Old 'pending' jobs and historic
// open tickets are intentionally never replayed, even after a worker restart.
const retryWindow=30*60000;
const closed=/^(closed|resolved|answered|done|completed|بسته|حل شده|حل‌شده|پاسخ داده شد|بسته شده)$/i;
function eligible(t,p,now){
  return !!t && !bareSupport(t.message) && !closed.test(String(t.status||'').trim()) &&
    Date.parse(t.created_at)>=Math.max(Date.parse(p.since),now-retryWindow);
}

export async function enqueueSupportNotice(env,ticketId,source={}){
  const p=await policy(env);
  if(!p?.enabled)return false;
  await ensureSupportRoutes(env);
  const t=await ticket(env,ticketId);
  if(!eligible(t,p,Date.now()))return false;
  for(const m of await followupManagers(env))await env.DB.prepare(`INSERT OR IGNORE INTO support_notice_jobs
    (ticket_id,recipient_id,created_at,source_chat_id,source_message_id,media,state) VALUES(?,?,?,?,?,?,'fresh')`)
    .bind(ticketId,m.id,t.created_at,source.chat_id?String(source.chat_id):null,source.message_id||null,source.media?1:0).run();
  return true;
}

export async function notifySupportTicket(ctx,ticketId){
  try{
    const msg=ctx.message||{};
    if(!await enqueueSupportNotice(ctx.env,ticketId,{chat_id:ctx.chat?.id,message_id:msg.message_id,
      media:!!(msg.photo||msg.document||msg.video||msg.audio||msg.voice)}))return;
    const task=drainSupportNotices(ctx.env).catch(()=>console.error('Support notice delivery deferred'));
    const execution=ctx.update?.[EXECUTION];
    if(execution?.waitUntil)execution.waitUntil(task);else await task;
  }catch{console.error('Support notice enqueue deferred');}
}

export async function drainSupportNotices(env,now=Date.now()){
  // Reading policy first keeps disabled installations inert.
  const p=await policy(env);
  if(!p?.enabled)return{attempted:0,sent:0};
  await ensureSupportRoutes(env);await ensureCrmSchema(env);await ensureFollowupSchema(env);
  const managers=await followupManagers(env),allowed=new Set(managers.map(m=>m.id));
  const responders=new Set((await followupResponders(env)).map(m=>m.id));
  const {results}=await env.DB.prepare(`SELECT * FROM support_notice_jobs WHERE state='fresh'
    AND created_at>=? AND recipient_id IN (SELECT value FROM json_each(?))
    AND lease_until<=? ORDER BY created_at,ticket_id,(recipient_id=?) DESC,recipient_id LIMIT 5`)
    .bind(new Date(Math.max(Date.parse(p.since),now-retryWindow)).toISOString(),JSON.stringify([...allowed]),now,OWNER_ID).all();
  let attempted=0,sent=0;
  for(const job of results||[]){
    if(!allowed.has(job.recipient_id))continue;
    const lease=await env.DB.prepare(`UPDATE support_notice_jobs SET state='sending',lease_until=?
      WHERE ticket_id=? AND recipient_id=? AND state='fresh' AND lease_until<=? RETURNING ticket_id`)
      .bind(now+120000,job.ticket_id,job.recipient_id,now).first();
    if(!lease)continue;
    attempted++;
    const t=await ticket(env,job.ticket_id);
    if(!eligible(t,p,now)){await env.DB.prepare("UPDATE support_notice_jobs SET state='missing' WHERE ticket_id=? AND recipient_id=?")
      .bind(job.ticket_id,job.recipient_id).run();continue;}
    const key=nonce();let out;
    const canReply=responders.has(job.recipient_id);
    const parts=await supportCardParts(t,{canReply});
    try{
      if(job.media){
        const media=await api(env,'copyMessage',{chat_id:job.recipient_id,from_chat_id:job.source_chat_id,
          message_id:job.source_message_id,caption:'فایل پیوست سؤال دانشجو',protect_content:true},t);
        if(media.blocked)out=media;
        if(media.ok && media.result?.message_id)await rememberSupportRoute(env,job.recipient_id,media.result.message_id,'manager',t.telegram_user_id,t.ticket_id,t.created_at,key);
      }
      for(let i=0;!out?.blocked && i<parts.length;i++){
        out=await api(env,'sendMessage',{chat_id:job.recipient_id,protect_content:true,text:parts[i],
          ...(canReply && i===parts.length-1?{reply_markup:supportReplyKeyboard(key)}:{})},t);
        if(!out.ok || !out.result?.message_id)break;
        await rememberSupportRoute(env,job.recipient_id,out.result.message_id,'manager',t.telegram_user_id,t.ticket_id,t.created_at,key);
      }
    }catch{
      // A timeout may have delivered the message. Never blindly duplicate it.
      await env.DB.prepare("UPDATE support_notice_jobs SET state='uncertain' WHERE ticket_id=? AND recipient_id=?")
        .bind(job.ticket_id,job.recipient_id).run();continue;
    }
    if(out.blocked){
      // Keep unconfirmed work retryable. A successful conversation reply
      // retires only this notification, not the underlying ticket.
      const wait=out.blocked==='sending';
      await env.DB.prepare("UPDATE support_notice_jobs SET state=?,lease_until=? WHERE ticket_id=? AND recipient_id=? AND state='sending'")
        .bind(wait?'fresh':'superseded',wait?now+15000:0,job.ticket_id,job.recipient_id).run();
      continue;
    }
    if(!out.ok || !out.result?.message_id){
      await env.DB.prepare("UPDATE support_notice_jobs SET state='fresh',lease_until=? WHERE ticket_id=? AND recipient_id=?")
        .bind(now+Math.max(5,Number(out.parameters?.retry_after)||5)*1000,job.ticket_id,job.recipient_id).run();continue;
    }
    await env.DB.prepare("UPDATE support_notice_jobs SET state='delivered',message_id=?,nonce=?,delivered_at=? WHERE ticket_id=? AND recipient_id=?")
      .bind(out.result.message_id,key,stamp(),job.ticket_id,job.recipient_id).run();sent++;
  }
  return{attempted,sent};
}

async function routeForMessage(env,recipient,message){
  return env.DB.prepare('SELECT * FROM support_message_routes WHERE recipient_id=? AND message_id=?')
    .bind(String(recipient),message).first();
}

export async function supportConversationCallback(ctx){
  const data=ctx.callbackQuery?.data||'',manager=String(ctx.from?.id||''),message=ctx.callbackQuery?.message;
  if(ctx.from?.is_bot || ctx.chat?.type!=='private' || String(ctx.chat.id)!==manager || String(message?.chat?.id)!==manager)
    return ctx.answerCallbackQuery({text:'این دکمه مخصوص همین گفت‌وگوی خصوصی است.',show_alert:true});
  await ensureSupportRoutes(ctx.env);
  const route=await routeForMessage(ctx.env,manager,message.message_id);
  const kind=/^SUP(?:REPLY|ANSWERED):/.test(data)?'manager':'student';
  if(!route || route.kind!==kind || route.nonce!==data.split(':')[1] ||
    (kind==='manager' && !(await followupResponders(ctx.env)).some(m=>m.id===manager)) ||
    (kind==='student' && route.user_id!==manager))
    return ctx.answerCallbackQuery({text:'این دکمه برای این حساب معتبر نیست.',show_alert:true});
  if(kind==='manager'){
    const delivered=await deliveredSupportReply(ctx.env,route.ticket_id);
    if(delivered){
      await ctx.answerCallbackQuery({text:answeredText(delivered.manager_label)+'\nپاسخ این پرونده قبلاً ارسال شده است.',show_alert:true});
      await ctx.editMessageReplyMarkup({reply_markup:answeredSupportKeyboard(route.nonce,delivered.manager_label)}).catch(()=>{});
      return;
    }
    if(data.startsWith('SUPANSWERED:'))return ctx.answerCallbackQuery({text:'هنوز ارسال موفق پاسخ برای این پرونده ثبت نشده است.',show_alert:true});
  }
  if(data.startsWith('SUPDONE:') || data.startsWith('SUPMORE:')){
    const resolved=data.startsWith('SUPDONE:');
    await ctx.env.DB.prepare(`INSERT INTO support_resolution_feedback(user_id,ticket_id,resolved,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(user_id,ticket_id) DO UPDATE SET resolved=excluded.resolved,updated_at=excluded.updated_at`)
      .bind(manager,route.ticket_id,resolved?1:0,stamp()).run();
    if(resolved){
      await ctx.env.DB.prepare("UPDATE crm_support_tickets SET status='حل شده',updated_at=? WHERE ticket_id=? AND telegram_user_id=?")
        .bind(stamp(),route.ticket_id,manager).run();
      await ctx.env.DB.prepare("UPDATE support_tickets SET status='حل شده' WHERE ticket_id=? AND telegram_user_id=?")
        .bind(route.ticket_id,manager).run();
      await ctx.answerCallbackQuery({text:'خوشحالیم که مشکلتان برطرف شد.'});
      await ctx.editMessageReplyMarkup({reply_markup:{inline_keyboard:[
        [{text:'✍️ پاسخ به پشتیبانی',callback_data:'SUPUSER:'+route.nonce}],
      ]}}).catch(()=>{});return;
    }
    const newTicket=await createSupportTicket(ctx.env,{ticket_id:'TCK-SUP-'+manager+'-'+message.message_id,
      telegram_user_id:manager,telegram_username:ctx.from.username,first_name:ctx.from.first_name,
      message:'دانشجو اعلام کرده مشکل هنوز حل نشده است؛ پیگیری پاسخ قبلی '+route.ticket_id});
    await notifySupportTicket(ctx,newTicket);
    await ctx.answerCallbackQuery({text:'برای پیگیری مجدد به پشتیبانی اطلاع داده شد.'});
  }else await ctx.answerCallbackQuery();
  const prompt=await ctx.reply(kind==='manager'
    ? 'پاسخ خود را بنویسید یا فایل بفرستید؛ پاسخ شما مستقیماً برای همین دانشجو ارسال می‌شود.'
    : 'پیام خود را برای پشتیبانی بنویسید یا فایل بفرستید.',{reply_markup:{force_reply:true,selective:true}});
  await rememberSupportRoute(ctx.env,manager,prompt.message_id,kind,route.user_id,route.ticket_id,route.cutoff_at);
}

async function relayManager(ctx,route){
  const env=ctx.env,manager=String(ctx.from.id),key=manager+':'+ctx.message.message_id;
  const started=await env.DB.prepare(`INSERT OR IGNORE INTO support_relay_jobs
    (source_key,ticket_id,user_id,manager_id,state,created_at) VALUES(?,?,?,?,'sending',?) RETURNING source_key`)
    .bind(key,route.ticket_id,route.user_id,manager,stamp()).first();
  if(!started){
    const saved=await env.DB.prepare('SELECT state FROM support_relay_jobs WHERE source_key=?').bind(key).first();
    return ctx.reply(saved?.state==='delivered'?'این پاسخ قبلاً ارسال شده است.':'این ارسال قبلاً پردازش شده؛ وضعیت تحویل را بررسی کنید.');
  }
  await ensureCrmSchema(env);await ensureFollowupSchema(env);
  const claim=await env.DB.prepare(`INSERT INTO support_case_claims(user_id,manager_id,until_ms) VALUES(?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET manager_id=excluded.manager_id,until_ms=excluded.until_ms
    WHERE support_case_claims.until_ms<=? RETURNING manager_id`).bind(route.user_id,manager,Date.now()+120000,Date.now()).first();
  const answered=await deliveredSupportReply(env,route.ticket_id);
  if(!claim || answered){
    await env.DB.prepare("UPDATE support_relay_jobs SET state='handled' WHERE source_key=?").bind(key).run();
    if(claim)await env.DB.prepare('DELETE FROM support_case_claims WHERE user_id=? AND manager_id=?').bind(route.user_id,manager).run();
    if(answered)return ctx.reply(answeredText(answered.manager_label)+'\nپاسخ دوباره لازم نیست.');
    return ctx.reply('این درخواست در حال پاسخ‌گویی است یا قبلاً پاسخ داده شده؛ برای پیام جدید دانشجو، از اعلان جدید استفاده کنید.');
  }
  const text=ctx.message.text||ctx.message.caption||'[پاسخ شامل فایل یا رسانه]';
  const recorded=await env.DB.prepare(`INSERT INTO crm_ticket_messages(ticket_id,direction,message,admin_name,created_at)
    VALUES(?,'out',?,?,?)`).bind(route.ticket_id,text,manager,stamp()).run();
  const messageId=recorded.meta.last_row_id;
  await env.DB.prepare(`INSERT INTO support_reply_delivery(message_id,ticket_id,telegram_user_id,status,created_at)
    VALUES(?,?,?,'pending',?)`).bind(messageId,route.ticket_id,route.user_id,stamp()).run();
  const studentKey=nonce();let out;
  try{out=await api(env,'copyMessage',{chat_id:route.user_id,from_chat_id:manager,message_id:ctx.message.message_id,
    reply_markup:{inline_keyboard:[[{text:'✍️ پاسخ به پشتیبانی',callback_data:'SUPUSER:'+studentKey}],
      [{text:'✅ حل شد',callback_data:'SUPDONE:'+studentKey},{text:'نیاز به پیگیری دارم',callback_data:'SUPMORE:'+studentKey}]]}});
  }catch{
    await env.DB.prepare("UPDATE support_relay_jobs SET state='uncertain',crm_message_id=? WHERE source_key=?").bind(messageId,key).run();
    return ctx.reply('نتیجهٔ ارسال مشخص نیست؛ قبل از ارسال دوباره، تحویل پیام را بررسی کنید.');
  }
  const delivered=out.ok && Number.isSafeInteger(out.result?.message_id);
  // Persist the sender snapshot and confirmed delivery in the same transaction.
  const status=delivered?'delivered':'failed';
  await env.DB.batch([
    env.DB.prepare('UPDATE support_reply_delivery SET status=?,delivered_at=? WHERE message_id=?')
      .bind(status,delivered?stamp():null,messageId),
    env.DB.prepare('UPDATE support_relay_jobs SET state=?,crm_message_id=?,telegram_message_id=?,manager_label=? WHERE source_key=?')
      .bind(status,messageId,delivered?out.result.message_id:null,delivered?responderLabel(ctx.from):null,key),
  ]);
  if(!delivered){
    await env.DB.prepare('DELETE FROM support_case_claims WHERE user_id=? AND manager_id=?').bind(route.user_id,manager).run();
    return ctx.reply('پاسخ ارسال نشد؛ ممکن است کاربر ربات را مسدود کرده یا عضویت کانال تأیید نشده باشد. پس از رفع مشکل، پاسخ را دوباره بفرستید.');
  }
  await rememberSupportRoute(env,route.user_id,out.result.message_id,'student',route.user_id,route.ticket_id,route.cutoff_at,studentKey);
  await env.DB.prepare('DELETE FROM support_case_claims WHERE user_id=? AND manager_id=?').bind(route.user_id,manager).run();
  await completeSupportCase(ctx,route.ticket_id);
  return ctx.reply('✅ پاسخ برای دانشجو ارسال شد.');
}

export function supportConversationMiddleware(){
  return async(ctx,next)=>{
    const msg=ctx.message,id=String(ctx.from?.id||'');
    if(ctx.chat?.type!=='private' || String(ctx.chat.id)!==id || ctx.from?.is_bot || !msg?.reply_to_message?.message_id)return next();
    await ensureSupportRoutes(ctx.env);
    const route=await routeForMessage(ctx.env,id,msg.reply_to_message.message_id);
    if(!route)return next();
    if(route.kind==='manager'){
      if(!(await followupResponders(ctx.env)).some(m=>m.id===id)){
        await ctx.reply('این حساب دسترسی پاسخ‌گویی به گزارش پشتیبانی را ندارد.');return;
      }
      return relayManager(ctx,route);
    }
    if(route.user_id!==id)return;
    const redirect=privateLicenseRedirect(msg.text||msg.caption||'');
    if(redirect)return ctx.reply(redirect,{reply_markup:{inline_keyboard:[[{text:'پشتیبانی لایسنس',url:'https://t.me/samadiforex'}]]}});
    // Telegram's message ID provides a stable idempotency key across retries.
    const ticketId=await createSupportTicket(ctx.env,{ticket_id:'TCK-SUP-'+id+'-'+msg.message_id,
      telegram_user_id:id,telegram_username:ctx.from.username,first_name:ctx.from.first_name,last_name:ctx.from.last_name,
      message:msg.text||msg.caption||'[پیام دانشجو شامل فایل یا رسانه]'});
    await notifySupportTicket(ctx,ticketId);
    await ctx.reply('✅ پیام شما برای پشتیبانی ثبت شد.');
  };
}

// Append only to the same user's recent, unanswered case. A delivered card
// keeps its original reply nonce. A closed or in-flight case is never reopened.
export async function extendSupportCase(ctx,id,detail){
  const {env}=ctx, user=String(ctx.from.id);
  if(!id || ctx.chat?.type!=='private'||String(ctx.chat.id)!==user || !detail.trim())return false;
  const t=await ticket(env,id);
  if(!t || String(t.telegram_user_id)!==user || t.status!=='باز' ||
      Date.parse(t.created_at)<Date.now()-retryWindow || await noticeBlock(env,t))return false;
  const recipients=new Set((await followupManagers(env)).map(m=>m.id));
  const responders=new Set((await followupResponders(env)).map(m=>m.id));
  const {results}=await env.DB.prepare(`SELECT n.recipient_id,n.message_id,n.nonce FROM support_notice_jobs n
    JOIN support_message_routes r ON r.recipient_id=n.recipient_id AND r.message_id=n.message_id
      AND r.ticket_id=n.ticket_id AND r.nonce=n.nonce
    WHERE n.ticket_id=? AND n.state='delivered' AND r.kind='manager' AND r.user_id=?`).bind(id,user).all();
  const cards=results.filter(c=>recipients.has(c.recipient_id));
  if(!cards.length)return false;
  const appended='\n\nتوضیح تکمیلی کاربر\n'+detail;
  if(t.message===detail || t.message.endsWith(appended))return true;
  if((t.message+appended).length>3000)return false;
  const updated=await env.DB.prepare(`UPDATE crm_support_tickets SET message=message||?,updated_at=?
    WHERE ticket_id=? AND telegram_user_id=? AND message=? AND status='باز'
    AND NOT EXISTS (SELECT 1 FROM support_reply_delivery WHERE ticket_id=? AND status IN ('pending','delivered'))
    RETURNING message`).bind(appended,stamp(),id,user,t.message,id).first();
  if(!updated)return false;
  await env.DB.prepare("UPDATE support_tickets SET message=? WHERE ticket_id=? AND telegram_user_id=? AND message=?")
    .bind(updated.message,id,user,t.message).run();
  const edits=await Promise.allSettled(cards.map(async card=>{
    const canReply=responders.has(card.recipient_id);
    const [text]=await supportCardParts({...t,message:updated.message},{canReply});
    const result=await api(env,'editMessageText',{chat_id:card.recipient_id,message_id:card.message_id,
      text,...(canReply?{reply_markup:supportReplyKeyboard(card.nonce)}:{})},t);
    return !!result.ok || /message is not modified/i.test(result.description||'');
  }));
  return edits.some(r=>r.status==='fulfilled' && r.value);
}
