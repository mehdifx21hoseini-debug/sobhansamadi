import {isInvestorAdminId} from '../studentImport/archiveAccess.js';
import {readConfig,ensureConfig} from '../content/channel.js';
import {readArchiveConfig,hasArchiveKey} from '../studentImport/archiveConfig.js';
import {verifyInvestorGroup} from '../studentImport/group.js';
import {checkChannelMembership} from '../channelMembership.js';
export const destinationKey=owner=>'business_student_destination_'+owner;
export const numericId=value=>/^[1-9]\d{0,15}$/.test(String(value||''))&&Number.isSafeInteger(Number(value));
export async function telegram(env,method,body){
 try{const response=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});const data=await response.json();return data?.ok?{ok:true,result:data.result}:{ok:false};}catch{return {ok:false};}
}
export async function businessAccess(env,{connectionId,owner,student}){
 if(typeof connectionId!=='string'||connectionId.length>200||!numericId(owner)||!numericId(student)||!isInvestorAdminId(owner)||String(owner)===String(student))return null;
 const result=await telegram(env,'getBusinessConnection',{business_connection_id:connectionId}),c=result.result;
 if(!result.ok||c?.id!==connectionId||String(c.user?.id)!==String(owner)||c.user?.is_bot||!c.is_enabled||c.rights?.can_reply!==true)return null;
 return c;
}
export async function selectedDestination(env,owner){try{return JSON.parse(await readConfig(env,destinationKey(owner))||'null');}catch{return null;}}
export async function groupAccess(env,owner,groupId,nonce){
 if(!isInvestorAdminId(owner)||!/^-[1-9]\d{0,15}$/.test(String(groupId))||!hasArchiveKey(env))return null;
 const config=await readArchiveConfig(env,groupId);if(!config?.installed||nonce&&config.nonce!==nonce)return null;
 const me=await telegram(env,'getMe',{});if(!me.ok)return null;
 if(!await verifyInvestorGroup({env,from:{id:Number(owner),is_bot:false},chat:{id:Number(groupId),type:'supergroup'},me:me.result}))return null;
 return config;
}
export async function availableDestinations(env,owner){
 const result=await env.DB.prepare("SELECT key FROM bot_config WHERE key LIKE 'student_archive_group_-%' ORDER BY key").all(),groups=[];
 for(const row of result.results||[]){const groupId=row.key.replace('student_archive_group_',''),config=await groupAccess(env,owner,groupId);if(config)groups.push({groupId,nonce:config.nonce});}return groups;
}
export async function saveDestination(env,owner,value){await ensureConfig(env);await env.DB.prepare('INSERT INTO bot_config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(destinationKey(owner),JSON.stringify(value),new Date().toISOString()).run();}
export async function membership(env,owner,student){const results=await Promise.all([checkChannelMembership(env,owner),checkChannelMembership(env,student)]);return results.every(x=>x.member);}
