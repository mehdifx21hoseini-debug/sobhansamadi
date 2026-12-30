import { returnId,checkReturnRecipient,knownInvitation,returnInvitation } from "../content/bookReturnPolicy.js";
import { mediaRestriction,voiceGuide } from '../voices/restrictions.js';
import { inspectChat,destinationUnavailable } from './recipient.js';
import { memberFetch } from '../channelMembership.js';

export const MAX_MESSAGES=3;
export function messagesFor(job) {
  if(job.kind==='bundle') return JSON.parse(job.payload).messages;
  if(job.kind==='text') return [{kind:'text',payload:JSON.parse(job.payload)}];
  return [{kind:'forward',source_chat:job.source_chat,source_message:job.source_message}];
}
export const messageCount=job=>messagesFor(job).length;
export function groupable(messages) {
  return messages.length>1 && messages.every((m,i)=>m.kind==='forward' && m.source_chat===messages[0].source_chat && (!i || m.source_message>messages[i-1].source_message));
}
export async function sendEntry(env,message,chatId,beforeDelivery=null,finalCheck=null) {
  const text=message.kind==='text';
  return send(env,text?'sendMessage':'forwardMessage',text?{...message.payload,chat_id:chatId}:{chat_id:chatId,from_chat_id:message.source_chat,message_id:message.source_message},beforeDelivery,finalCheck);
}
async function send(env,method,payload,beforeDelivery=null,finalCheck=null) {
  const response=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify(payload),
  },beforeDelivery,finalCheck);
  return response.json();
}
export function initParts(row,job) {
  if(!row.parts) row.parts=messagesFor(job).map((_,i)=>({status:i===0 && ['sent','skipped','blocked','failed','uncertain'].includes(row.status)?row.status:'pending',message_id:i===0?row.message_id||null:null}));
}
export function summarize(row) {
  if(row.parts.some(p=>p.status==='pending')) row.status='pending';
  else row.status=['uncertain','failed','blocked','skipped'].find(s=>row.parts.some(p=>p.status===s))||'sent';
  row.message_id=row.parts[0]?.message_id||null;
}
// Each recipient keeps message order; different recipients can overlap.
// Outcomes persist per user, avoiding one pair of D1 writes per message.
export async function attemptRecipient(env,job,row,{isRunning,pace,intervalMs,maxRequests=Infinity,beforeDelivery=null}) {
  const messages=messagesFor(job);
  // Render the current presentation without resetting an in-flight queue.
  const styled=knownInvitation(job);
  if(styled) messages[0].payload=returnInvitation();
  const finish=(extra={})=>{summarize(row);return extra;};
  const blockPending=status=>{for(const part of row.parts)if(part.status==='pending')part.status=status;};
  const grouped=groupable(messages)&&row.parts.every(p=>p.status==='pending');
  const requests=grouped?[{group:true,indices:messages.map((_,i)=>i)}]:messages.map((_,i)=>({group:false,indices:[i]})).filter(r=>row.parts[r.indices[0]].status==='pending');
  for(const request of requests.slice(0,maxRequests)) {
    if (!request.group && row.parts.slice(0, request.indices[0]).some(p => p.status !== 'sent' || !p.message_id)) {
      blockPending('skipped');
      return finish();
    }
    if(!(await isRunning())) return finish({stop:true});
    const started=Date.now();let body;
    // A confirmed refusal is recipient-specific. On a cooldown, resume only
    // the text guidance, never the rejected forward or the rest of the set.
    const part=row.parts[request.indices[0]];
    const notify=()=>send(env,'sendMessage',{chat_id:row.chat_id,text:voiceGuide},beforeDelivery?()=>beforeDelivery(1):null);
    try {
      if(part.voiceHelp) body=await notify();
      else {
        body=request.group
          ?await send(env,'forwardMessages',{chat_id:row.chat_id,from_chat_id:messages[0].source_chat,message_ids:messages.map(m=>m.source_message)},beforeDelivery?()=>beforeDelivery(messages.length):null)
          :await sendEntry(env,messages[request.indices[0]],row.chat_id,beforeDelivery?()=>beforeDelivery(1):null,
            job.id===returnId?()=>checkReturnRecipient(env,job,row):null);
      }
    } catch {
      for(const index of request.indices)row.parts[index].status='uncertain';
      return finish({stop:true});
    }
    let destination;
    if(!part.voiceHelp && !body.ok && !body.membership_required && !body.recipient_unavailable &&
       (request.group || messages[request.indices[0]].kind==='forward')) {
      const rule=await mediaRestriction(body,async()=>{
        destination=await inspectChat(env,row.chat_id);
        return destination.type==='private' && destination.restricted_voice_video;
      });
      if(rule==='voice') {
        part.voiceHelp=true;
        if(!(await isRunning()))return finish({stop:true});
        try { body=await notify(); }
        catch { blockPending('failed');return finish(); }
      }
    }
    if(job.id===returnId && body.excluded) {
      row.excluded=body.excluded;
      blockPending('skipped');
      return finish();
    }
    if(body.broadcast_deferred)return finish({stop:true,deferredAfter:body.retry_after||30});
    if(body.broadcast_stopped)return finish({stop:true});
    if(body.broadcast_retry_after)return finish({stop:true,retryAfter:body.broadcast_retry_after});
    if(body.membership_unavailable || body.error_code===429) return finish({stop:true,retryAfter:Number(body.parameters?.retry_after)||15});
    if(body.recipient_unavailable) {blockPending('blocked');return finish();}
    if(body.membership_required) {blockPending('skipped');return finish();}
    if(/USER_IS_BLOCKED|BOT_(?:IS_)?BLOCKED|INPUT_USER_DEACTIVATED|USER_DEACTIVATED|USER_IS_BOT|bot was blocked|user is deactivated|bot can.t initiate conversation|bot can.t send messages to bots/i.test(body.description||'')) {blockPending('blocked');return finish();}
    if(part.voiceHelp) {
      blockPending('failed');
      if(intervalMs>0) await pace(started,intervalMs*(request.indices.length+1));
      return finish();
    }
    if(!body.ok && [400,403].includes(body.error_code)) {
      // A missing destination must not pause an otherwise valid source for everybody.
      destination??=await inspectChat(env,row.chat_id);
      if(destinationUnavailable(destination)) {blockPending('blocked');return finish();}
      if(destination.unavailable || destination.error_code===429 || destination.error_code>=500)
        return finish({stop:true,retryAfter:destination.retry_after||15});
      const detail=String(body.description||'').replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}/g,'[redacted]').slice(0,180);
      return finish({stop:true,pauseReason:`ارسال یکی از پیام‌ها پذیرفته نشد (کد ${body.error_code}). شرح تلگرام: ${detail}`});
    }
    const ids=request.group && Array.isArray(body.result)?body.result:body.result?.message_id?[body.result]:[];
    for(let n=0;n<request.indices.length;n++) {
      const id=ids[n]?.message_id;
      row.parts[request.indices[n]]={status:body.ok&&id?'sent':'uncertain',message_id:id||null};
      if(styled && body.ok && id) row.returnDesign=245;
    }
    // forwardMessages may skip unavailable sources. Keep uncertainty; never resend the set.
    if(request.group && ids.length!==request.indices.length) row.ambiguous_positions=true;
    if(intervalMs>0) await pace(started,intervalMs*request.indices.length);
    if(request.group && ids.length!==request.indices.length) return finish({stop:true,pauseReason:'تعداد پیام‌های فورواردشده با مجموعه برابر نیست؛ ممکن است یک پست حذف یا محدود شده باشد. پیش از ادامه بررسی کنید.'});
    if(!body.ok || !ids.length) return finish({stop:true});
  }
  return finish();
}
