import {businessAccess,selectedDestination,groupAccess,membership} from './access.js';
import {createArchiveStore} from '../studentImport/archiveStore.js';
import {validateField,formRecord} from './form.js';
import {reviewRecords} from '../studentImport/parser.js';
export const FORM_MESSAGE_BASE=4000000000000;
export async function ensureGrants(env){await env.DB.batch([
 env.DB.prepare('CREATE TABLE IF NOT EXISTS business_student_sources (id INTEGER PRIMARY KEY AUTOINCREMENT,token TEXT NOT NULL UNIQUE)'),
 env.DB.prepare('CREATE TABLE IF NOT EXISTS business_student_grants (connection_id TEXT NOT NULL,student_id TEXT NOT NULL,owner_id TEXT NOT NULL,start_update INTEGER NOT NULL,start_message INTEGER NOT NULL,source_id INTEGER NOT NULL,group_id TEXT NOT NULL,group_nonce TEXT NOT NULL,nonce TEXT NOT NULL,status TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(connection_id,student_id))')]);}
export async function grantFor(env,connectionId,student){await ensureGrants(env);return env.DB.prepare('SELECT * FROM business_student_grants WHERE connection_id=? AND student_id=?').bind(connectionId,String(student)).first();}
export async function commitBusinessForm(env,body){
 const fail=(error,status=409)=>Response.json({ok:false,error},{status});
 try{
  const {connectionId,owner,student,groupId,nonce,startUpdate,fields}=body;
  if(!await businessAccess(env,{connectionId,owner,student}))return fail('forbidden',403);
  const grant=await grantFor(env,connectionId,student),destination=await selectedDestination(env,owner);
  if(!grant||grant.owner_id!==String(owner)||grant.group_id!==String(groupId)||grant.nonce!==nonce||grant.start_update!==startUpdate||!['active','committing','submitted'].includes(grant.status)||!destination||String(destination.groupId)!==String(groupId)||destination.nonce!==grant.group_nonce)return fail('stale');
  if(grant.expires_at<=Date.now()&&grant.status!=='submitted'&&body.recover!==true)return fail('expired',410);
  const config=await groupAccess(env,owner,groupId,grant.group_nonce);if(!config||!config.receive||!await membership(env,owner,student))return fail('forbidden',403);
  if(grant.status==='submitted')return Response.json({ok:true,saved:true,replayed:true});
  if(body.recover===true){
   if(grant.status!=='committing')return fail('stale');
   const saved=await createArchiveStore(env).hasMessage(groupId,FORM_MESSAGE_BASE+grant.source_id);
   await env.DB.prepare("UPDATE business_student_grants SET status=? WHERE connection_id=? AND student_id=? AND nonce=? AND status='committing'").bind(saved?'submitted':'expired',connectionId,String(student),nonce).run();
   return Response.json({ok:true,recovered:true,saved});
  }
  if(!fields||typeof fields!=='object'||Array.isArray(fields))return fail('input',400);
  for(const field of ['name','latin','platform','broker','type','login','server','password',...(fields.second?['second']:[])]){
   const checked=validateField(field,fields[field],{fields});if(checked.error||checked.value!==fields[field])return fail('input',400);
  }
  const record=formRecord({fields});if(!reviewRecords([record]).ready.length)return fail('input',400);
  const store=createArchiveStore(env),messageId=FORM_MESSAGE_BASE+grant.source_id;
  if(!Number.isSafeInteger(startUpdate)||startUpdate<1||startUpdate>Number.MAX_SAFE_INTEGER-FORM_MESSAGE_BASE)return fail('input',400);
  const previous=await store.findLogin(groupId,record.login);
  const own=previous.filter(row=>Number(row.sourceMessageId)===messageId),others=previous.filter(row=>Number(row.sourceMessageId)!==messageId);
  const same=row=>row.platform===record.platform&&row.server===record.server&&row.latinName===record.latinName&&JSON.stringify([...new Set([row.investorPassword,...(row.investorCandidates||[])].filter(Boolean))].sort())===JSON.stringify([...new Set(record.investorCandidates)].sort());
  if(others.some(row=>!same(row)))return fail('account_conflict');
  // Freeze confirmation before saving. A lost response retries the same immutable
  // encrypted record under a reserved ID; no account or credential is put in SQL metadata.
  await env.DB.prepare("UPDATE business_student_grants SET status='committing' WHERE connection_id=? AND student_id=? AND nonce=? AND status='active'").bind(connectionId,String(student),nonce).run();
  if(!others.length&&!own.length){
   await store.saveMessage({groupId,messageId,order:grant.source_id,rows:[{...record,broker:fields.broker,accountType:fields.type,studentTelegramId:String(student),receivedAt:Math.floor(Date.now()/1000),threadId:'0'}],mentor:{id:String(owner),name:String(body.mentorName||owner).slice(0,160)},origin:{id:String(student)}});
  }else if(own.some(row=>!same(row)))return fail('account_conflict');
  await env.DB.prepare("UPDATE business_student_grants SET status='submitted' WHERE connection_id=? AND student_id=? AND nonce=? AND status='committing'").bind(connectionId,String(student),nonce).run();
  return Response.json({ok:true,saved:true,existing:others.length>0});
 }catch{return fail('unavailable',503);}
}
