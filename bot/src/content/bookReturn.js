import { getBroadcast } from "../broadcast/store.js";
import { dispatchWorkflow } from "../ops/dispatch.js";
import { campaignRecording } from "./bookCampaignStore.js";
import { previewRecipient } from "./bookPreviewFlow.js";
import { campaignId,returnId,returnAt,returnEnd,returnInvitation } from "./bookReturnPolicy.js";
import { notifyReturnOwner } from "./bookReturnReport.js";

// Start from confirmed, completed, original deliveries. Never snapshot the whole
// current user base. Keep the source chunk for a cheap final receipt check.
const original = `WITH receipts AS (
  SELECT CAST(json_extract(r.value,'$.chat_id') AS TEXT) peer, MIN(c.chunk_no) source_chunk
  FROM telegram_broadcast_chunks c, json_each(c.payload) r
  WHERE c.broadcast_id=? AND c.done=1 AND json_extract(r.value,'$.status')='sent'
    AND json_extract(r.value,'$.message_id')>0
  GROUP BY CAST(json_extract(r.value,'$.chat_id') AS TEXT)
)`;

export async function returnStatus(env,now=Date.now()) {
  const info={scheduled:new Date(returnAt).toISOString(),audible:!returnInvitation().disable_notification};
  const job=await getBroadcast(env,returnId);
  if(job) return {...info,state:job.status};
  if(now>=returnEnd) return {...info,state:"expired"};
  const first=await getBroadcast(env,campaignId);
  if(!first || first.status!=="completed" || !first.sent ||
     first.owner_id!==await previewRecipient(env) || !await campaignRecording(env))
    return {...info,state:"missing_source"};
  const source=await env.DB.prepare(original+`
    SELECT COUNT(*) n, EXISTS(SELECT 1 FROM podcast27_events) tracking FROM receipts`).bind(campaignId).first();
  if(source?.n!==first.sent || !source.tracking) return {...info,state:"incomplete_source"};
  return {...info,state:now<returnAt?"scheduled":"due"};
}

export async function runBookReturn(env,now=Date.now()) {
  if(now<returnAt || now>=returnEnd) return;
  const info=await returnStatus(env,now);
  if(info.state==="completed" || info.state==="paused"){
    const job=await getBroadcast(env,returnId);
    if(!job.notified) await notifyReturnOwner(env,job);
    return;
  }
  if(info.state!=="due") return;
  const owner=await previewRecipient(env);
  if(!owner) return;
  // D1 batch is atomic. The unique ID survives restarts, repeated cron ticks
  // and concurrent launches. A different running broadcast gets priority.
  const created=await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO telegram_broadcasts
        (id,owner_id,source_chat,source_message,created_at,kind,payload,status,fast_mode,started_at)
      SELECT ?,owner_id,'',0,?,'text',?,'running',1,? FROM telegram_broadcasts
      WHERE id=? AND status='completed' AND owner_id=? AND NOT EXISTS
        (SELECT 1 FROM telegram_broadcasts WHERE status IN ('running','paused'))`)
      .bind(returnId,now,JSON.stringify(returnInvitation()),now,campaignId,owner),
    env.DB.prepare(original+`, eligible AS (
      SELECT r.peer,r.source_chunk,ROW_NUMBER() OVER(ORDER BY r.peer)-1 n
      FROM receipts r JOIN user_state u ON u.telegram_user_id=r.peer
      WHERE changes()=1 AND u.blocked_at IS NULL AND CAST(r.peer AS INTEGER)>0
        AND NOT EXISTS(SELECT 1 FROM podcast27_events e WHERE e.peer=r.peer)
    )
    INSERT INTO telegram_broadcast_chunks(broadcast_id,chunk_no,payload)
    SELECT ?,CAST(n/24 AS INTEGER),json_group_array(json_object('chat_id',peer,
      'source_chunk',source_chunk,'status','pending','message_id',NULL))
      FROM eligible GROUP BY CAST(n/24 AS INTEGER)`).bind(campaignId,returnId),
    env.DB.prepare(`UPDATE telegram_broadcasts SET total=COALESCE((
      SELECT SUM(json_array_length(payload)) FROM telegram_broadcast_chunks WHERE broadcast_id=?),0)
      WHERE id=? AND total=0 AND status='running'`).bind(returnId,returnId),
    env.DB.prepare("UPDATE telegram_broadcasts SET status='completed' WHERE id=? AND total=0 AND status='running'").bind(returnId)
  ]);
  if(!created[0].meta.changes) return;
  const job=await getBroadcast(env,returnId);
  if(job.status==="completed") return notifyReturnOwner(env,job);
  if(job.status==="running") await dispatchWorkflow(env,"telegram-broadcast-fast.yml");
}
