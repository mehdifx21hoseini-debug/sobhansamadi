import { notifyReturnOwner } from "../content/bookReturnReport.js";
import { returnId } from "../content/bookReturnPolicy.js";
import { drainParallel } from './parallel.js';
import { errorSummary } from './recipient.js';
import { messagesFor, messageCount, groupable, initParts, summarize, attemptRecipient } from './bundle.js';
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
  "ALTER TABLE telegram_broadcasts ADD COLUMN fast_mode INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcasts ADD COLUMN rate_next_at INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcast_chunks ADD COLUMN lease TEXT",
  "ALTER TABLE telegram_broadcast_chunks ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcasts ADD COLUMN kind TEXT NOT NULL DEFAULT 'forward'",
  "ALTER TABLE telegram_broadcasts ADD COLUMN payload TEXT",
  "ALTER TABLE telegram_broadcasts ADD COLUMN messages_sent INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcasts ADD COLUMN messages_uncertain INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcasts ADD COLUMN estimate_base INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcasts ADD COLUMN started_at INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE telegram_broadcast_sessions ADD COLUMN draft_id TEXT",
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
function sourceEntry(source,inputId) {
  return typeof source.text==='string'
    ?{kind:'text',payload:textPayload(source),input_id:Number(inputId)||0}
    :{kind:'forward',source_chat:String(source.from_chat_id),source_message:source.message_id,input_id:Number(inputId)||0};
}
export async function collectMessage(env,owner,source,inputId) {
  await ensureBroadcastSchema(env);
  const entry=sourceEntry(source,inputId), id=crypto.randomUUID().replaceAll('-','');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO telegram_broadcasts(id,owner_id,source_chat,source_message,created_at,kind,payload)
      SELECT ?,?,'',0,?,'bundle',? WHERE EXISTS(SELECT 1 FROM telegram_broadcast_sessions WHERE owner_id=? AND draft_id IS NULL AND expires_at>?)`)
      .bind(id,String(owner),Date.now(),JSON.stringify({messages:[entry]}),String(owner),Date.now()),
    env.DB.prepare(`UPDATE telegram_broadcast_sessions SET draft_id=? WHERE owner_id=? AND changes()=1`).bind(id,String(owner)),
  ]);
  const session=await env.DB.prepare('SELECT draft_id FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(owner)).first();
  if(!session?.draft_id) throw new Error('Collection session expired');
  if(session.draft_id===id) return getBroadcast(env,id);
  for(let attempt=0;attempt<4;attempt++) {
    const job=await getBroadcast(env,session.draft_id);
    if(!job || job.owner_id!==String(owner)||job.status!=='draft') throw new Error('Collection is already confirmed');
    const entries=messagesFor(job);
    if(entries.some(e=>e.input_id && e.input_id===entry.input_id)) return job;
    if(entries.length>=3) throw new Error('Collection is full');
    entries.push(entry);entries.sort((a,b)=>a.input_id-b.input_id);
    const result=await env.DB.prepare(`UPDATE telegram_broadcasts SET kind='bundle',payload=? WHERE id=? AND owner_id=? AND status='draft' AND kind=? AND COALESCE(payload,'')=?`)
      .bind(JSON.stringify({messages:entries}),job.id,String(owner),job.kind,job.payload||'').run();
    if(Number(result.meta?.changes)>0) return getBroadcast(env,job.id);
  }
  throw new Error('Concurrent input; please retry');
}
export async function resetCollection(env,owner) {
  await ensureBroadcastSchema(env);
  await env.DB.batch([
    env.DB.prepare(`UPDATE telegram_broadcasts SET status='cancelled' WHERE status='draft' AND owner_id=? AND id=(SELECT draft_id FROM telegram_broadcast_sessions WHERE owner_id=?)`).bind(String(owner),String(owner)),
    env.DB.prepare('DELETE FROM telegram_broadcast_sessions WHERE owner_id=?').bind(String(owner)),
  ]);
}
export async function confirmBroadcast(env,id,owner,expectedCount=1) {
  await ensureBroadcastSchema(env);
  // D1 batch is a transaction. Only the first confirmation snapshots recipients.
  const result = await env.DB.batch([
    env.DB.prepare(`UPDATE telegram_broadcasts SET status='running',fast_mode=1,started_at=? WHERE id=? AND owner_id=? AND status='draft'
      AND CASE WHEN kind='bundle' THEN json_array_length(payload,'$.messages') ELSE 1 END=?
      AND NOT EXISTS (SELECT 1 FROM telegram_broadcasts WHERE status IN ('running','paused'))`).bind(Date.now(),id,String(owner),expectedCount),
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
  const resume=action==='resume';
  const sql=t[1] ? `UPDATE telegram_broadcasts SET status=?,notified=0,reason=''${resume?',fast_mode=1,started_at=?,estimate_base=sent+skipped+blocked+failed+uncertain':''} WHERE id=? AND owner_id=? AND status=?`
    : `UPDATE telegram_broadcasts SET status=? WHERE id=? AND owner_id=? AND status IN ('draft','running','paused')`;
  await env.DB.prepare(sql).bind(...[t[0],...(resume?[Date.now()]:[]),id,String(owner),...(t[1]?[t[1]]:[])]).run();
  return getBroadcast(env,id);
}
export const remaining = j => Math.max(0,j.total-j.sent-j.skipped-j.blocked-j.failed-j.uncertain);
export function report(j) {
  const skipLabel=j.id===returnId?"کنارگذاشته‌شده در بررسی نهایی":"بدون عضویت کانال";
  const labels={ draft:'منتظر تأیید',running:'در حال ارسال',paused:'متوقف',completed:'پایان‌یافته',cancelled:'لغوشده' };
  if(j.status==='draft') return `وضعیت: منتظر تأیید نهایی\nتعداد پیام‌های مجموعه: ${messageCount(j)}\nهنوز هیچ ارسال همگانی‌ای شروع نشده است.`;
  const wait=Math.ceil((j.cooldown_until-Date.now())/1000);
  const n=messageCount(j), processed=Math.max(0,j.total-remaining(j)-(j.estimate_base||0)), elapsed=(Date.now()-(j.started_at||Date.now()))/1000;
  const estimate=j.status==='running' && elapsed>=60 && processed>=20 ? `\nبرآورد فعلی باقی‌مانده: حدود ${Math.ceil(remaining(j)*elapsed/processed/60)} دقیقه` : '';
  return (n>1?`تعداد پیام‌های مجموعه: ${n}\nپیام‌های ارسال‌شده: ${j.messages_sent||0}\nپیام‌های با پاسخ نامشخص: ${j.messages_uncertain||0}\n`: '')+`وضعیت: ${labels[j.status] || j.status}\nکل گیرندگان: ${j.total}\nارسال موفق: ${j.sent}\n${skipLabel}: ${j.skipped}\nبلاک یا چت غیرفعال: ${j.blocked}\nناموفق: ${j.failed}\nنیازمند بررسی (پاسخ نامشخص): ${j.uncertain}\nباقی‌مانده: ${remaining(j)}`
    +estimate+(j.reason?'\n'+j.reason:'')+(wait>0?`\nمکث موقت تلگرام/ارتباط: حدود ${wait} ثانیه`:'');
}
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const terminal = ['sent','skipped','blocked','failed','uncertain'];
const counters=[...terminal,'messages_sent','messages_uncertain'];
function counts(rows) {
  return {...Object.fromEntries(terminal.map(k=>[k,rows.filter(r=>r.status===k).length])),
    messages_sent:rows.reduce((sum,row)=>sum+(row.parts?row.parts.filter(p=>p.status==='sent').length:row.status==='sent'?1:0),0),
    messages_uncertain:rows.reduce((sum,row)=>sum+(row.parts?row.parts.filter(p=>p.status==='uncertain').length:row.status==='uncertain'?1:0),0)};
}
async function persist(env,j,chunk,rows) {
  if(j.useChunkLease) {
    await env.DB.prepare('UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=? AND chunk_no=? AND lease=?').bind(JSON.stringify(rows),j.id,chunk.chunk_no,j.lease).run();return;
  }
  await env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=? WHERE broadcast_id=? AND chunk_no=?
    AND EXISTS (SELECT 1 FROM telegram_broadcasts WHERE id=? AND lease=?)`)
    .bind(JSON.stringify(rows),j.id,chunk.chunk_no,j.id,j.lease).run();
}
async function account(env,j,chunk,rows) {
  const before=JSON.parse(chunk.accounted), after=counts(rows);
  const done=rows.every(r=>terminal.includes(r.status));
  if(j.useChunkLease) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=?,accounted=?${done?',done=1':''} WHERE broadcast_id=? AND chunk_no=? AND lease=?`).bind(JSON.stringify(rows),JSON.stringify(after),j.id,chunk.chunk_no,j.lease),
      env.DB.prepare(`UPDATE telegram_broadcasts SET ${counters.map(k=>`${k}=${k}+?`).join(',')} WHERE id=? AND EXISTS (SELECT 1 FROM telegram_broadcast_chunks WHERE broadcast_id=? AND chunk_no=? AND lease=?)`).bind(...counters.map(k=>after[k]-(before[k]||0)),j.id,j.id,chunk.chunk_no,j.lease),
    ]);return;
  }
  await env.DB.batch([
    env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=?,accounted=?${done?',done=1':''} WHERE broadcast_id=? AND chunk_no=?
      AND EXISTS (SELECT 1 FROM telegram_broadcasts WHERE id=? AND lease=?)`)
      .bind(JSON.stringify(rows),JSON.stringify(after),j.id,chunk.chunk_no,j.id,j.lease),
    env.DB.prepare(`UPDATE telegram_broadcasts SET ${counters.map(k=>`${k}=${k}+?`).join(',')} WHERE id=? AND lease=?`)
      .bind(...counters.map(k=>after[k]-(before[k]||0)),j.id,j.lease),
  ]);
}
async function cooldown(env,j,seconds) {
  const until=Date.now()+Math.max(5,seconds)*1000;
  if(j.useChunkLease) {
    await env.DB.prepare('UPDATE telegram_broadcasts SET cooldown_until=MAX(cooldown_until,?) WHERE id=? AND EXISTS(SELECT 1 FROM telegram_broadcast_chunks WHERE broadcast_id=? AND lease=?)').bind(until,j.id,j.id,j.lease).run();
  } else await env.DB.prepare('UPDATE telegram_broadcasts SET cooldown_until=MAX(cooldown_until,?) WHERE id=? AND lease=?').bind(until,j.id,j.lease).run();
  await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES('econ_telegram_cooldown_until',?,?)
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(bot_config.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT),updated_at=excluded.updated_at`).bind(String(until),new Date().toISOString()).run();
}
async function notify(env,j) {
  if(j.id===returnId) return notifyReturnOwner(env,j);
  if(j.notified || !['completed','paused'].includes(j.status)) return;
  try {
    const r=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`,{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
      body:JSON.stringify({chat_id:j.owner_id,text:(j.status==='completed'?'✅ ارسال همگانی تمام شد.':'⏸ ارسال نیازمند بررسی است.')+'\n'+report(j)}) });
    const b=await r.json();
    if(b.ok) await env.DB.prepare('UPDATE telegram_broadcasts SET notified=1 WHERE id=?').bind(j.id).run();
  } catch { /* /broadcast_status remains the authoritative report. */ }
}
export async function drainBroadcast(env,options={}) {
  if(!options.probePaused)return drainParallel(env,options,{ensureBroadcastSchema,readConfig,persist,account,cooldown,getBroadcast,remaining,notify});
  return drainSerialProbe(env,options);
}
export async function enableParallelBroadcast(env) {
  await ensureBroadcastSchema(env);
  const result=await env.DB.prepare(`UPDATE telegram_broadcasts SET fast_mode=1,rate_next_at=0,started_at=?,estimate_base=sent+blocked+skipped+failed+uncertain
    WHERE status='running' AND fast_mode=0 AND lease_until<?`).bind(Date.now(),Date.now()).run();
  const row=await env.DB.prepare("SELECT fast_mode,lease_until FROM telegram_broadcasts WHERE status='running' LIMIT 1").first();
  return{ok:true,activated:Number(result.meta?.changes)>0,enabled:!!row?.fast_mode,legacy_busy:!!row&&row.lease_until>Date.now()};
}
async function drainSerialProbe(env,{limit=6,paceMs=BROADCAST_INTERVAL_MS,requestLimit=Infinity,probePaused=false}={}) {
  await ensureBroadcastSchema(env);
  const now=Date.now(), token=crypto.randomUUID();
  const expectedStatus=probePaused?'paused':'running';
  const guard=probePaused?" AND total>0 AND reason<>'' AND NOT EXISTS(SELECT 1 FROM telegram_broadcast_chunks c WHERE c.broadcast_id=telegram_broadcasts.id AND c.lease_until>"+now+")":"";
  const j=await env.DB.prepare(`UPDATE telegram_broadcasts SET lease=?,lease_until=?
    WHERE id=(SELECT id FROM telegram_broadcasts WHERE status=?${guard} AND lease_until<? ORDER BY created_at LIMIT 1)
    AND status=? AND lease_until<? RETURNING *`).bind(token,now+300000,expectedStatus,now,expectedStatus,now).first();
  if(!j) {
    if(probePaused)return{ok:true,idle:true};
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
      for(const row of rows) if(row.status==='sending') {
        initParts(row,j);for(const part of row.parts)if(part.status==='pending')part.status='uncertain';summarize(row);
      }
      const messages=messagesFor(j);
      const cap=groupable(messages)?6:Math.min(6,Math.max(1,Math.floor(9/messages.length)));
      try {
        for(const row of rows.filter(r=>r.status==='pending').slice(0,Math.min(cap,probePaused?1:limit))) {
          const running=async()=> (await env.DB.prepare('SELECT status FROM telegram_broadcasts WHERE id=? AND lease=?').bind(j.id,token).first())?.status===expectedStatus;
          if(!(await running())) break;
          initParts(row,j);row.status='sending';await persist(env,j,chunk,rows);
          let first=true;
          const outcome=await attemptRecipient(env,j,row,{isRunning:async()=>{if(first){first=false;return true;}return running();},pace:paceBroadcast,intervalMs:paceMs,maxRequests:probePaused?1:requestLimit});
          await persist(env,j,chunk,rows);processed++;
          if(outcome.retryAfter) await cooldown(env,j,outcome.retryAfter);
          if(outcome.pauseReason) await env.DB.prepare(`UPDATE telegram_broadcasts SET status='paused',reason=? WHERE id=? AND lease=?`).bind(outcome.pauseReason,j.id,token).run();
          if(outcome.stop || row.status==='pending') break;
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
    if(!probePaused) await notify(env,updated);
    return {ok:true,processed,...(probePaused?{last_error:errorSummary(updated.reason)}:{}),done:updated.status==='completed',paused:updated.status!=='running'&&updated.status!=='completed',remaining:remaining(updated),sent:updated.sent,blocked:updated.blocked,skipped:updated.skipped,messages_sent:updated.messages_sent,failed:updated.failed,uncertain:updated.uncertain};
  } finally {
    await env.DB.prepare('UPDATE telegram_broadcasts SET lease=NULL,lease_until=0 WHERE id=? AND lease=?').bind(j.id,token).run();
  }
}
export async function broadcastPending(env) {
  await ensureBroadcastSchema(env);
  return !!(await env.DB.prepare(`SELECT id FROM telegram_broadcasts WHERE status='running' LIMIT 1`).first());
}
