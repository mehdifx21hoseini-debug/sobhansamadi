// One campaign, one immutable invitation, no arbitrary chat, text or message
// parameters. Never run this against pending, uncertain or active delivery rows.
import {campaignId,returnId,returnAt,returnEnd,originalReturnInvitation,returnInvitation} from "./bookReturnPolicy.js";
import {memberFetch} from "../channelMembership.js";
import {economicDeliveryGate,extendTelegramCooldown,newsPriorityUntil} from "../deliveryCoordinator.js";

function receipt(row) {
  const part=row.parts?.[0];
  return row.status==="sent" && !row.returnDesign && !row.returnEdit &&
    /^[1-9]\d*$/.test(row.chat_id) && Number.isSafeInteger(row.source_chunk) && row.source_chunk>=0 &&
    Number.isSafeInteger(row.message_id) && row.message_id>0 &&
    row.parts?.length===1 && part.status==="sent" && part.message_id===row.message_id;
}

async function edit(env,row) {
  const {text,parse_mode,reply_markup}=returnInvitation();
  try {
    const res=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/editMessageText",{
      method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(12000),
      body:JSON.stringify({chat_id:row.chat_id,message_id:row.message_id,text,parse_mode,reply_markup})
    },()=>economicDeliveryGate(env));
    const data=await res.json(), m=data.result;
    if(data.ok) {
      const button=m?.reply_markup?.inline_keyboard?.[0]?.[0];
      if(m?.message_id!==row.message_id || m?.chat?.type!=="private" ||
          String(m.chat.id)!==row.chat_id || m.text!==text.slice(3,-4) ||
          button?.callback_data!=="PB27|00|suggest|second" || button.text!==reply_markup.inline_keyboard[0][0].text)
        return {stop:true};
      return {state:"updated",blue:button.style==="primary"};
    }
    if(data.membership_required) return {state:"membership"};
    if(data.error_code===429) {
      const delay=Number(data.parameters?.retry_after)||10;
      await extendTelegramCooldown(env,delay);
      return {retry:delay};
    }
    if(data.membership_unavailable || data.broadcast_retry_after || data.error_code>=500)
      return {retry:data.broadcast_retry_after || data.parameters?.retry_after || 5};
    if(data.error_code===400 && /message is not modified/i.test(data.description)) return {state:"unchanged"};
    if([400,403].includes(data.error_code) &&
       /message to edit not found|message can't be edited|message_id_invalid|message can't be modified|chat not found|bot was blocked|deactivated|user is blocked/i.test(data.description))
      return {state:"unavailable"};
    return {stop:true};
  } catch {return {retry:5};} // Retrying this exact edit is idempotent.
}

export async function restyleReturn(env,shard,probe=false) {
  if(!/^[0-7]$/.test(shard??"") || !env.BOT_TOKEN || Date.now()<returnAt || Date.now()>=returnEnd)
    return {state:"stop"};
  const job=await env.DB.prepare(`SELECT j.payload,j.kind,j.cooldown_until FROM telegram_broadcasts j
    JOIN telegram_broadcasts orig ON orig.id=? AND orig.owner_id=j.owner_id AND orig.status='completed'
    WHERE j.id=? AND j.status IN ('running','completed')`).bind(campaignId,returnId).first();
  if(job?.kind!=="text" || job.payload!==JSON.stringify(originalReturnInvitation()))return {state:"stop"};
  const until=Math.max(job.cooldown_until,await newsPriorityUntil(env));
  if(until>Date.now())return {state:"wait",retry:Math.ceil((until-Date.now())/1000)};
  // Reuse chunk leases only after accounting has finished. The regular sender
  // only claims done=0. Store edit outcomes separately from delivery counters.
  const chunk=await env.DB.prepare(`SELECT chunk_no,payload,lease_until FROM telegram_broadcast_chunks c
    WHERE broadcast_id=? AND done=1 AND chunk_no%8=? AND EXISTS(
      SELECT 1 FROM json_each(c.payload) r WHERE json_extract(r.value,'$.status')='sent'
        AND json_extract(r.value,'$.returnDesign') IS NULL AND json_extract(r.value,'$.returnEdit') IS NULL)
    ORDER BY chunk_no LIMIT 1`).bind(returnId,Number(shard)).first();
  if(!chunk)return {state:"done"};
  const rows=JSON.parse(chunk.payload);
  const targets=rows.filter(receipt).slice(0,probe?1:6);
  if(!targets.length)return {state:"stop"};
  const lease=crypto.randomUUID(),now=Date.now();
  const claim=await env.DB.prepare(`UPDATE telegram_broadcast_chunks SET lease=?,lease_until=?
    WHERE broadcast_id=? AND chunk_no=? AND done=1 AND lease_until<? AND payload=?`)
    .bind(lease,now+90000,returnId,chunk.chunk_no,now,chunk.payload).run();
  if(!claim.meta.changes)return {state:"wait",retry:3};
  let result={state:"more"};
  try{
    for(let i=0;i<targets.length && result.state==="more";i+=3) {
      const group=targets.slice(i,i+3);
      const outcomes=await Promise.all(group.map(row=>edit(env,row)));
      for(const [idx,outcome] of outcomes.entries()){
        if(outcome.stop)result={state:"stop"};
        if(outcome.retry && result.state!=="stop")result={state:"wait",retry:Math.max(outcome.retry,result.retry||0)};
        if(outcome.state){
          group[idx].returnEdit=outcome.state;
          if(outcome.blue!==undefined)group[idx].returnBlue=outcome.blue;
          if(probe)result={state:outcome.state,blue:outcome.blue};
        }
      }
    }
  } finally {
    const persisted=await env.DB.prepare(`UPDATE telegram_broadcast_chunks SET payload=?,lease=NULL,lease_until=0
      WHERE broadcast_id=? AND chunk_no=? AND done=1 AND lease=? AND payload=?`)
      .bind(JSON.stringify(rows),returnId,chunk.chunk_no,lease,chunk.payload).run();
    if(!persisted.meta.changes)result={state:"wait",retry:4};
  }
  return result;
}
