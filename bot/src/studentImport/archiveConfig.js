import {readConfig,ensureConfig} from '../content/channel.js';
export const archiveConfigKey=group=>'student_archive_group_'+group;
export const hasArchiveKey=env=>!!(env.STUDENT_ARCHIVE_KEY||env.ADMIN_KEY||env.ECON_EXPORT_KEY);
export async function readArchiveConfig(env,group){let value=null;try{value=JSON.parse(await readConfig(env,archiveConfigKey(group))||'null');}catch{}return value;}
export async function ensureArchiveConfig(env,group,owner,{receive=false,migrated=false}={}){
 if(!/^-[1-9][0-9]*$/.test(String(group))||!hasArchiveKey(env))throw new Error('Student archive unavailable');
 await ensureConfig(env);const config={version:1,installed:true,receive,captureMembers:true,owner:String(owner),nonce:crypto.randomUUID().replace(/-/g,'').slice(0,16),createdAt:new Date().toISOString(),migrated,lastNoticeAt:0};
 await env.DB.prepare('INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES(?,?,?)').bind(archiveConfigKey(group),JSON.stringify(config),new Date().toISOString()).run();
 const stored=await readArchiveConfig(env,group);if(!stored?.nonce)throw new Error('Student archive unavailable');return stored;
}
export async function setArchiveReceiving(env,group,nonce,receive){
 const result=await env.DB.prepare(`UPDATE bot_config SET value=json_set(value,'$.receive',?,'$.updatedAt',?),updated_at=? WHERE key=? AND json_extract(value,'$.nonce')=?`)
  .bind(receive?1:0,new Date().toISOString(),new Date().toISOString(),archiveConfigKey(group),nonce).run();
 return Number(result.meta?.changes)>0;
}
export async function claimArchiveNotice(env,group,nonce){
 const now=Date.now();const result=await env.DB.prepare(`UPDATE bot_config SET value=json_set(value,'$.lastNoticeAt',?) WHERE key=? AND json_extract(value,'$.nonce')=? AND COALESCE(CAST(json_extract(value,'$.lastNoticeAt') AS INTEGER),0)<=?`)
  .bind(now,archiveConfigKey(group),nonce,now-10000).run();return Number(result.meta?.changes)>0;
}
