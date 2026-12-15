import { OWNER_ID, OWNER_IDS } from '../owner.js';
import { INVESTOR_ONLY_IDS } from '../studentImport/archiveAccess.js';
import { defineSchema } from '../schemaGate.js';
import { readConfig, writeConfig } from '../content/channel.js';
import { ensureCrmSchema } from '../crm/schema.js';
import { memberFetch } from '../channelMembership.js';
import {rememberSupportRoute,waitSupportSlot} from './routes.js';

export const FOLLOWUP_KEY = 'support_followup_v1';
export const FOLLOWUP_MANAGERS_KEY = 'support_followup_managers_v1';
export const FOLLOWUP_MANAGER_HANDLES = ['samadiforex1','sbhnsmdd'];
export const FOLLOWUP_CRON = '2-59/5 * * * *';
export const FIRST_WAIT_MS = 15 * 60000;
export const REPEAT_MS = 2 * 3600000;
const LEASE_MS = 300000;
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
  `CREATE TABLE IF NOT EXISTS support_followup_deliveries (
    telegram_user_id TEXT NOT NULL, recipient_id TEXT NOT NULL,
    last_notified_at TEXT, nonce TEXT, cutoff_at TEXT, message_id INTEGER,
    PRIMARY KEY(telegram_user_id,recipient_id))`,
  `INSERT OR IGNORE INTO support_followup_deliveries
    (telegram_user_id,recipient_id,last_notified_at,nonce,cutoff_at,message_id)
    SELECT telegram_user_id,'${OWNER_ID}',last_notified_at,nonce,cutoff_at,message_id
    FROM support_followup_users`,
];
export const ensureFollowupSchema = defineSchema('support_followup', DDL, async env => {
  for (const sql of DDL) await env.DB.prepare(sql).run();
});
const iso = ms => new Date(ms).toISOString();
const esc = value => String(value || '').replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const authorizedRecipient = () => /^[1-9]\d*$/.test(OWNER_ID) && OWNER_IDS.includes(OWNER_ID);
const normalizeHandle = value => String(value || '').replace(/^@/,'').toLowerCase();

// This is a separate support-follow-up role. Never broaden OWNER_IDS or grant
// broadcast, Investor exports or other bot administration to these recipients.
export async function followupManagers(env) {
  if (!authorizedRecipient()) return [];
  let extra=[];
  try { extra=JSON.parse(await readConfig(env,FOLLOWUP_MANAGERS_KEY) || '[]'); } catch {}
  const seen=new Set([OWNER_ID]), handles=new Set();
  return [{id:OWNER_ID},...(Array.isArray(extra)?extra:[]).filter(m=>{
    if (!m?.verified_at || !FOLLOWUP_MANAGER_HANDLES.includes(m.username) ||
        !/^[1-9]\d*$/.test(m.id) || seen.has(m.id) || handles.has(m.username)) return false;
    seen.add(m.id);handles.add(m.username);return true;
  })];
}

export async function resolveFollowupManagers(env) {
  const ids=new Set([...OWNER_IDS,...INVESTOR_ONLY_IDS]);
  const sources=[['phone_book','username'],['leads','username'],['support_tickets','telegram_username'],
    ['crm_leads','telegram_username'],['crm_support_tickets','telegram_username']];
  for (const [table,column] of sources) {
    try {
      const {results}=await env.DB.prepare(`SELECT DISTINCT telegram_user_id FROM ${table}
        WHERE lower(ltrim(${column},'@')) IN (?,?) LIMIT 12`).bind(...FOLLOWUP_MANAGER_HANDLES).all();
      for (const row of results || []) if (/^[1-9]\d*$/.test(row.telegram_user_id)) ids.add(String(row.telegram_user_id));
    } catch(err) { if (!/no such table/i.test(String(err?.message))) throw err; }
  }
  const found=new Map();
  // A stale username in CRM can never grant permission: Telegram must confirm
  // the current username on the exact numeric private account before pinning it.
  for (const id of ids) {
    try {
      const out=await callTelegram(env,'getChat',{chat_id:id});
      const chat=out.result,handle=normalizeHandle(chat?.username);
      if (out.ok && String(chat?.id)===id && chat.type==='private' && !chat.is_bot &&
          FOLLOWUP_MANAGER_HANDLES.includes(handle)) found.set(handle,{id,username:handle});
    } catch { /* Unknown or unreachable accounts do not become recipients. */ }
  }
  return FOLLOWUP_MANAGER_HANDLES.map(username=>found.has(username)
    ? {...found.get(username),verified:true} : {username,verified:false});
}

