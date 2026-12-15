import { OWNER_ID, OWNER_IDS } from '../owner.js';
import { defineSchema } from '../schemaGate.js';
import { readConfig, writeConfig } from '../content/channel.js';
import { ensureCrmSchema } from '../crm/schema.js';
import { memberFetch } from '../channelMembership.js';

export const FOLLOWUP_KEY = 'support_followup_v1';
export const FOLLOWUP_CRON = '2-59/5 * * * *';
export const FIRST_WAIT_MS = 15 * 60000;
export const REPEAT_MS = 2 * 3600000;
const LEASE_MS = 90000;
const DDL = [
  `CREATE TABLE IF NOT EXISTS support_followup_users (
    telegram_user_id TEXT PRIMARY KEY, acknowledged_through TEXT,
    last_notified_at TEXT, nonce TEXT, cutoff_at TEXT, message_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS support_reply_delivery (
    message_id INTEGER PRIMARY KEY, ticket_id TEXT NOT NULL, telegram_user_id TEXT,
    status TEXT NOT NULL, created_at TEXT NOT NULL, delivered_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_support_reply_delivery_ticket
    ON support_reply_delivery(ticket_id, status, delivered_at)`,
  `CREATE TABLE IF NOT EXISTS support_followup_lock (
    id INTEGER PRIMARY KEY CHECK(id=1), token TEXT, until_ms INTEGER NOT NULL)`,
];
export const ensureFollowupSchema = defineSchema('support_followup', DDL, async env => {
  for (const sql of DDL) await env.DB.prepare(sql).run();
});
const iso = ms => new Date(ms).toISOString();
const esc = value => String(value || '').replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const authorizedRecipient = () => /^[1-9]\d*$/.test(OWNER_ID) && OWNER_IDS.includes(OWNER_ID);

async function callTelegram(env, method, body) {
  const response = await memberFetch(env, 'https://api.telegram.org/bot' + env.BOT_TOKEN + '/' + method, {
    method: 'POST', headers: {'Content-Type':'application/json'},
    signal: AbortSignal.timeout(10000), body: JSON.stringify(body),
  });
  const result = await response.json();
  return result;
}

async function policy(env) {
  const raw = await readConfig(env, FOLLOWUP_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return p.enabled && p.recipient === OWNER_ID && authorizedRecipient() &&
      Number.isFinite(Date.parse(p.since)) ? p : null;
  } catch { return null; }
}

// Both stores are read: a failed CRM mirror must never lose a referral.
// A successful Telegram API result is required; merely saving an outbound
// CRM message, assigning a staff member or an AI answer does not count.
const CANDIDATES = `WITH tickets AS (
  SELECT ticket_id, telegram_user_id, telegram_username, first_name, last_name,
    status, created_at FROM crm_support_tickets
  UNION ALL
  SELECT s.ticket_id, s.telegram_user_id, s.telegram_username, s.first_name, s.last_name,
    s.status, s.created_at FROM support_tickets s
    WHERE NOT EXISTS (SELECT 1 FROM crm_support_tickets c WHERE c.ticket_id=s.ticket_id)
), pending AS (
  SELECT t.* FROM tickets t
  LEFT JOIN support_followup_users f ON f.telegram_user_id=t.telegram_user_id
  WHERE julianday(t.created_at)>=julianday(?) AND julianday(t.created_at)<=julianday(?)
    AND t.telegram_user_id GLOB '[1-9]*' AND t.telegram_user_id NOT GLOB '*[^0-9]*'
    AND lower(trim(coalesce(t.status,''))) NOT IN
      ('closed','resolved','answered','done','completed','بسته','حل شده','حل‌شده','پاسخ داده شد','بسته شده')
    AND (f.acknowledged_through IS NULL OR julianday(t.created_at)>julianday(f.acknowledged_through))
    AND NOT EXISTS (SELECT 1 FROM support_reply_delivery d WHERE d.ticket_id=t.ticket_id
      AND d.status='delivered' AND julianday(d.delivered_at)>=julianday(t.created_at))
)
SELECT p.telegram_user_id, max(p.telegram_username) AS username,
  max(p.first_name) AS first_name, max(p.last_name) AS last_name,
  count(*) AS ticket_count, min(p.created_at) AS first_at, max(p.created_at) AS cutoff_at,
  min(p.ticket_id) AS ticket_id, f.last_notified_at
FROM pending p LEFT JOIN support_followup_users f ON f.telegram_user_id=p.telegram_user_id
GROUP BY p.telegram_user_id
HAVING julianday(min(p.created_at))<=julianday(?) AND
  (f.last_notified_at IS NULL OR julianday(f.last_notified_at)<=julianday(?))
ORDER BY min(p.created_at), p.telegram_user_id LIMIT ?`;

