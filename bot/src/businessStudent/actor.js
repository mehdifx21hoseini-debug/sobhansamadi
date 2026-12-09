import {businessAccess,selectedDestination,groupAccess,membership,telegram} from './access.js';
import {createDraft,advance,prompt,accountReceipt,TTL} from './form.js';
import {grantFor} from './commit.js';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export class BusinessStudentSession {
 constructor(env){this.env=env;this.draft=null;this.timer=null;}
 destroy(){if(this.timer)clearTimeout(this.timer);this.timer=null;this.draft=null;}
 arm(){if(this.timer)clearTimeout(this.timer);this.timer=setTimeout(()=>this.destroy(),Math.max(1,this.draft.expiresAt-Date.now()));this.timer?.unref?.();}
 async send(meta,text,reply_markup,parse_mode){return telegram(this.env,'sendMessage',{business_connection_id:meta.connectionId,chat_id:meta.student,text,...(reply_markup?{reply_markup}:{}),...(parse_mode?{parse_mode}:{})});}
 async show(s,error){const p=prompt(s),result=await this.send(s,(error?error+'\n\n':'')+p.text,p.reply_markup);if(result.ok&&Number.isSafeInteger(result.result?.message_id))s.promptMessageId=result.result.message_id;return result;}
 async cancel(meta,status='cancelled'){await this.env.DB.prepare("UPDATE business_student_grants SET status=? WHERE connection_id=? AND student_id=? AND status IN ('active','committing')").bind(status,meta.connectionId,String(meta.student)).run();this.destroy();}
 async handle(body){
  const meta={connectionId:body.connectionId,owner:String(body.owner),student:String(body.student)};
  const connection=await businessAccess(this.env,meta);if(!connection){this.destroy();return json({ok:false,error:'forbidden'},403);}
  if(!Number.isSafeInteger(body.updateId)||body.updateId<1||!Number.isSafeInteger(body.messageId)||body.messageId<1)return json({ok:false,error:'input'},400);
  const ownerAction=body.action==='start'||body.action==='owner_cancel';
  if(String(body.caller)!==(ownerAction?meta.owner:meta.student))return json({ok:false,error:'forbidden'},403);
  if(this.draft&&Date.now()>=this.draft.expiresAt)this.destroy();
  let grant=await grantFor(this.env,meta.connectionId,meta.student);
  if(body.action==='owner_cancel'){if(grant?.status==='submitted'){await this.send(meta,'اطلاعات قبلاً ثبت شده است؛ لغو فرم، حساب ثبت‌شده را حذف نمی‌کند. برای اصلاح با منتور هماهنگ کنید.');return json({ok:true});}await this.cancel(meta);await this.send(meta,'دریافت اطلاعات این حساب توسط منتور لغو شد.');return json({ok:true});}
  if(body.action==='deleted'){
   if(this.draft?.seenMessages?.some(id=>body.deletedIds?.includes(id))){await this.cancel(meta);await this.send(meta,'یکی از پیام‌های فرم حذف شد؛ برای جلوگیری از ثبت اطلاعات قدیمی، فرم لغو شد. از منتور بخواهید دوباره شروع کند.');}
   return json({ok:true});
  }
  if(body.action==='start'){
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
   this.destroy();this.draft=s;this.arm();const sent=await this.show(s);return json({ok:sent.ok,error:sent.ok?undefined:'delivery'});
  }
  const s=this.draft;
  if(!s||!grant||grant.nonce!==s.nonce||grant.owner_id!==meta.owner||s.owner!==meta.owner||s.student!==meta.student||s.connectionId!==meta.connectionId){
   if(body.callback)await this.send(meta,grant?.status==='submitted'?'اطلاعات قبلاً ثبت شده است.':'فرم فعال منقضی شده یا در دسترس نیست؛ از منتور بخواهید دوباره شروع کند.');return json({ok:true,ignored:true});
  }
  if(!['active','committing'].includes(grant.status)){this.destroy();return json({ok:true,ignored:true});}
  const dest=await selectedDestination(this.env,meta.owner);
  if(!dest||String(dest.groupId)!==s.groupId||dest.nonce!==s.groupNonce||!(await groupAccess(this.env,meta.owner,s.groupId,s.groupNonce))?.receive){await this.cancel(meta);return json({ok:false,error:'forbidden'},403);}
  if(!await membership(this.env,meta.owner,meta.student)){await this.send(meta,'برای ادامهٔ فرم باید عضو کانال @sobhanforex باشید. پس از عضویت، دوباره پاسخ دهید یا همان دکمه را بزنید.');return json({ok:false,error:'membership'},403);}
  if(body.callback&&(body.nonce!==s.nonce||body.revision!==s.revision))return json({ok:false,error:'stale'},409);
  if(!body.callback&&(body.messageId<=s.startMessage||body.messageId<=Number(s.promptMessageId||0)||!Number.isSafeInteger(body.date)||body.date*1000<s.createdAt-3000))return json({ok:true,ignored:true});
  if(!body.callback&&body.replyToMessageId&&body.replyToMessageId!==s.promptMessageId){await this.show(s,'لطفاً به آخرین مرحلهٔ فرم پاسخ دهید.');return json({ok:true,ignored:true});}
  if(s.seen.includes(body.updateId)){await this.show(s);return json({ok:true,replayed:true});}
  if(s.locked&&body.action!=='confirm')return json({ok:false,error:'pending_commit'},409);
  const out=advance(s,{action:body.action,text:body.text});
  if(out.cancelled){await this.cancel(meta);await this.send(meta,'فرم لغو شد و اطلاعات موقت پاک شد.');return json({ok:true});}
  if(out.commit){
   s.locked=true;
   const binding=this.env.STUDENT_IMPORT_SESSIONS,actor=binding.get(binding.idFromName('archive:'+s.groupId));
   const response=await actor.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'business_commit',...s,fields:s.fields})}));
   const result=await response.json();
   if(!result.ok){if(['account_conflict','input','forbidden','stale','expired'].includes(result.error))s.locked=false;await this.show(s,result.error==='account_conflict'?'این شماره‌حساب قبلاً با اطلاعات متفاوت ثبت شده است؛ منتور باید آن را بررسی کند. اطلاعات قبلی تغییر نکرد.':'ثبت نهایی انجام نشد؛ دوباره تأیید را بزنید یا با منتور تماس بگیرید.');return json({ok:false,error:result.error},409);}
   const receipt=accountReceipt(s);this.destroy();if(await businessAccess(this.env,meta)&&await membership(this.env,meta.owner,meta.student))await this.send(meta,receipt.text,undefined,receipt.parse_mode);return json({ok:true,saved:true});
  }
  s.seen.push(body.updateId);if(!body.callback)s.seenMessages.push(body.messageId);s.seen=s.seen.slice(-100);s.seenMessages=s.seenMessages.slice(-100);this.arm();await this.show(s,out.error||out.help);return json({ok:true});
 }
}
