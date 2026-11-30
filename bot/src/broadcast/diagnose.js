import { inspectChat,destinationUnavailable,errorSummary } from './recipient.js';
import { messagesFor,groupable } from './bundle.js';
import { checkChannelMembership } from '../channelMembership.js';
import { ensureBroadcastSchema,remaining } from './store.js';

// Diagnostic calls never deliver Telegram content; returned metadata omits private IDs/names/text.
export async function diagnoseBroadcast(env) {
  await ensureBroadcastSchema(env);
  const job=await env.DB.prepare("SELECT * FROM telegram_broadcasts WHERE status IN ('paused','running') ORDER BY created_at DESC LIMIT 1").first();
  if(!job)return{idle:true};
  const chunk=await env.DB.prepare('SELECT payload FROM telegram_broadcast_chunks WHERE broadcast_id=? AND done=0 ORDER BY chunk_no LIMIT 1').bind(job.id).first();
  const recipient=chunk?JSON.parse(chunk.payload).find(r=>['pending','sending'].includes(r.status)):null;
  const entries=messagesFor(job),sourceChecks=[];
  for(const source of [...new Set(entries.filter(m=>m.kind==='forward').map(m=>m.source_chat))]) sourceChecks.push(await inspectChat(env,source));
  const chat=recipient?await inspectChat(env,recipient.chat_id):null;
  const membership=recipient?await checkChannelMembership(env,recipient.chat_id):null;
  return{status:job.status,last_error:errorSummary(job.reason),total:job.total,completed_recipients:job.sent,delivered_messages:job.messages_sent,blocked:job.blocked,skipped:job.skipped,uncertain:job.uncertain,remaining:remaining(job),messages:entries.map(m=>({kind:m.kind})),groupable:groupable(entries),source_chats:sourceChecks,next_recipient_chat:chat,next_recipient_unavailable:chat?destinationUnavailable(chat):null,next_recipient_membership:membership?{member:membership.member,status:membership.status,reason:membership.reason}:null,next_recipient_parts:recipient?.parts?.map(p=>({status:p.status}))||null};
}