export async function registerFollowupManagers(env, now=Date.now()) {
  await ensureFollowupSchema(env);
  const resolved=await resolveFollowupManagers(env);
  let previous=[];
  try {previous=JSON.parse(await readConfig(env,FOLLOWUP_MANAGERS_KEY)||'[]');}catch{}
  const managers=resolved.filter(m=>m.verified).map(m=>{
    const old=Array.isArray(previous)?previous.find(p=>p.id===m.id && p.username===m.username):null;
    return {id:m.id,username:m.username,verified_at:iso(now),activation_message_id:old?.activation_message_id || null};
  });
  await writeConfig(env,FOLLOWUP_MANAGERS_KEY,JSON.stringify(managers));
  for (const manager of managers) {
    if (manager.activation_message_id) continue;
    try {
      const sent=await callTelegram(env,'sendMessage',{chat_id:manager.id,text:
        '✅ دسترسی پیگیری پشتیبانی شما فعال شد.\nهشدار درخواست‌های بی‌پاسخ فقط برای شما، مدیر اصلی و حساب پشتیبانی تعیین‌شدهٔ دیگر ارسال می‌شود.\nاگر در پیوی پاسخ دادید، روی «پاسخ داده شد» بزنید تا یادآوری همان مورد برای هر سه نفر متوقف شود.'});
      if (sent.ok && sent.result?.message_id) manager.activation_message_id=sent.result.message_id;
    } catch { /* Activation can be retried without duplicating successful sends. */ }
  }
  await writeConfig(env,FOLLOWUP_MANAGERS_KEY,JSON.stringify(managers));
  return {ok:true,recipients:await followupManagers(env),
    unresolved:resolved.filter(m=>!m.verified).map(m=>m.username)};
}

