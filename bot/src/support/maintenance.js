import {followupManagers,followupResponders,ensureFollowupSchema} from './followup.js';
import {ensureSupportRoutes,rememberSupportRoute,waitSupportSlot} from './routes.js';
import {supportCardParts,supportReplyKeyboard,supportCaseReference} from './cards.js';
import {readConfig,writeConfig} from '../content/channel.js';
import {memberFetch} from '../channelMembership.js';
import {createSupportTicket} from '../db.js';
import {OWNER_ID} from '../owner.js';
import {drainSupportNotices} from './conversation.js';
import {answeredSupportKeyboard,deliveredSupportReply,drainAnsweredSupportCards,responderLabel} from './completion.js';

const CURSOR='support_private_cards_v171_cursor';
async function telegram(env,method,body){
  if(!await waitSupportSlot(env,body.chat_id))return{ok:false};
  const response=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});
  return response.json();
}

// Edit old cards as well: removing a profile link only from future messages
// would leave the old contact shortcuts usable in staff chat history.
export async function refreshPrivateSupportCards(env){
  await ensureFollowupSchema(env);await ensureSupportRoutes(env);
  const managers=await followupManagers(env),allowed=managers.map(m=>m.id),responders=new Set((await followupResponders(env)).map(m=>m.id));
  if(!allowed.length)return{ok:true,edited:0,failed:0,more:false};
  let limits;
  try{limits=JSON.parse(await readConfig(env,CURSOR+'_limits')||'null');}catch{}
  if(!limits){
    const snapshot=await env.DB.prepare(`SELECT recipient_id,MAX(message_id) AS message_id FROM (
      SELECT recipient_id,message_id FROM support_message_routes WHERE kind='manager' AND nonce IS NOT NULL
      UNION ALL SELECT recipient_id,message_id FROM support_followup_deliveries WHERE message_id IS NOT NULL
    ) GROUP BY recipient_id`).all();
    limits=Object.fromEntries((snapshot.results||[]).map(r=>[r.recipient_id,r.message_id]));
    await writeConfig(env,CURSOR+'_limits',JSON.stringify(limits));
  }
  let cursor={recipient:'',message:0};try{cursor=JSON.parse(await readConfig(env,CURSOR)||'null')||cursor;}catch{}
  const {results}=await env.DB.prepare(`WITH cards AS (
    SELECT recipient_id,message_id,ticket_id,user_id,cutoff_at,nonce FROM support_message_routes
      WHERE kind='manager' AND nonce IS NOT NULL
    UNION ALL
    SELECT d.recipient_id,d.message_id,
      (SELECT ticket_id FROM crm_support_tickets t WHERE t.telegram_user_id=d.telegram_user_id
        AND julianday(t.created_at)<=julianday(d.cutoff_at) ORDER BY created_at,ticket_id LIMIT 1),
      d.telegram_user_id,d.cutoff_at,d.nonce FROM support_followup_deliveries d
      WHERE d.message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM support_message_routes r
        WHERE r.recipient_id=d.recipient_id AND r.message_id=d.message_id)
  ) SELECT * FROM cards WHERE recipient_id IN (${allowed.map(()=>'?').join(',')}) AND
    message_id <= (SELECT value FROM json_each(?) WHERE key=cards.recipient_id) AND
    (recipient_id>? OR (recipient_id=? AND message_id>?))
    ORDER BY recipient_id,message_id LIMIT 6`).bind(...allowed,JSON.stringify(limits),cursor.recipient,cursor.recipient,cursor.message).all();
  let edited=0,failed=0;
  for(const card of results||[]){
    const t=await env.DB.prepare('SELECT * FROM crm_support_tickets WHERE ticket_id=?').bind(card.ticket_id).first()
      || await env.DB.prepare('SELECT * FROM support_tickets WHERE ticket_id=?').bind(card.ticket_id).first();
    if(!t){failed++;break;}
    const canReply=responders.has(card.recipient_id),parts=await supportCardParts(t,{canReply});
    const delivered=await deliveredSupportReply(env,card.ticket_id);
    const keyboard=delivered?answeredSupportKeyboard(card.nonce,delivered.manager_label):supportReplyKeyboard(card.nonce);
    const markup=canReply && parts.length===1?keyboard:{inline_keyboard:[]};
    let response;
    try{
      response=await telegram(env,'editMessageText',{chat_id:card.recipient_id,message_id:card.message_id,
        text:parts[0],reply_markup:markup});
      if(!response.ok && /no text|caption|not a text/i.test(response.description||'')){
        response=await telegram(env,'editMessageCaption',{chat_id:card.recipient_id,message_id:card.message_id,
          caption:'فایل پیوست سؤال دانشجو؛ متن کامل سؤال در پیام بعدی آمده است.',reply_markup:{inline_keyboard:[]}});
        if(response.ok || /message is not modified/i.test(response.description||''))parts.unshift(null);
      }
    }catch{failed++;break;}
    const unchanged=/message is not modified/i.test(response?.description||'');
    const missing=/message to edit not found/i.test(response?.description||'');
    if(!response?.ok && !unchanged && !missing){failed++;break;}
    if(!missing){
      for(let i=1;i<parts.length;i++){
        const out=await telegram(env,'sendMessage',{chat_id:card.recipient_id,text:parts[i],protect_content:true,
          ...(canReply && i===parts.length-1?{reply_markup:keyboard}:{})});
        if(!out.ok || !out.result?.message_id){failed++;break;}
        await rememberSupportRoute(env,card.recipient_id,out.result.message_id,'manager',card.user_id,t.ticket_id,t.created_at,card.nonce);
      }
      if(failed)break;
      await rememberSupportRoute(env,card.recipient_id,card.message_id,'manager',card.user_id,t.ticket_id,t.created_at,card.nonce);
      edited++;
    }
    cursor={recipient:card.recipient_id,message:card.message_id};
    await writeConfig(env,CURSOR,JSON.stringify(cursor));
  }
  return{ok:failed===0,edited,failed,more:!failed && (results||[]).length===6,cursor};
}

