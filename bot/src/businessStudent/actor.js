import {handoffStore} from './handoff.js';
import {ACCOUNT_GUIDE_URL,SERVER_GUIDE_URL} from './serverGuide.js';
import {cleanupStore,cleanupRights,receiptKeyboard} from './cleanup.js';
import {businessAccess,selectedDestination,groupAccess,membership,telegram} from './access.js';
import {createDraft,advance,prompt,accountReceipt,TTL} from './form.js';
import {grantFor} from './commit.js';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export class BusinessStudentSession {
 constructor(env){this.env=env;this.messages=cleanupStore(env);this.handoff=handoffStore(env);this.draft=null;this.timer=null;}
 destroy(){if(this.timer)clearTimeout(this.timer);this.timer=null;this.draft=null;}
 arm(){if(this.timer)clearTimeout(this.timer);this.timer=setTimeout(()=>this.destroy(),Math.max(1,this.draft.expiresAt-Date.now()));this.timer?.unref?.();}
 async send(meta,text,reply_markup,parse_mode){return telegram(this.env,'sendMessage',{business_connection_id:meta.connectionId,chat_id:meta.student,text,...(reply_markup?{reply_markup}:{}),...(parse_mode?{parse_mode}:{})});}
 async show(s,error){
  const p=prompt(s),text=(error?error+'\n\n':'')+p.text,guide=s.phase==='login'?ACCOUNT_GUIDE_URL:s.phase==='server'?SERVER_GUIDE_URL:'',desired=guide?'photo':'text',rendered=JSON.stringify([text,p.reply_markup,desired,guide]),previous=s.promptMessageId,raise=s.raisePrompt;
  if(previous&&!raise&&s.promptKind===desired&&(desired!=='photo'||s.promptGuide===guide)&&s.rendered===rendered)return {ok:true,result:{message_id:previous}};
  if(previous&&!raise&&s.promptKind===desired&&(desired!=='photo'||s.promptGuide===guide)){
   const edited=await telegram(this.env,desired==='photo'?'editMessageCaption':'editMessageText',{business_connection_id:s.connectionId,chat_id:s.student,message_id:previous,...(desired==='photo'?{caption:text}:{text}),reply_markup:p.reply_markup});
   if(edited.ok){s.rendered=rendered;return edited;}
  }
  let actual=desired,result;
  if(desired==='photo')result=await telegram(this.env,'sendPhoto',{business_connection_id:s.connectionId,chat_id:s.student,photo:guide,caption:text,reply_markup:p.reply_markup});
  // An unavailable example image must not trap a student or change account data.
  if(!result?.ok){actual='text';const fallback=desired==='photo'?text.replace('نام سرور حساب خودتان را از محل مشخص‌شده در تصویر بنویسید.','نام کامل سرور حساب خودتان را از مشخصات متاتریدر کپی کنید.').replace('شماره‌حساب خودتان را از محل فلش «شماره حساب» بنویسید.','شمارهٔ ورود حساب (Login) را از مشخصات متاتریدر کپی کنید.'):text;result=await this.send(s,fallback,p.reply_markup);}
  if(result.ok&&Number.isSafeInteger(result.result?.message_id)){
   await this.messages.add(s,result.result.message_id,'prompt');s.promptMessageId=result.result.message_id;s.promptKind=actual;s.promptGuide=actual==='photo'?guide:'';s.rendered=rendered;delete s.raisePrompt;
   // Only the superseded bot question is removed during entry. Student answers
   // and the start command remain until a confirmed receipt has been delivered.
   if(previous&&previous!==s.promptMessageId){const removed=await telegram(this.env,'deleteBusinessMessages',{business_connection_id:s.connectionId,message_ids:[previous]});if(removed.ok)await this.messages.forget(s,[previous]);}
  }
  return result;
 }
 async clearForm(s){return this.messages.cleanup(s);}
 async cancelForm(s,text){await this.cancel(s);const sent=await this.send(s,text,receiptKeyboard(s.nonce,true));if(sent.ok&&Number.isSafeInteger(sent.result?.message_id))await this.messages.add(s,sent.result.message_id,'receipt');const cleaned=sent.ok?await this.clearForm(s):{ok:false};if(sent.ok)await telegram(this.env,'editMessageReplyMarkup',{business_connection_id:s.connectionId,chat_id:s.student,message_id:sent.result.message_id,reply_markup:receiptKeyboard(s.nonce,!cleaned.ok)});return json({ok:sent.ok,cancelled:true,cleaned:cleaned.ok});}
 async deliverReceipt(s){
  if(!await businessAccess(this.env,s)||!await membership(this.env,s.owner,s.student))return json({ok:false,error:'forbidden'},403);
  const receipt=accountReceipt(s);let last=await this.messages.receipt(s);
  if(!last&&s.receiptMessageId){await this.messages.add(s,s.receiptMessageId,'receipt');last={message_id:s.receiptMessageId};}
  if(!last){const sent=await this.send(s,receipt.text,receiptKeyboard(s.nonce,true,receipt.block),receipt.parse_mode);if(!sent.ok||!Number.isSafeInteger(sent.result?.message_id))return json({ok:false,error:'receipt_delivery'},503);s.receiptMessageId=sent.result.message_id;await this.messages.add(s,sent.result.message_id,'receipt');last={message_id:sent.result.message_id};}
  await this.handoff.prepare(s,receipt.block,last.message_id);this.destroy();const cleaned=await this.clearForm(s);
  await telegram(this.env,'editMessageReplyMarkup',{business_connection_id:s.connectionId,chat_id:s.student,message_id:last.message_id,reply_markup:receiptKeyboard(s.nonce,!cleaned.ok,receipt.block)});
  return json({ok:true,saved:true,cleaned:cleaned.ok,awaitingStudentSend:true});
 }
 async acceptStudentMessage(meta,body,grant){
  const scope={...meta,nonce:grant.nonce},row=await this.handoff.get(scope);
  if(!row||body.messageId<=row.source_message_id||row.student_message_id&&row.student_message_id!==body.messageId||!await this.handoff.matches(scope,row,body.text))return json({ok:true,ignored:true});
  if(!await membership(this.env,meta.owner,meta.student)||!await groupAccess(this.env,meta.owner,grant.group_id,grant.group_nonce))return json({ok:false,error:'forbidden'},403);
  // The actual user-authored message is already in this same chat. Protect it
  // before making the temporary bot copy eligible for narrowly scoped cleanup.
  await this.messages.add(scope,body.messageId,'receipt');await this.handoff.accept(scope,body.messageId);await this.messages.makePrompt(scope,row.source_message_id);
  const cleaned=await this.clearForm(scope);
  if(!cleaned.ok)await telegram(this.env,'editMessageReplyMarkup',{business_connection_id:meta.connectionId,chat_id:meta.student,message_id:row.source_message_id,reply_markup:receiptKeyboard(scope.nonce,true)});
  return json({ok:true,studentFinal:true,cleaned:cleaned.ok});
 }
 async receiptAction(meta,body,connection){
  if(!body.callback||body.revision!==0||!/^[a-f0-9]{16}$/.test(body.nonce||''))return json({ok:false,error:'forbidden'},403);
  const scope={...meta,nonce:body.nonce},receipt=await this.messages.receipt(scope);
  if(!receipt||receipt.message_id!==body.messageId){const h=body.action==='cleanup'?await this.handoff.get(scope):null;if(!h?.student_message_id||h.source_message_id!==body.messageId)return json({ok:false,error:'forbidden'},403);}
  if(!cleanupRights(connection))return json({ok:false,error:'cleanup_permissions'},403);
  const cleaned=await this.clearForm(scope);if(!cleaned.ok)return json({ok:false,error:'cleanup_failed'},503);
  if(body.action==='delete_receipt'){
   const h=await this.handoff.get(scope);if(h?.student_message_id===body.messageId)return json({ok:false,error:'forbidden'},403);
   const deleted=await telegram(this.env,'deleteBusinessMessages',{business_connection_id:meta.connectionId,message_ids:[receipt.message_id]});
   if(!deleted.ok)return json({ok:false,error:'cleanup_failed'},503);
   await this.messages.forget(scope,[receipt.message_id]);return json({ok:true,deleted:true});
  }
  const completed=await this.handoff.get(scope);if(!completed?.student_message_id)await telegram(this.env,'editMessageReplyMarkup',{business_connection_id:meta.connectionId,chat_id:meta.student,message_id:receipt.message_id,reply_markup:receiptKeyboard(body.nonce)});return json({ok:true,cleaned:true});
 }
 async cancel(meta,status='cancelled'){await this.env.DB.prepare("UPDATE business_student_grants SET status=? WHERE connection_id=? AND student_id=? AND status IN ('active','committing')").bind(status,meta.connectionId,String(meta.student)).run();this.destroy();}
 async handle(body){
  const meta={connectionId:body.connectionId,owner:String(body.owner),student:String(body.student)};
  const connection=await businessAccess(this.env,meta);if(!connection){this.destroy();return json({ok:false,error:'forbidden'},403);}
  if(!Number.isSafeInteger(body.updateId)||body.updateId<1||!Number.isSafeInteger(body.messageId)||body.messageId<1)return json({ok:false,error:'input'},400);
  const ownerAction=body.action==='start'||body.action==='owner_cancel';
  const receiptControl=['cleanup','delete_receipt'].includes(body.action);
  if(receiptControl?![meta.owner,meta.student].includes(String(body.caller)):String(body.caller)!==(ownerAction?meta.owner:meta.student))return json({ok:false,error:'forbidden'},403);
  if(receiptControl)return this.receiptAction(meta,body,connection);
  if(this.draft&&Date.now()>=this.draft.expiresAt)this.destroy();
  let grant=await grantFor(this.env,meta.connectionId,meta.student);
  if(body.action==='text'&&grant?.status==='submitted')return this.acceptStudentMessage(meta,body,grant);
  if(body.action==='owner_cancel'){
   if(grant?.status==='submitted')return json({ok:false,error:'already_submitted'},409);
   if(grant?.status==='committing')return json({ok:false,error:'pending_commit'},409);
   if(!grant)return json({ok:true,ignored:true});
   return this.cancelForm({...meta,nonce:grant.nonce},'فرم لغو شد.');
  }
  if(body.action==='deleted'){
   const tracked=this.draft?await this.messages.list(this.draft):[];
   await this.messages.forgetDeleted(meta,body.deletedIds||[]);
   if(this.draft&&tracked.some(row=>row.kind!=='receipt'&&body.deletedIds?.includes(row.message_id)))return this.cancelForm(this.draft,'فرم لغو شد؛ از منتور بخواهید دوباره شروع کند.');
   return json({ok:true});
  }
  if(body.action==='start'){
   if(!cleanupRights(connection))return json({ok:false,error:'cleanup_permissions'},403);
   if(grant&&body.messageId<=grant.start_message){if(this.draft?.startMessage===body.messageId)await this.show(this.draft);return json({ok:true,replayed:true});}
   // Replacing an unacknowledged commit could hide a successful save.
   if(grant?.status==='committing'){
    const ns=this.env.STUDENT_IMPORT_SESSIONS,stub=ns.get(ns.idFromName('archive:'+grant.group_id));
    const recovered=await(await stub.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'business_commit',...meta,groupId:grant.group_id,nonce:grant.nonce,startUpdate:grant.start_update,recover:true})}))).json();
    if(!recovered.ok)return json({ok:false,error:'pending_commit'},409);
    grant=await grantFor(this.env,meta.connectionId,meta.student);
   }
   const destination=await selectedDestination(this.env,meta.owner);
   if(!destination||!(await groupAccess(this.env,meta.owner,destination.groupId,destination.nonce))?.receive)return json({ok:false,error:'destination'},409);
   if(!await membership(this.env,meta.owner,meta.student)){
    await this.send(meta,'برای تکمیل اطلاعات ابتدا باید عضو کانال @sobhanforex باشید. پس از عضویت، منتور دوباره /student_form را بفرستد.');return json({ok:false,error:'membership'},403);
   }
   const s=createDraft({...meta,groupId:String(destination.groupId),groupNonce:destination.nonce,startUpdate:body.updateId,startMessage:body.messageId,mentorName:[connection.user.first_name,connection.user.last_name].filter(Boolean).join(' '),seenMessages:[]});
   const token=meta.connectionId+':'+meta.student+':'+s.nonce;
   await this.env.DB.batch([
    this.env.DB.prepare('INSERT INTO business_student_sources(token) VALUES(?)').bind(token),
    this.env.DB.prepare("INSERT INTO business_student_grants(connection_id,student_id,owner_id,start_update,start_message,source_id,group_id,group_nonce,nonce,status,expires_at) VALUES(?,?,?,?,?,(SELECT id FROM business_student_sources WHERE token=?),?,?,?,'active',?) ON CONFLICT(connection_id,student_id) DO UPDATE SET owner_id=excluded.owner_id,start_update=excluded.start_update,start_message=excluded.start_message,source_id=excluded.source_id,group_id=excluded.group_id,group_nonce=excluded.group_nonce,nonce=excluded.nonce,status='active',expires_at=excluded.expires_at WHERE excluded.start_message>business_student_grants.start_message").bind(meta.connectionId,meta.student,meta.owner,s.startUpdate,s.startMessage,token,s.groupId,s.groupNonce,s.nonce,s.expiresAt)
   ]);
   const previousScope=grant?.nonce?{...meta,nonce:grant.nonce}:null;
   this.destroy();this.draft=s;this.arm();await this.messages.add(s,s.startMessage,'start');const sent=await this.show(s);if(sent.ok&&previousScope&&(grant.status!=='submitted'||await this.messages.receipt(previousScope)))await this.clearForm(previousScope);return json({ok:sent.ok,error:sent.ok?undefined:'delivery'});
  }
  const s=this.draft;
  if(!s||!grant||grant.nonce!==s.nonce||grant.owner_id!==meta.owner||s.owner!==meta.owner||s.student!==meta.student||s.connectionId!==meta.connectionId){
   if(body.callback&&body.action==='confirm'&&grant?.status==='submitted'&&grant.nonce===body.nonce){const scope={...meta,nonce:grant.nonce},receipt=await this.messages.receipt(scope);if(receipt){const cleaned=await this.clearForm(scope);await telegram(this.env,'editMessageReplyMarkup',{business_connection_id:meta.connectionId,chat_id:meta.student,message_id:receipt.message_id,reply_markup:receiptKeyboard(scope.nonce,!cleaned.ok)});return json({ok:true,saved:true,replayed:true,ignored:true,cleaned:cleaned.ok});}}
   if(body.callback)await this.send(meta,grant?.status==='submitted'?'اطلاعات قبلاً ثبت شده است.':'فرم فعال منقضی شده یا در دسترس نیست؛ از منتور بخواهید دوباره شروع کند.');return json({ok:true,ignored:true});
  }
  if(!['active','committing'].includes(grant.status)&&!(grant.status==='submitted'&&s.locked)){this.destroy();return json({ok:true,ignored:true});}
  const dest=await selectedDestination(this.env,meta.owner);
  if(!dest||String(dest.groupId)!==s.groupId||dest.nonce!==s.groupNonce||!(await groupAccess(this.env,meta.owner,s.groupId,s.groupNonce))?.receive){await this.cancel(meta);return json({ok:false,error:'forbidden'},403);}
  if(!await membership(this.env,meta.owner,meta.student)){await this.send(meta,'برای ادامهٔ فرم باید عضو کانال @sobhanforex باشید. پس از عضویت، دوباره پاسخ دهید یا همان دکمه را بزنید.');return json({ok:false,error:'membership'},403);}
  if(body.callback&&(body.nonce!==s.nonce||body.revision!==s.revision))return json({ok:false,error:'stale'},409);
  if(!body.callback&&(body.messageId<=s.startMessage||body.messageId<=Math.max(Number(s.promptMessageId||0),Number(s.lastAnswerMessageId||0))||!Number.isSafeInteger(body.date)||body.date*1000<s.createdAt-3000))return json({ok:true,ignored:true});
  if(!body.callback&&body.replyToMessageId&&body.replyToMessageId!==s.promptMessageId){await this.show(s,'لطفاً به آخرین مرحلهٔ فرم پاسخ دهید.');return json({ok:true,ignored:true});}
  if(s.seen.includes(body.updateId)){await this.show(s);return json({ok:true,replayed:true});}
  if(s.locked&&body.action!=='confirm')return json({ok:false,error:'pending_commit'},409);
  const out=advance(s,{action:body.action,text:body.text});
  if(out.cancelled)return this.cancelForm(s,'فرم لغو شد.');
  if(out.commit){
   s.locked=true;
   const binding=this.env.STUDENT_IMPORT_SESSIONS,actor=binding.get(binding.idFromName('archive:'+s.groupId));
   const response=await actor.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'business_commit',...s,fields:s.fields})}));
   const result=await response.json();
   if(!result.ok){if(['account_conflict','input','forbidden','stale','expired'].includes(result.error))s.locked=false;await this.show(s,result.error==='account_conflict'?'این شماره‌حساب قبلاً با اطلاعات متفاوت ثبت شده است؛ منتور باید آن را بررسی کند. اطلاعات قبلی تغییر نکرد.':'ثبت نهایی انجام نشد؛ دوباره تأیید را بزنید یا با منتور تماس بگیرید.');return json({ok:false,error:result.error},409);}
   return this.deliverReceipt(s);
  }
  if(!body.callback){s.raisePrompt=true;s.lastAnswerMessageId=body.messageId;if(!out.unrelated){await this.messages.add(s,body.messageId,'answer');s.seenMessages.push(body.messageId);}}
  s.seen.push(body.updateId);s.seen=s.seen.slice(-100);s.seenMessages=s.seenMessages.slice(-100);this.arm();await this.show(s,out.error||out.help);return json({ok:true});
 }
}