async function callTelegram(env, method, body) {
  if(method==='sendMessage' && !await waitSupportSlot(env,body.chat_id))return{ok:false,error_code:429};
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
  min(p.ticket_id) AS ticket_id
FROM pending p LEFT JOIN support_followup_users f ON f.telegram_user_id=p.telegram_user_id
GROUP BY p.telegram_user_id
HAVING julianday(min(p.created_at))<=julianday(?) AND EXISTS (
  SELECT 1 FROM json_each(?) r WHERE NOT EXISTS (
    SELECT 1 FROM support_followup_deliveries d
    WHERE d.telegram_user_id=p.telegram_user_id AND d.recipient_id=r.value
      AND julianday(d.last_notified_at)>julianday(?)
  )
)
ORDER BY min(p.created_at), p.telegram_user_id LIMIT ?`;

async function candidates(env, p, now, limit=5) {
  const recipients=(await followupManagers(env)).map(m=>m.id);
  return (await env.DB.prepare(CANDIDATES)
    .bind(p.since, iso(now), iso(now-FIRST_WAIT_MS),JSON.stringify(recipients),iso(now-REPEAT_MS),limit).all()).results || [];
}

export function alertPayload(row, nonce, now, recipient=OWNER_ID) {
  const id = String(row.telegram_user_id);
  const name = [row.first_name, row.last_name].filter(Boolean).join(' ').slice(0,100) || 'نام ثبت نشده';
  const username = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(row.username || '') ? '@'+row.username : '';
  const waited = Math.max(0, Math.floor((now-Date.parse(row.first_at))/60000));
  return {
    chat_id: recipient, parse_mode:'HTML',protect_content:true,
    text: ['🔔 درخواست پشتیبانی نیازمند پیگیری', '', esc(name), username,
      'شناسه: <code>'+esc(id)+'</code>',
      'تیکت‌های بی‌پاسخ: '+row.ticket_count,
      'زمان انتظار: '+waited+' دقیقه', 'تیکت: <code>'+esc(row.ticket_id)+'</code>', '',
      'پاسخ انسانی تأییدشده‌ای در ربات ثبت نشده است.',
      'اگر در پیوی پاسخ داده‌اید، «پاسخ داده شد» را بزنید.'].filter(Boolean).join('\n'),
    reply_markup:{inline_keyboard:[
      [{text:'👤 گفت‌وگو با کاربر',url:'tg://user?id='+id}],
      [{text:'✅ پاسخ داده شد',callback_data:'SUPACK:'+id+':'+nonce}],
      [{text:'✍️ پاسخ از طریق ربات',callback_data:'SUPREPLY:'+nonce}],
    ]},
  };
}

export async function followupStatus(env, now=Date.now()) {
  const p = await policy(env);
  const managers=await followupManagers(env);
  const recipients=managers.map(m=>({id:m.id,...(m.username?{username:m.username}:{}),
    ...(m.activation_message_id?{activation_message_id:m.activation_message_id}:{})}));
  if (!p) return {ok:true,enabled:false,recipient:OWNER_ID,recipients_count:recipients.length,recipients};
  await ensureFollowupSchema(env);
  await ensureCrmSchema(env);
  const due = await candidates(env,p,now,10001);
  return {ok:true,enabled:true,recipient:OWNER_ID,recipients_count:recipients.length,recipients,since:p.since,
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
  let sent=0,failed=0,attempts=0;
  try {
    await ensureCrmSchema(env);
    const managers=await followupManagers(env);
    const rows=await candidates(env,p,now);
    users: for (const row of rows) {
      const deliveries=(await env.DB.prepare('SELECT * FROM support_followup_deliveries WHERE telegram_user_id=?')
        .bind(row.telegram_user_id).all()).results || [];
      await env.DB.prepare('INSERT OR IGNORE INTO support_followup_users(telegram_user_id) VALUES(?)')
        .bind(row.telegram_user_id).run();
      for (const manager of managers) {
        const previous=deliveries.find(d=>d.recipient_id===manager.id);
        if (Date.parse(previous?.last_notified_at)>now-REPEAT_MS) continue;
        // Bounded independently of news work. A recipient failure never
        // prevents attempts for the other explicitly authorized recipients.
        if (attempts>=6) break users;
        attempts++;
        const nonce=crypto.randomUUID().replaceAll('-','').slice(0,12);
        await env.DB.prepare(`INSERT INTO support_followup_deliveries
          (telegram_user_id,recipient_id,nonce,cutoff_at) VALUES(?,?,?,?)
          ON CONFLICT(telegram_user_id,recipient_id) DO UPDATE SET nonce=excluded.nonce,cutoff_at=excluded.cutoff_at`)
          .bind(row.telegram_user_id,manager.id,nonce,row.cutoff_at).run();
        // A teammate may have acknowledged while this sweep was running.
        const state=await env.DB.prepare('SELECT acknowledged_through FROM support_followup_users WHERE telegram_user_id=?')
          .bind(row.telegram_user_id).first();
        if (Date.parse(state?.acknowledged_through)>=Date.parse(row.cutoff_at)) continue;
        let result;
        try { result=await callTelegram(env,'sendMessage',alertPayload(row,nonce,now,manager.id)); }
        catch { failed++;continue; }
        if (!result?.ok || !result.result?.message_id) {failed++;continue;}
        await env.DB.prepare(`UPDATE support_followup_deliveries SET last_notified_at=?,message_id=?
          WHERE telegram_user_id=? AND recipient_id=? AND nonce=?`)
          .bind(iso(now),result.result.message_id,row.telegram_user_id,manager.id,nonce).run();
        await rememberSupportRoute(env,manager.id,result.result.message_id,'manager',row.telegram_user_id,row.ticket_id,row.cutoff_at,nonce);
        sent++;
      }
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
  const recipient=String(ctx.from?.id || '');
  // A manager may only use their own card in their own private chat.
  if (!/^[1-9]\d*$/.test(recipient) || ctx.from?.is_bot || ctx.chat?.type!=='private' ||
      String(ctx.chat.id)!==recipient || String(ctx.callbackQuery?.message?.chat?.id)!==recipient ||
      !(await followupManagers(ctx.env)).some(m=>m.id===recipient)) {
    await ctx.answerCallbackQuery({text:'این دکمه فقط برای مدیر دریافت‌کننده است.',show_alert:true});
    return;
  }
  const match=/^SUPACK:([1-9]\d*):([a-f0-9]{12})$/.exec(data);
  if (!match) return ctx.answerCallbackQuery({text:'دکمه معتبر نیست.'});
  await ensureFollowupSchema(ctx.env);
  const [_,id,nonce]=match;
  const delivery=await ctx.env.DB.prepare(`SELECT cutoff_at FROM support_followup_deliveries
    WHERE telegram_user_id=? AND recipient_id=? AND nonce=? AND message_id=?`)
    .bind(id,recipient,nonce,ctx.callbackQuery.message.message_id).first();
  if (!delivery) return ctx.answerCallbackQuery({text:'این هشدار قبلاً رسیدگی شده یا قدیمی است.'});
  const result=await ctx.env.DB.prepare(`UPDATE support_followup_users SET
    acknowledged_through=? WHERE telegram_user_id=? AND
    (acknowledged_through IS NULL OR julianday(acknowledged_through)<julianday(?))`)
    .bind(delivery.cutoff_at,id,delivery.cutoff_at).run();
  if (!result.meta?.changes) return ctx.answerCallbackQuery({text:'این هشدار قبلاً رسیدگی شده یا قدیمی است.'});
  await ctx.answerCallbackQuery({text:'پاسخ دستی شما ثبت شد؛ یادآوری این موارد متوقف شد.'});
  await ctx.editMessageReplyMarkup({reply_markup:{inline_keyboard:[
    [{text:'👤 گفت‌وگو با کاربر',url:'tg://user?id='+id}],
  ]}}).catch(()=>{});
}