export async function preparePrivateReplyTest(env){
  const responders=await followupResponders(env);
  if(responders.length!==5)return{ok:false,error:'All five support accounts must be verified first'};
  const key='support_reply_preview_171';
  let ticketId=await readConfig(env,key);
  if(!ticketId){
    ticketId=await createSupportTicket(env,{telegram_user_id:OWNER_ID,first_name:'آزمون پشتیبانی',
      message:'این یک سؤال آزمایشی است: نسخهٔ MT5 را چطور از ربات دریافت کنم؟\nلطفاً با دکمهٔ «پاسخ به همین سؤال» یا Reply پاسخ بدهید. پاسخ این آزمایش فقط به پیوی رباتِ مدیر اصلی ارسال می‌شود و مربوط به دانشجوی واقعی نیست.'});
    await writeConfig(env,key,ticketId);
  }
  await ensureSupportRoutes(env);
  const t=await env.DB.prepare('SELECT created_at FROM support_tickets WHERE ticket_id=?').bind(ticketId).first();
  for(const id of responders.map(m=>m.id)){
    await env.DB.prepare(`INSERT OR IGNORE INTO support_notice_jobs(ticket_id,recipient_id,created_at,state)
      VALUES(?,?,?,'fresh')`).bind(ticketId,id,t.created_at).run();
  }
  const result=await drainSupportNotices(env);
  const counts=await env.DB.prepare(`SELECT state,COUNT(*) n FROM support_notice_jobs WHERE ticket_id=? GROUP BY state`).bind(ticketId).all();
  return{ok:true,preview:true,...result,states:counts.results};
}

// Repair one pre-upgrade ticket, identified by the opaque reference printed
// on staff cards. Never accept a responder, recipient or message ID as input.
export async function labelPreviousAnswer(env,reference){
  if(typeof reference!=='string'||!/^SUP-[a-f0-9]{16}$/.test(reference))return {ok:false,reason:'invalid_reference'};
  await ensureSupportRoutes(env);await ensureFollowupSchema(env);
  const {results}=await env.DB.prepare(`SELECT ticket_id FROM support_relay_jobs
    WHERE state='delivered' ORDER BY rowid DESC LIMIT 250`).all();
  let ticketId;
  for(const row of results||[]){
    if(await supportCaseReference(row.ticket_id)===reference){ticketId=row.ticket_id;break;}
  }
  if(!ticketId)return {ok:false,reason:'not_found'};
  const reply=await deliveredSupportReply(env,ticketId);
  if(!reply?.manager_id || !(await followupManagers(env)).some(m=>m.id===reply.manager_id))
    return {ok:false,reason:'unverified_responder'};
  if(!reply.manager_label){
    const chat=await telegram(env,'getChat',{chat_id:reply.manager_id});
    const label=chat.ok && chat.result?.type==='private' && String(chat.result.id)===reply.manager_id &&
      !chat.result.is_bot && responderLabel(chat.result);
    if(!label)return {ok:false,reason:'profile_unavailable'};
    await env.DB.batch([
      env.DB.prepare(`UPDATE support_relay_jobs SET manager_label=? WHERE ticket_id=? AND crm_message_id=?
        AND state='delivered' AND manager_id=? AND manager_label IS NULL`)
        .bind(label,ticketId,reply.message_id,reply.manager_id),
      env.DB.prepare(`UPDATE support_card_updates SET state='pending',next_try_ms=0,attempts=0
        WHERE ticket_id=? AND nonce IS NOT NULL AND state='done' AND changes()=1`).bind(ticketId),
    ]);
  }
  const counts=await drainAnsweredSupportCards(env,Date.now(),ticketId,{reportsOnly:true});
  return {ok:true,attempted:counts.attempted,updated:counts.updated,failed:counts.failed,missing:counts.missing};
}