async function candidates(env, p, now, limit=5) {
  return (await env.DB.prepare(CANDIDATES)
    .bind(p.since, iso(now), iso(now-FIRST_WAIT_MS), iso(now-REPEAT_MS), limit).all()).results || [];
}

export function alertPayload(row, nonce, now) {
  const id = String(row.telegram_user_id);
  const name = [row.first_name, row.last_name].filter(Boolean).join(' ').slice(0,100) || 'نام ثبت نشده';
  const username = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(row.username || '') ? '@'+row.username : '';
  const waited = Math.max(0, Math.floor((now-Date.parse(row.first_at))/60000));
  return {
    chat_id: OWNER_ID, parse_mode:'HTML',
    text: ['🔔 درخواست پشتیبانی نیازمند پیگیری', '', esc(name), username,
      'شناسه: <code>'+esc(id)+'</code>',
      'تیکت‌های بی‌پاسخ: '+row.ticket_count,
      'زمان انتظار: '+waited+' دقیقه', 'تیکت: <code>'+esc(row.ticket_id)+'</code>', '',
      'پاسخ انسانی تأییدشده‌ای در ربات ثبت نشده است.',
      'اگر در پیوی پاسخ داده‌اید، «پاسخ داده شد» را بزنید.'].filter(Boolean).join('\n'),
    reply_markup:{inline_keyboard:[
      [{text:'👤 گفت‌وگو با کاربر',url:'tg://user?id='+id}],
      [{text:'✅ پاسخ داده شد',callback_data:'SUPACK:'+id+':'+nonce}],
    ]},
  };
}

export async function followupStatus(env, now=Date.now()) {
  const p = await policy(env);
  if (!p) return {ok:true,enabled:false,recipient:OWNER_ID,recipients_count:1};
  await ensureFollowupSchema(env);
  await ensureCrmSchema(env);
  const due = await candidates(env,p,now,10001);
  return {ok:true,enabled:true,recipient:OWNER_ID,recipients_count:1,since:p.since,
    first_wait_minutes:FIRST_WAIT_MS/60000,repeat_hours:REPEAT_MS/3600000,
    check_every_minutes:5,due_users:due.length,activation_message_id:p.activation_message_id || null,
    last_sweep:JSON.parse(await readConfig(env,'support_followup_last_sweep') || 'null')};
}

export async function activateFollowup(env, now=Date.now()) {
  if (!authorizedRecipient()) throw new Error('Support recipient is not an active numeric owner');
  await ensureFollowupSchema(env);
  await ensureCrmSchema(env);
  const current = await policy(env);
  // Telegram itself must confirm that this is the intended private account.
  const chat = await callTelegram(env,'getChat',{chat_id:OWNER_ID});
  if (!chat.ok || String(chat.result?.id)!==OWNER_ID || chat.result?.type!=='private')
    throw new Error('Support recipient verification failed');
  const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const p = current || {enabled:true,recipient:OWNER_ID,since:new Date(date+'T00:00:00+03:30').toISOString()};
  await writeConfig(env,FOLLOWUP_KEY,JSON.stringify(p));
  if (!p.activation_message_id) {
    const sent = await callTelegram(env,'sendMessage',{chat_id:OWNER_ID,text:
      '✅ هشدار درخواست‌های بی‌پاسخ فعال شد.\nاین هشدار فقط برای شما ارسال می‌شود.\nدرخواست‌های امروز به بعد، پس از ۱۵ دقیقه بدون پاسخ تأییدشده بررسی می‌شوند و هر دو ساعت یادآوری دارند.\nاگر در پیوی پاسخ دادید، روی «پاسخ داده شد» بزنید.'});
    if (sent.ok && sent.result?.message_id) {
      p.activation_message_id=sent.result.message_id;
      await writeConfig(env,FOLLOWUP_KEY,JSON.stringify(p));
    }
  }
  return {...await followupStatus(env,now),recipient_username:chat.result.username || null};
}

