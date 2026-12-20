import { OWNER_ID, OWNER_IDS } from '../owner.js';
import { INVESTOR_ONLY_IDS } from '../studentImport/archiveAccess.js';
import { defineSchema } from '../schemaGate.js';
import { readConfig, writeConfig } from '../content/channel.js';
import { ensureCrmSchema } from '../crm/schema.js';
import { memberFetch } from '../channelMembership.js';
import {waitSupportSlot} from './routes.js';

export const FOLLOWUP_KEY = 'support_followup_v1';
export const FOLLOWUP_MANAGERS_KEY = 'support_followup_managers_v1';
export const FOLLOWUP_MANAGER_HANDLES = ['samadiforex1','sbhnsmdd','samadiforex5','samadiforex3'];
export const FOLLOWUP_REPLY_ONLY_HANDLES = ['samadiforex5','samadiforex3'];
export const FOLLOWUP_CRON = '2-59/5 * * * *';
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

export async function followupResponders(env){
  return followupManagers(env);
}

export async function resolveFollowupManagers(env) {
  const ids=new Set([...OWNER_IDS,...INVESTOR_ONLY_IDS]);
  const sources=[['phone_book','username'],['leads','username'],['content_requests','username'],['support_tickets','telegram_username'],
    ['crm_leads','telegram_username'],['crm_support_tickets','telegram_username']];
  for (const [table,column] of sources) {
    try {
      const {results}=await env.DB.prepare(`SELECT DISTINCT telegram_user_id FROM ${table}
        WHERE lower(ltrim(trim(${column}),'@')) IN (${FOLLOWUP_MANAGER_HANDLES.map(()=>'?').join(',')}) LIMIT 12`).bind(...FOLLOWUP_MANAGER_HANDLES).all();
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
  for(const handle of FOLLOWUP_MANAGER_HANDLES){
    if(found.has(handle))continue;
    try{
      const out=await callTelegram(env,'getChat',{chat_id:'@'+handle}),chat=out.result;
      if(out.ok && chat?.type==='private' && /^[1-9]\d*$/.test(String(chat.id)) &&
        normalizeHandle(chat.username)===handle && !chat.is_bot)found.set(handle,{id:String(chat.id),username:handle});
    }catch{/* Private users may need to start the bot before Telegram permits lookup. */}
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
        FOLLOWUP_REPLY_ONLY_HANDLES.includes(manager.username)
          ? '✅ دسترسی پاسخ‌گویی شما فعال شد.\nمتن سؤال در پیام گزارش قرار دارد. فقط به همان سؤال و از طریق دکمهٔ ربات یا Reply روی گزارش خودتان پاسخ بدهید.\nاین دسترسی اجازهٔ حذف، افزودن یا مدیریت ربات را نمی‌دهد.'
          : '✅ دسترسی پیگیری و پاسخ‌گویی پشتیبانی فعال است. پاسخ را فقط از طریق دکمهٔ ربات یا Reply روی گزارش خودتان ارسال کنید.'});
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

export async function policy(env) {
  const raw = await readConfig(env, FOLLOWUP_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return p.enabled && p.recipient === OWNER_ID && authorizedRecipient() &&
      Number.isFinite(Date.parse(p.since)) ? p : null;
  } catch { return null; }
}

// A human reply covers the notification backlog of this private conversation.
// Use the START of a confirmed send, so a question arriving while the API is
// running stays eligible. Never invent delivery receipts for sibling tickets.
// Exact tickets remain covered even if timestamps are missing or skewed.
const covered = `EXISTS (SELECT 1 FROM support_reply_delivery d
  WHERE d.status='delivered' AND d.ticket_id=t.ticket_id)
  OR EXISTS (SELECT 1 FROM support_reply_delivery d
    WHERE d.telegram_user_id=t.telegram_user_id AND d.status='delivered'
      AND julianday(t.created_at)<julianday(d.created_at))`;

// Recheck after any chat throttle, immediately before each Telegram request.
// A pending send gets a short grace period, never an indefinite suppression.
export async function noticeBlock(env,ticket){
  const row=await env.DB.prepare(`WITH t(ticket_id,telegram_user_id,created_at) AS (VALUES(?,?,?))
    SELECT CASE WHEN ${covered} THEN 'covered'
      WHEN EXISTS(SELECT 1 FROM support_followup_users f WHERE f.telegram_user_id=t.telegram_user_id
        AND julianday(f.acknowledged_through)>=julianday(t.created_at)) THEN 'covered'
      WHEN EXISTS(SELECT 1 FROM support_reply_delivery d WHERE d.telegram_user_id=t.telegram_user_id
        AND d.status='pending' AND julianday(d.created_at)>julianday('now','-2 minutes')
        AND (d.ticket_id=t.ticket_id OR julianday(t.created_at)<julianday(d.created_at)))
        THEN 'sending' END AS blocked FROM t`)
    .bind(ticket.ticket_id,String(ticket.telegram_user_id),ticket.created_at).first();
  return row.blocked;
}

export async function followupStatus(env, now=Date.now()) {
  const p = await policy(env);
  const managers=await followupManagers(env),responders=await followupResponders(env);
  const recipients=managers.map(m=>({id:m.id,...(m.username?{username:m.username}:{}),
    ...(m.activation_message_id?{activation_message_id:m.activation_message_id}:{})}));
  if (!p) return {ok:true,enabled:false,recipient:OWNER_ID,recipients_count:recipients.length,recipients};
  await ensureFollowupSchema(env);
  await ensureCrmSchema(env);
  return {ok:true,enabled:true,recipient:OWNER_ID,recipients_count:recipients.length,recipients,since:p.since,
    responders:responders.map(m=>({id:m.id,username:m.username,reply_only:FOLLOWUP_REPLY_ONLY_HANDLES.includes(m.username)})),
    mode:'new_only',reminders:false,first_wait_minutes:0,repeat_hours:null,
    due_users:0,activation_message_id:p.activation_message_id || null};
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
  const p = current || {enabled:true,recipient:OWNER_ID,since:iso(now)};
  await writeConfig(env,FOLLOWUP_KEY,JSON.stringify(p));
  if (!p.activation_message_id) {
    const sent = await callTelegram(env,'sendMessage',{chat_id:OWNER_ID,text:
      '✅ اعلان درخواست‌های جدید پشتیبانی فعال شد. هر درخواست فقط یک بار ارسال می‌شود.'});
    if (sent.ok && sent.result?.message_id) {
      p.activation_message_id=sent.result.message_id;
      await writeConfig(env,FOLLOWUP_KEY,JSON.stringify(p));
    }
  }
  return {...await followupStatus(env,now),recipient_username:chat.result.username || null};
}

// Compatibility for older admin clients. Never rebuild a queue from open tickets.
export async function sweepFollowup(env) {
  return {enabled:!!await policy(env),mode:'new_only',reminders:false,sent:0,failed:0};
}

export async function acknowledgeFollowup(ctx) {
  // Old copied buttons cannot close cases without an actual bot delivery.
  await ctx.answerCallbackQuery({text:'ثبت دستی پاسخ غیرفعال است؛ پاسخ باید از طریق ربات ارسال شود.',show_alert:true});
}
