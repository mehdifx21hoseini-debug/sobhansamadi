import {isInvestorAdminId} from './archiveAccess.js';
import {createArchiveStore} from './archiveStore.js';
import {buildArchiveView,buildArchiveWorkbook,errorPages} from './archiveView.js';
import {investorArchiveRows} from './archiveFilter.js';
import {readArchiveConfig,setArchiveReceiving,hasArchiveKey} from './archiveConfig.js';
const result=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function handleArchiveRequest(env,body){
 if(!/^-[1-9][0-9]*$/.test(String(body.groupId))||!/^[1-9][0-9]*$/.test(String(body.caller))||body.groupAuthorized!==true)return result({ok:false,error:'forbidden'},403);
 const config=await readArchiveConfig(env,body.groupId);
 if(!config?.installed||config.nonce!==body.nonce)return result({ok:false,error:'stale'},409);
 if(!isInvestorAdminId(body.caller)&&!(((body.action==='ingest'&&(config.captureMembers===true||config.captureMembers===1))||body.action==='withdraw')&&body.senderVerified===true))return result({ok:false,error:'forbidden'},403);
 if(!hasArchiveKey(env))return result({ok:false,error:'key_unavailable'},503);
 const store=createArchiveStore(env);
 if(body.action==='on'||body.action==='off'){
  if(!await setArchiveReceiving(env,body.groupId,body.nonce,body.action==='on'))return result({ok:false,error:'stale'},409);
  return result({ok:true,receive:body.action==='on',...await store.status(body.groupId)});
 }
 if(body.action==='status')return result({ok:true,receive:!!config.receive,...await store.status(body.groupId)});
 if(body.action==='withdraw'){
  if(!Number.isSafeInteger(body.messageId)||body.messageId<=0||!Number.isSafeInteger(body.order)||body.order<0)return result({ok:false,error:'input'},400);
  if(!await store.hasMessage(body.groupId,body.messageId))return result({ok:true,changed:false,ignored:true});
  const saved=await store.deleteMessage(body.groupId,body.messageId,body.order);
  return result({ok:true,changed:!!saved.changed,removed:true,...await store.status(body.groupId)});
 }
 if(body.action==='ingest'){
  if(!config.receive)return result({ok:false,error:'paused'},409);
  if(typeof body.text!=='string'||body.text.length>12000||!Number.isSafeInteger(body.messageId)||body.messageId<=0||!Number.isSafeInteger(body.order)||body.order<0)return result({ok:false,error:'input'},400);
  if(String(body.mentor?.id)!==String(body.caller))return result({ok:false,error:'forbidden'},403);
  const rows=investorArchiveRows(body.text,body.messageId);
  if(!rows.length){
   if(body.edited===true&&await store.hasMessage(body.groupId,body.messageId)){const saved=await store.deleteMessage(body.groupId,body.messageId,body.order);return result({ok:true,changed:!!saved.changed,removed:true,...await store.status(body.groupId)});}
   return result({ok:true,changed:false,ignored:true});
  }
  let saved;
  for(let attempt=0;attempt<3;attempt++){
    try{saved=await store.saveMessage({groupId:String(body.groupId),messageId:body.messageId,order:body.order,rows,mentor:body.mentor,origin:body.origin});break;}
    catch{if(attempt===2)throw new Error('Student archive unavailable');await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));}
  }
  return result({ok:true,changed:!!saved.changed,receivedRows:rows.length,...await store.status(body.groupId)});
 }
 if(body.action==='issues'||body.action==='excel'){
  const page=await store.readAll(body.groupId);
  const view=buildArchiveView(page),generatedAt=new Date().toISOString();
  if(body.action==='issues')return result({ok:true,errors:view.errors,pages:errorPages(view),nextCursor:view.nextCursor||'',totalRows:view.totalRows,totalMessages:view.totalMessages});
  const bytes=buildArchiveWorkbook(view);
  return new Response(bytes,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Cache-Control':'no-store','X-Archive-Next':view.nextCursor||'','X-Archive-Total':String(view.totalRows||0),'X-Archive-Generated-At':generatedAt}});
 }
 return result({ok:false,error:'invalid'},400);
}
