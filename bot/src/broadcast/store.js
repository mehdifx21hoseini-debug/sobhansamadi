import { defineSchema, addMissingColumns } from '../schemaGate.js';
import { memberFetch } from '../channelMembership.js';
import { readConfig, writeConfig } from '../content/channel.js';

export const BROADCAST_INTERVAL_MS = 50;

const ddl = [
  `CREATE TABLE IF NOT EXISTS telegram_broadcasts (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, source_chat TEXT NOT NULL, source_message INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', total INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0,
    blocked INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, uncertain INTEGER NOT NULL DEFAULT 0,
    cooldown_until INTEGER NOT NULL DEFAULT 0, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
    notified INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)
  `,
  `CREATE UNIQUE INDEX IF NOT EXISTS telegram_broadcast_active ON telegram_broadcasts ((1)) WHERE status IN ('running','paused')`,
  `CREATE TABLE IF NOT EXISTS telegram_broadcast_chunks (
    broadcast_id TEXT NOT NULL, chunk_no INTEGER NOT NULL, payload TEXT NOT NULL,
    accounted TEXT NOT NULL DEFAULT '{}', done INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (broadcast_id,chunk_no))`,
  `CREATE INDEX IF NOT EXISTS telegram_broadcast_pending ON telegram_broadcast_chunks (broadcast_id,done,chunk_no)`,
  `CREATE TABLE IF NOT EXISTS telegram_broadcast_sessions (owner_id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`,
];
const migrations = [
  "ALTER TABLE telegram_broadcasts ADD COLUMN kind TEXT NOT NULL DEFAULT 'forward'",
  "ALTER TABLE telegram_broadcasts ADD COLUMN payload TEXT",
  "ALTER TABLE telegram_broadcast_sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'auto'",
];
export const ensureBroadcastSchema = defineSchema('telegram_broadcast', [...ddl,...migrations], async env => {
  for (const sql of ddl) await env.DB.prepare(sql).run();
  await addMissingColumns(env,migrations);
});
export function textPayload(message) {
  if(typeof message.text!=='string' || !message.text.length) throw new Error('Broadcast text is empty');
  const payload={text:message.text};
  if(Array.isArray(message.entities) && message.entities.length) payload.entities=message.entities;
  if(message.link_preview_options) payload.link_preview_options=message.link_preview_options;
  return payload;
}
export async function deliverBroadcast(env,job,chatId) {
  const text=job.kind==='text';
  const payload=text?{...JSON.parse(job.payload),chat_id:chatId}
    :{chat_id:chatId,from_chat_id:job.source_chat,message_id:job.source_message};
  const response=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/${text?'sendMessage':'forwardMessage'}`,{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify(payload),
  });
  return response.json();
}
// API and D1 latency count toward pacing, instead of adding a fixed sleep afterwards.
export async function paceBroadcast(startedAt,intervalMs,{now=Date.now,sleep=delay}={}) {
  const left=intervalMs-(now()-startedAt);
  if(left>0) await sleep(left);
}
export async function getBroadcast(env,id) {
  await ensureBroadcastSchema(env);
  return env.DB.prepare('SELECT * FROM telegram_broadcasts WHERE id=?').bind(id).first();
}
export async function latestBroadcast(env,owner) {
  await ensureBroadcastSchema(env);
  return env.DB.prepare('SELECT * FROM telegram_broadcasts WHERE owner_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(String(owner)).first();
}
export async function saveDraft(env,owner,source) {
  await ensureBroadcastSchema(env);
  const id = crypto.randomUUID().replaceAll('-','');
  const direct=typeof source.text==='string';
  await env.DB.prepare(`INSERT INTO telegram_broadcasts (id,owner_id,source_chat,source_message,created_at,kind,payload) VALUES (?,?,?,?,?,?,?)`)
    .bind(id,String(owner),direct?'':String(source.from_chat_id),direct?0:source.message_id,Date.now(),direct?'text':'forward',direct?JSON.stringify(textPayload(source)):null).run();
  return getBroadcast(env,id);
}
export async function confirmBroadcast(env,id,owner) {
  await ensureBroadcastSchema(env);
  // D1 batch is a transaction. Only the first confirmation snapshots recipients.
  const result = await env.DB.batch([
    env.DB.prepare(`UPDATE telegram_broadcasts SET status='running' WHERE id=? AND owner_id=? AND status='draft'
      AND NOT EXISTS (SELECT 1 FROM telegram_broadcasts WHERE status IN ('running','paused'))`).bind(id,String(owner)),
    env.DB.prepare(`INSERT OR IGNORE INTO telegram_broadcast_chunks (broadcast_id,chunk_no,payload)
      SELECT ?,CAST(n/24 AS INTEGER),json_group_array(json_object('chat_id',chat,'status','pending','message_id',NULL))
      FROM (SELECT CAST(telegram_user_id AS TEXT) AS chat,row_number() OVER (ORDER BY telegram_user_id)-1 AS n
        FROM user_state WHERE blocked_at IS NULL AND CAST(telegram_user_id AS INTEGER)>0 AND changes()=1)
      GROUP BY CAST(n/24 AS INTEGER)`).bind(id),
    env.DB.prepare(`UPDATE telegram_broadcasts SET total=COALESCE((SELECT SUM(json_array_length(payload)) FROM telegram_broadcast_chunks WHERE broadcast_id=?),0) WHERE id=?`).bind(id,id),
  ]);
  return { started: Number(result[0]?.meta?.changes)>0, job: await getBroadcast(env,id) };
}
export async function changeBroadcast(env,id,owner,action) {
  const transitions = { pause: ['paused','running'], resume: ['running','paused'], cancel: ['cancelled',null] };
  const t=transitions[action]; if(!t) return false;
  const sql=t[1] ? `UPDATE telegram_broadcasts SET status=?,notified=0,reason='' WHERE id=? AND owner_id=? AND status=?`
    : `UPDATE telegram_broadcasts SET status=? WHERE id=? AND owner_id=? AND status IN ('draft','running','paused')`;
  await env.DB.prepare(sql).bind(...[t[0],id,String(owner),...(t[1]?[t[1]]:[])]).run();
  return getBroadcast(env,id);
}
export const remaining = j => Math.max(0,j.total-j.sent-j.skipped-j.blocked-j.failed-j.uncertain);
export function report(j) {
  const labels={ draft:'منتظر تأیید',running:'در حال ارسال',paused:'متوقف',completed:'پایان‌یافته',cancelled:'لغوشده' };
  const wait=Math.ceil((j.cooldown_until-Date.now())/1000);
  return `وضعیت: ${labels[j.status] || j.status}\nکل گیرندگان: ${j.total}\nارسال موفق: ${j.sent}\nبدون عضویت کانال: ${j.skipped}\nبلاک یا چت غیرفعال: ${j.blocked}\nناموفق: ${j.failed}\nنیازمند بررسی (پاسخ نامشخص): ${j.uncertain}\nباقی‌مانده: ${remaining(j)}`
    +(j.reason?'\n'+j.reason:'')+(wait>0?`\nمکث موقت تلگرام/ارتباط: حدود ${wait} ثانیه`:'');
}
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const terminal = ['sent','skipped','blocked','failed','uncertain'];
function counts(rows) {
  return Object.fromEntries(terminal.map(k=>[k,rows.filter(r=>r.status===k).length]));
}
async function persist(env,j,chunk,rows) {
  await env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=? AND chunk_no=?
    AND EXISTS (SELECT 1 FROM telegram_broadcasts WHERE id=? AND lease=?)`)
    .bind(JSON.stringify(rows),j.id,chunk.chunk_no,j.id,j.lease).run();
}
async function account(env,j,chunk,rows) {
  const before=JSON.parse(chunk.accounted), after=counts(rows);
  await env.DB.batch([
    env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=?,accounted=?,done=? WHERE broadcast_id=? AND chunk_no=?
      AND EXISTS (SELECT 1 FROM telegram_broadcasts WHERE id=? AND lease=?)`)
      .bind(JSON.stringify(rows),JSON.stringify(after),rows.every(r=>terminal.includes(r.status))?1:0,j.id,chunk.chunk_no,j.id,j.lease),
    env.DB.prepare(`UPDATE telegram_broadcasts SET ${terminal.map(k=>`${k}=${k}+?`).join(',')} WHERE id=? AND lease=?`)
      .bind(...terminal.map(k=>after[k]-(before[k]||0)),j.id,j.lease),
  ]);
}
async function cooldown(env,j,seconds) {
  const until=Date.now()+Math.max(5,seconds)*1000;
  await env.DB.prepare('UPDATE telegram_broadcasts SET cooldown_until=? WHERE id=? AND lease=?').bind(until,j.id,j.lease).run();
  // Share actual Telegram flood waits with the economic sender.
  await writeConfig(env,'econ_telegram_cooldown_until',String(until));
}
async function notify(env,j) {
  if(j.notified || !['completed','paused'].includes(j.status)) return;
  try {
    const r=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`,{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
      body:JSON.stringify({chat_id:j.owner_id,text:(j.status==='completed'?'✅ ارسال همگانی تمام شد.':'⏸ ارسال نیازمند بررسی است.')+'\n'+report(j)}) });
    const b=await r.json();
    if(b.ok) await env.DB.prepare('UPDATE telegram_broadcasts SET notified=1 WHERE id=?').bind(j.id).run();
  } catch { /* /broadcast_status remains the authoritative report. */ }
}
export async function drainBroadcast(env,{limit=6,paceMs=BROADCAST_INTERVAL_MS}={}) {
  await ensureBroadcastSchema(env);
  const now=Date.now(), token=crypto.randomUUID();
  const j=await env.DB.prepare(`UPDATE telegram_broadcasts SET lease=?,lease_until=?
    WHERE id=(SELECT id FROM telegram_broadcasts WHERE status='running' AND lease_until<? ORDER BY created_at LIMIT 1)
    AND status='running' AND lease_until<? RETURNING *`).bind(token,now+240000,now,now).first();
  if(!j) {
    const active=await env.DB.prepare("SELECT id FROM telegram_broadcasts WHERE status='running' LIMIT 1").first();
    return active ? {ok:true,retry_after:3} : {ok:true,idle:true};
  }
  let processed=0;
  try {
    const globalWait=Number(await readConfig(env,'econ_telegram_cooldown_until'))||0;
    const wait=Math.max(j.cooldown_until,globalWait)-Date.now();
    if(wait>0) return {ok:true,retry_after:Math.ceil(wait/1000)};
    const chunk=await env.DB.prepare(`SELECT * FROM telegram_broadcast_chunks WHERE broadcast_id=? AND done=0 ORDER BY chunk_no LIMIT 1`).bind(j.id).first();
    if(chunk) {
      const rows=JSON.parse(chunk.payload);
      // A request with no recorded response may already have reached Telegram.
      for(const row of rows) if(row.status==='sending') row.status='uncertain';
      try {
        for(const row of rows.filter(r=>r.status==='pending').slice(0,Math.min(6,limit))) {
          const startedAt=Date.now();
          const live=await env.DB.prepare('SELECT status FROM telegram_broadcasts WHERE id=? AND lease=?').bind(j.id,token).first();
          if(live?.status!=='running') break;
          row.status='sending';await persist(env,j,chunk,rows);
          let body;
          try {
            body=await deliverBroadcast(env,j,row.chat_id);
          } catch {
            row.status='uncertain';await persist(env,j,chunk,rows);processed++;break;
          }
          if(body.membership_unavailable || body.error_code===429) {
            row.status='pending';await persist(env,j,chunk,rows);
            await cooldown(env,j,Number(body.parameters?.retry_after)||15);break;
          }
          if(body.ok && body.result?.message_id) {row.status='sent';row.message_id=body.result.message_id;}
          else if(body.membership_required) row.status='skipped';
          else if(/bot was blocked|user is deactivated|chat not found|bot can.t initiate conversation/i.test(body.description||'')) row.status='blocked';
          else if(body.error_code===400 || body.error_code===403) {
            row.status='pending';await persist(env,j,chunk,rows);
            const reason=j.kind==='text'?'ارسال متن پذیرفته نشد؛ متن و قالب‌بندی آن را بررسی کنید.':'پست منبع قابل فوروارد نیست؛ پیش از ادامه، دسترسی و وجود پست را بررسی کنید.';
            await env.DB.prepare(`UPDATE telegram_broadcasts SET status='paused',reason=? WHERE id=? AND lease=?`).bind(reason,j.id,token).run();
            break;
          } else row.status='uncertain';
          await persist(env,j,chunk,rows);processed++;
          if(paceMs>0) await paceBroadcast(startedAt,paceMs);
        }
      } finally {
        await account(env,j,chunk,rows);
      }
    }
    let updated=await getBroadcast(env,j.id);
    if(updated.status==='running' && remaining(updated)===0) {
      await env.DB.prepare(`UPDATE telegram_broadcasts SET status='completed' WHERE id=? AND lease=? AND status='running'`).bind(j.id,token).run();
      updated=await getBroadcast(env,j.id);
    }
    await notify(env,updated);
    return {ok:true,processed,done:updated.status==='completed',paused:updated.status!=='running'&&updated.status!=='completed',remaining:remaining(updated),sent:updated.sent,failed:updated.failed,uncertain:updated.uncertain};
  } finally {
    await env.DB.prepare('UPDATE telegram_broadcasts SET lease=NULL,lease_until=0 WHERE id=? AND lease=?').bind(j.id,token).run();
  }
}
export async function broadcastPending(env) {
  await ensureBroadcastSchema(env);
  return !!(await env.DB.prepare(`SELECT id FROM telegram_broadcasts WHERE status='running' LIMIT 1`).first());
}
