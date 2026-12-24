import {followupManagers,ensureFollowupSchema} from './followup.js';
import {ensureSupportRoutes,queueAnsweredSupportCards,waitSupportSlot} from './routes.js';
import {memberFetch} from '../channelMembership.js';
import {EXECUTION} from '../broadcast/adapter.js';

// Display only. Authorization stays tied to the numeric ID and private route.
export function responderLabel(user){
  if(/^[a-zA-Z0-9_]{1,32}$/.test(user?.username||''))return '@'+user.username;
  const name=[user?.first_name,user?.last_name].filter(Boolean).join(' ')
    .replace(/[^\p{L}\p{M}\u200c '-]+/gu,' ').replace(/\s+/g,' ').trim();
  return /\p{L}/u.test(name)?Array.from(name).slice(0,32).join('').trim():null;
}

export const answeredText=label=>label?'✅ توسط ('+label+') پاسخ داده شد':'✅ پاسخ داده شد';
export const answeredSupportKeyboard=(key,label)=>({inline_keyboard:[[{text:answeredText(label),callback_data:'SUPANSWERED:'+key}]]});

// Use the first confirmed delivery of this exact ticket. A failed attempt,
// another case for this student or a later click must not change authorship.
export const firstDelivery=ticket=>`SELECT message_id FROM support_reply_delivery WHERE ticket_id=${ticket} AND status='delivered'
  ORDER BY delivered_at,message_id LIMIT 1`;
export const joinRelay=`LEFT JOIN support_relay_jobs j ON j.crm_message_id=d.message_id
  AND j.ticket_id=d.ticket_id AND j.user_id=d.telegram_user_id AND j.state='delivered'`;
export async function deliveredSupportReply(env,ticketId){
  await ensureSupportRoutes(env);await ensureFollowupSchema(env);
  return env.DB.prepare(`SELECT d.message_id,j.manager_label,j.manager_id FROM support_reply_delivery d
    ${joinRelay} WHERE d.message_id=(${firstDelivery('?')})`).bind(ticketId).first();
}

export async function drainAnsweredSupportCards(env,now=Date.now(),ticketId=null,{reportsOnly=false}={}){
  await ensureSupportRoutes(env);await ensureFollowupSchema(env);
  const allowed=new Set((await followupManagers(env)).map(m=>m.id));
  const {results}=await env.DB.prepare(`WITH eligible AS (SELECT u.*,j.manager_label,
      ROW_NUMBER() OVER (PARTITION BY u.recipient_id ORDER BY
        CASE WHEN u.nonce IS NULL THEN 1 ELSE 0 END,u.message_id DESC) AS recipient_rank
    FROM support_card_updates u
    JOIN support_message_routes r ON r.recipient_id=u.recipient_id AND r.message_id=u.message_id
      AND r.ticket_id=u.ticket_id AND r.kind='manager'
    JOIN support_reply_delivery d ON d.message_id=(${firstDelivery('u.ticket_id')})
    ${joinRelay}
    WHERE ((u.state='pending' AND u.next_try_ms<=?) OR (u.state='updating' AND u.lease_until<=?))
      ${ticketId?'AND u.ticket_id=?':''}
      ${reportsOnly?'AND u.nonce IS NOT NULL':''}
    ) SELECT * FROM eligible
    ORDER BY recipient_rank,CASE WHEN nonce IS NULL THEN 1 ELSE 0 END,next_try_ms,recipient_id,message_id DESC LIMIT 5`)
    .bind(now,now,...(ticketId?[ticketId]:[])).all();
  let attempted=0,updated=0,missing=0,failed=0;const failures=[];
  for(const row of results||[]){
    if(!allowed.has(row.recipient_id)){
      await env.DB.prepare("UPDATE support_card_updates SET state='revoked' WHERE recipient_id=? AND message_id=?")
        .bind(row.recipient_id,row.message_id).run();continue;
    }
    const claim=await env.DB.prepare(`UPDATE support_card_updates SET state='updating',lease_until=?,attempts=attempts+1
      WHERE recipient_id=? AND message_id=? AND ((state='pending' AND next_try_ms<=?) OR
        (state='updating' AND lease_until<=?)) RETURNING attempts`)
      .bind(now+300000,row.recipient_id,row.message_id,now,now).first();
    if(!claim)continue;
    attempted++;
    const method=row.nonce?'editMessageReplyMarkup':'editMessageText';
    const payload={chat_id:row.recipient_id,message_id:row.message_id,
      ...(row.nonce?{reply_markup:answeredSupportKeyboard(row.nonce,row.manager_label)}:{
        text:row.manager_label?answeredText(row.manager_label)+'؛ پاسخ دوباره لازم نیست.':
          '✅ پاسخ این پرونده برای دانشجو ارسال شده است؛ نیازی به پاسخ مجدد نیست.',reply_markup:{inline_keyboard:[]}})};
    let response;
    try{
      if(!await waitSupportSlot(env,row.recipient_id))response={ok:false,parameters:{retry_after:15}};
      else{
        const r=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{
          method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify(payload)});
        response=await r.json();
      }
    }catch{response={ok:false};}
    let done=response?.ok===true || /message is not modified|message to edit not found/i.test(response?.description||'');
    // Telegram can refuse editing a bot message carrying ForceReply. This is
    // only the auxiliary draft prompt: report cards always have a nonce and
    // are preserved. Remove that stale prompt after confirmed delivery.
    if(!done && !row.nonce && /message can.t be edited|message is not editable/i.test(response?.description||'')){
      try{
        const deletion=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/deleteMessage',{
          method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
          body:JSON.stringify({chat_id:row.recipient_id,message_id:row.message_id})});
        const result=await deletion.json();
        done=result.ok===true || /message to delete not found/i.test(result.description||'');
        if(!done)response=result;
      }catch{/* Retry cleanup without ever resending the student's reply. */}
    }
    if(done){
      await env.DB.prepare("UPDATE support_card_updates SET state='done',lease_until=0 WHERE recipient_id=? AND message_id=?")
        .bind(row.recipient_id,row.message_id).run();
      if(/message to edit not found/i.test(response?.description||''))missing++;
      else updated++;
    }else{
      const retry=Math.max(Number(response?.parameters?.retry_after)||0,Math.min(3600,15*2**Math.min(claim.attempts,8)));
      await env.DB.prepare("UPDATE support_card_updates SET state='pending',next_try_ms=?,lease_until=0 WHERE recipient_id=? AND message_id=?")
        .bind(now+retry*1000,row.recipient_id,row.message_id).run();failed++;
      const description=String(response?.description||'');
      failures.push({kind:row.nonce?'report':'draft',code:Number(response?.error_code)||null,
        reason:/can.t be deleted|can.t be edited|not editable/i.test(description)?'not_editable':
          Number(response?.error_code)===429?'rate_limited':Number(response?.error_code)===403?'not_available':'retryable',retry_seconds:retry});
    }
  }
  const remaining=await env.DB.prepare("SELECT COUNT(*) n FROM support_card_updates WHERE state IN ('pending','updating')").first();
  return {attempted,updated,failed,missing,pending:Number(remaining?.n)||0,failures};
}

export async function completeSupportCase(ctx,ticketId){
  try{
    await queueAnsweredSupportCards(ctx.env,ticketId);
    const task=drainAnsweredSupportCards(ctx.env,Date.now(),ticketId).catch(()=>console.error('Support card completion deferred'));
    const execution=ctx.update?.[EXECUTION];
    if(execution?.waitUntil)execution.waitUntil(task);else await task;
  }catch{console.error('Support card completion queued for recovery');}
}

// Reconcile previously delivered replies as well, including the owner's test.
// This authenticated maintenance operation never sends a new student message.
export async function reconcileAnsweredSupportCards(env){
  await ensureFollowupSchema(env);const queued=await queueAnsweredSupportCards(env);
  return {ok:true,queued,...await drainAnsweredSupportCards(env)};
}
