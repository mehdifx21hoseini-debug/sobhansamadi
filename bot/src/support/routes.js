import {addMissingColumns,defineSchema} from '../schemaGate.js';
const DDL=[
  `CREATE TABLE IF NOT EXISTS support_message_routes (
    recipient_id TEXT NOT NULL,message_id INTEGER NOT NULL,kind TEXT NOT NULL,
    user_id TEXT NOT NULL,ticket_id TEXT NOT NULL,cutoff_at TEXT NOT NULL,nonce TEXT,
    PRIMARY KEY(recipient_id,message_id))`,
  `CREATE TABLE IF NOT EXISTS support_relay_jobs (
    source_key TEXT PRIMARY KEY,ticket_id TEXT NOT NULL,user_id TEXT NOT NULL,manager_id TEXT NOT NULL,
    state TEXT NOT NULL,crm_message_id INTEGER,telegram_message_id INTEGER,created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS support_notice_jobs (
    ticket_id TEXT NOT NULL,recipient_id TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',
    lease_until INTEGER NOT NULL DEFAULT 0,message_id INTEGER,nonce TEXT,created_at TEXT NOT NULL,
    source_chat_id TEXT,source_message_id INTEGER,media INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(ticket_id,recipient_id))`,
  `CREATE TABLE IF NOT EXISTS support_case_claims (
    user_id TEXT PRIMARY KEY,manager_id TEXT NOT NULL,until_ms INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS support_resolution_feedback (
    user_id TEXT NOT NULL,ticket_id TEXT NOT NULL,resolved INTEGER NOT NULL,updated_at TEXT NOT NULL,
    PRIMARY KEY(user_id,ticket_id))`,
  `CREATE TABLE IF NOT EXISTS support_card_updates (
    recipient_id TEXT NOT NULL,message_id INTEGER NOT NULL,ticket_id TEXT NOT NULL,nonce TEXT,
    state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,
    next_try_ms INTEGER NOT NULL DEFAULT 0,lease_until INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(recipient_id,message_id))`,
  `CREATE INDEX IF NOT EXISTS idx_support_card_updates_due ON support_card_updates(state,next_try_ms)`,
  `CREATE INDEX IF NOT EXISTS idx_support_relay_delivery ON support_relay_jobs(crm_message_id)`,
];
const migrations=[
  'ALTER TABLE support_relay_jobs ADD COLUMN manager_label TEXT',
  'ALTER TABLE support_notice_jobs ADD COLUMN delivered_at TEXT',
];
export const ensureSupportRoutes=defineSchema('support_conversation',[...DDL,...migrations],async env=>{
  for(const sql of DDL)await env.DB.prepare(sql).run();
  await addMissingColumns(env,migrations);
});
export async function rememberSupportRoute(env,recipient,message,kind,user,ticket,cutoff,nonce=null){
  await ensureSupportRoutes(env);
  await env.DB.prepare(`INSERT OR IGNORE INTO support_message_routes
    (recipient_id,message_id,kind,user_id,ticket_id,cutoff_at,nonce) VALUES(?,?,?,?,?,?,?)`)
    .bind(String(recipient),Number(message),kind,String(user),ticket,cutoff,nonce).run();
  // A card or draft can arrive while a different staff member is replying.
  // Track it too so that it cannot remain actionable after confirmed delivery.
  if(kind==='manager'){
    try{
      await env.DB.prepare(`INSERT OR IGNORE INTO support_card_updates(recipient_id,message_id,ticket_id,nonce)
        SELECT recipient_id,message_id,ticket_id,nonce FROM support_message_routes
        WHERE recipient_id=? AND message_id=? AND kind='manager' AND EXISTS
          (SELECT 1 FROM support_reply_delivery d WHERE d.ticket_id=support_message_routes.ticket_id AND d.status='delivered')`)
        .bind(String(recipient),Number(message)).run();
    }catch(error){if(!/no such table: support_reply_delivery/i.test(String(error?.message)))throw error;}
  }
}

export async function queueAnsweredSupportCards(env,ticketId=null){
  await ensureSupportRoutes(env);
  const where=ticketId?' AND r.ticket_id=?':'';
  const statement=env.DB.prepare(`INSERT OR IGNORE INTO support_card_updates(recipient_id,message_id,ticket_id,nonce)
    SELECT r.recipient_id,r.message_id,r.ticket_id,r.nonce FROM support_message_routes r
    WHERE r.kind='manager'${where} AND EXISTS
      (SELECT 1 FROM support_reply_delivery d WHERE d.ticket_id=r.ticket_id AND d.status='delivered')`);
  const result=await(ticketId?statement.bind(ticketId):statement).run();
  const pending=env.DB.prepare(`UPDATE support_notice_jobs SET state='answered' WHERE state IN ('pending','fresh')
    ${ticketId?' AND ticket_id=?':''} AND EXISTS
    (SELECT 1 FROM support_reply_delivery d WHERE d.ticket_id=support_notice_jobs.ticket_id AND d.status='delivered')`);
  await(ticketId?pending.bind(ticketId):pending).run();
  return Number(result.meta?.changes)||0;
}

// Telegram limits messages to each private chat as well as the bot globally.
// Reserve atomically across workers so a burst of referrals stays ordered.
export async function waitSupportSlot(env,recipient){
  const interval=env.supportTiming?.intervalMs ?? 1100;
  if(interval===0)return true;
  const now=Date.now(),key='support_chat_next_'+recipient;
  const slot=await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(bot_config.value AS INTEGER),?)+? AS TEXT),updated_at=excluded.updated_at
    RETURNING value`).bind(key,String(now+interval),new Date(now).toISOString(),now,interval).first();
  const wait=Number(slot.value)-interval-Date.now();
  if(wait>12000)return false; // remain queued; never report this as delivery
  if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
  return true;
}