export async function sweepFollowup(env, now=Date.now()) {
  const p = await policy(env);
  if (!p) return {enabled:false,sent:0};
  await ensureFollowupSchema(env);
  const token=crypto.randomUUID();
  const lease=await env.DB.prepare(`INSERT INTO support_followup_lock(id,token,until_ms) VALUES(1,?,?)
    ON CONFLICT(id) DO UPDATE SET token=excluded.token,until_ms=excluded.until_ms
    WHERE support_followup_lock.until_ms<=? RETURNING token`).bind(token,now+LEASE_MS,now).first();
  if (lease?.token!==token) return {enabled:true,busy:true,sent:0};
  let sent=0,failed=0;
  try {
    await ensureCrmSchema(env);
    const rows=await candidates(env,p,now);
    for (const row of rows) {
      const nonce=crypto.randomUUID().replaceAll('-','').slice(0,12);
      // Persist the exact snapshot before sending. A new ticket arriving while
      // the manager reads this card is never acknowledged by its old button.
      await env.DB.prepare(`INSERT INTO support_followup_users(telegram_user_id,nonce,cutoff_at)
        VALUES(?,?,?) ON CONFLICT(telegram_user_id) DO UPDATE SET nonce=excluded.nonce,cutoff_at=excluded.cutoff_at`)
        .bind(row.telegram_user_id,nonce,row.cutoff_at).run();
      let result;
      try { result=await callTelegram(env,'sendMessage',alertPayload(row,nonce,now)); }
      catch { failed++; break; }
      if (!result?.ok || !result.result?.message_id) {failed++;break;}
      await env.DB.prepare(`UPDATE support_followup_users SET last_notified_at=?,message_id=?
        WHERE telegram_user_id=? AND nonce=?`).bind(iso(now),result.result.message_id,row.telegram_user_id,nonce).run();
      sent++;
    }
    const result={enabled:true,checked_at:iso(now),sent,failed};
    await writeConfig(env,'support_followup_last_sweep',JSON.stringify(result));
    return result;
  } finally {
    await env.DB.prepare('UPDATE support_followup_lock SET until_ms=0 WHERE id=1 AND token=?').bind(token).run();
  }
}

export async function acknowledgeFollowup(ctx) {
  const data=ctx.callbackQuery?.data || '';
  // Checking is narrower than isOwner: the second owner and all groups fail.
  if (String(ctx.from?.id)!==OWNER_ID || !authorizedRecipient() || ctx.chat?.type!=='private' ||
      String(ctx.chat.id)!==OWNER_ID || String(ctx.callbackQuery?.message?.chat?.id)!==OWNER_ID) {
    await ctx.answerCallbackQuery({text:'این دکمه فقط برای مدیر دریافت‌کننده است.',show_alert:true});
    return;
  }
  const match=/^SUPACK:([1-9]\d*):([a-f0-9]{12})$/.exec(data);
  if (!match) return ctx.answerCallbackQuery({text:'دکمه معتبر نیست.'});
  await ensureFollowupSchema(ctx.env);
  const [_,id,nonce]=match;
  const result=await ctx.env.DB.prepare(`UPDATE support_followup_users SET
    acknowledged_through=cutoff_at,nonce=NULL WHERE telegram_user_id=? AND nonce=? AND message_id=?`)
    .bind(id,nonce,ctx.callbackQuery.message.message_id).run();
  if (!result.meta?.changes) return ctx.answerCallbackQuery({text:'این هشدار قبلاً رسیدگی شده یا قدیمی است.'});
  await ctx.answerCallbackQuery({text:'پاسخ دستی شما ثبت شد؛ یادآوری این موارد متوقف شد.'});
  await ctx.editMessageReplyMarkup({reply_markup:{inline_keyboard:[
    [{text:'👤 گفت‌وگو با کاربر',url:'tg://user?id='+id}],
  ]}}).catch(()=>{});
}
