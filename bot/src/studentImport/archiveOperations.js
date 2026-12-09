import {isInvestorAdminId} from './archiveAccess.js';
export const ARCHIVE_REQUIRED_UPDATES=['message','edited_message','callback_query','channel_post','edited_channel_post','my_chat_member','business_connection','business_message','edited_business_message','deleted_business_messages'];
import {OWNER_ID} from '../owner.js';
import {readArchiveConfig,ensureArchiveConfig,archiveConfigKey,hasArchiveKey} from './archiveConfig.js';
import {createArchiveStore} from './archiveStore.js';
import {checkChannelMembership} from '../channelMembership.js';
const api=async(env,method,body)=>{try{const response=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify(body)});return await response.json();}catch{return{ok:false};}};
async function registered(env){
 const result=await env.DB.prepare("SELECT key,value FROM bot_config WHERE key LIKE 'student_group_-%' OR key LIKE 'student_archive_group_-%' ORDER BY key").all();const map=new Map();
 for(const row of result.results||[]){const group=row.key.replace(/^student_(?:archive_)?group_/,'');if(!/^-[1-9][0-9]*$/.test(group))continue;let value=null;try{value=JSON.parse(row.value);}catch{}if(!value)continue;const entry=map.get(group)||{};if(row.key.startsWith('student_archive_'))entry.archive=value;else entry.legacy=value;map.set(group,entry);}
 return [...map].map(([groupId,value])=>({groupId,...value}));
}
export async function archiveInventory(env){
 const rows=await registered(env);return{ok:true,keyConfigured:hasArchiveKey(env),groups:rows.map(r=>({groupId:r.groupId,installed:!!r.archive?.installed,receiving:!!r.archive?.receive,captureMembers:r.archive?.captureMembers===true||r.archive?.captureMembers===1,legacyRegistered:!!r.legacy?.enabled}))};
}
export async function ensureArchiveUpdates(env){
 const info=await api(env,'getWebhookInfo',{});if(!info.ok||!info.result?.url)return{ok:false,error:'webhook_unavailable'};
 const allowed=info.result.allowed_updates;
 if(!Array.isArray(allowed)||!allowed.length||ARCHIVE_REQUIRED_UPDATES.every(type=>allowed.includes(type)))return{ok:true,updated:false,edited_messages:true};
 const types=[...new Set([...allowed,...ARCHIVE_REQUIRED_UPDATES])];
 const response=await api(env,'setWebhook',{url:info.result.url,allowed_updates:types,drop_pending_updates:false,...(env.WEBHOOK_SECRET?{secret_token:env.WEBHOOK_SECRET}:{})});
 return response.ok?{ok:true,updated:true,edited_messages:true}:{ok:false,error:'webhook_update_failed'};
}
export async function upgradeRegisteredArchives(env,after=''){
 if(after&&!/^-[1-9][0-9]*$/.test(after))return{ok:false,error:'invalid_cursor'};
 if(!hasArchiveKey(env))return{ok:false,error:'archive_key_unavailable'};
 const webhook=await ensureArchiveUpdates(env);if(!webhook.ok)return{ok:false,error:webhook.error};
 const rows=await registered(env),todo=rows.filter(r=>!r.archive?.installed&&r.legacy?.enabled&&(!after||r.groupId>after)).sort((a,b)=>a.groupId.localeCompare(b.groupId)),report=[];
 const me=await api(env,'getMe',{});if(!me.ok||!me.result?.id)return{ok:false,error:'bot_identity_unavailable'};
 for(const item of todo.slice(0,5)){
  const owner=String(item.legacy.owner||'');if(!isInvestorAdminId(owner)){report.push({groupId:item.groupId,activated:false,reason:'owner_access'});continue;}
  try{
   const chat=await api(env,'getChat',{chat_id:item.groupId});
   if(!chat.ok||!['group','supergroup'].includes(chat.result?.type)||chat.result.username||chat.result.active_usernames?.length){report.push({groupId:item.groupId,activated:false,reason:'private_group_required'});continue;}
   const user=await api(env,'getChatMember',{chat_id:item.groupId,user_id:owner}),bot=await api(env,'getChatMember',{chat_id:item.groupId,user_id:me.result.id}),channel=await checkChannelMembership(env,owner);
   if(!user.ok||!['administrator','creator'].includes(user.result?.status)||!bot.ok||bot.result?.status!=='administrator'||!channel.member){report.push({groupId:item.groupId,activated:false,reason:'access_check'});continue;}
   const config=await ensureArchiveConfig(env,item.groupId,owner,{receive:true,migrated:true});report.push({groupId:item.groupId,activated:!!config.receive});
  }catch{report.push({groupId:item.groupId,activated:false,reason:'verification_unavailable'});}
 }
 return{ok:true,webhook,activated:report.filter(r=>r.activated).length,checked:report.length,remainingUnprocessed:Math.max(0,todo.length-5),nextAfter:todo.length>5?todo[4].groupId:'',groups:report,telegram_messages_sent:0};
}
export async function selfTestArchive(env){
 if(!hasArchiveKey(env)||!env.STUDENT_IMPORT_SESSIONS)return{ok:false,stage:'configuration'};
 const seed=crypto.getRandomValues(new Uint32Array(1))[0],groupId=String(-8000000000000000-seed),store=createArchiveStore(env);
 let config,stage='configuration';
 const call=async(body)=>{
  const ns=env.STUDENT_IMPORT_SESSIONS,stub=ns.get(ns.idFromName('archive:'+groupId));
  return stub.fetch(new Request('https://student-import.internal/archive',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,scope:'archive',groupId,caller:OWNER_ID,nonce:config.nonce,groupAuthorized:true})}));
 };
 try{
  config=await ensureArchiveConfig(env,groupId,OWNER_ID,{receive:true});
  stage='save';const saved=await(await call({action:'ingest',messageId:1,order:1,text:'Name: Synthetic Student\nPlatform: MT4\nAccount Number: 00123456\nServer: WMMarkets-DEMO\nInvestor Password: Synthetic<&9!',mentor:{id:OWNER_ID,name:'Synthetic Mentor',username:'synthetic_mentor'}})).json();if(!saved.ok)throw 0;
  stage='ignore-unrelated';const ignored=await(await call({action:'ingest',messageId:3,order:3,text:'Name: Synthetic Other\nEmail: synthetic@example.invalid\nPassword: NeverPersistSynthetic9!',mentor:{id:OWNER_ID,name:'Synthetic Mentor'}})).json();if(!ignored.ok||!ignored.ignored||ignored.changed)throw 0;
  stage='read-back';const status=await(await call({action:'status'})).json();if(status.totalRows!==1)throw 0;
  stage='excel';const excel=await call({action:'excel'}),data=new Uint8Array(await excel.arrayBuffer()),xml=new TextDecoder().decode(data);if(data[0]!==80||data[1]!==75||!xml.includes('00123456')||!xml.includes('Synthetic&lt;&amp;9!')||!xml.includes('name="Sources"'))throw 0;
  stage='errors';const savedBad=await(await call({action:'ingest',messageId:2,order:2,text:'Account Number: 00987654\nName: Missing Synthetic Student\nPlatform: MT4\nServer: Demo\nInvestor Password: HiddenSynthetic8!',mentor:{id:OWNER_ID,name:'Synthetic Mentor',username:'synthetic_mentor'}})).json();if(!savedBad.ok)throw 0;
  const errors=await(await call({action:'issues'})).json();if(!errors.ok||errors.errors?.length!==1||JSON.stringify(errors).includes('HiddenSynthetic8!'))throw 0;
  stage='flexible-formats';
  for(const [messageId,text] of [[4,'Name: Synthetic Generic\nAccount Number: 00444444\nPassword: SyntheticGeneric<&9!\nPlatform: MT5\nServer: Synthetic-Demo'],[5,'Synthetic Bare\n00444445\nSyntheticBare9!\nWMMarkets\nDemo\nMT4'],[6,'Synthetic Ambiguous\n00444446\nFirstSynthetic9!\nSecondSynthetic9!\nWMMarkets\nDemo\nMT4']]){
   const saved=await(await call({action:'ingest',messageId,order:messageId,text,mentor:{id:OWNER_ID,name:'Synthetic Mentor'}})).json();if(!saved.ok||!saved.changed)throw 0;
  }
  const flexibleExcel=await call({action:'excel'}),flexibleXml=new TextDecoder().decode(await flexibleExcel.arrayBuffer());
  if(!flexibleXml.includes('SyntheticGeneric&lt;&amp;9!')||!flexibleXml.includes('SyntheticBare9!')||flexibleXml.includes('FirstSynthetic9!')||flexibleXml.includes('SecondSynthetic9!'))throw 0;
  const flexibleErrors=await(await call({action:'issues'})).json();if(flexibleErrors.errors?.length!==2)throw 0;
  stage='short-labels';
  const aliases=await(await call({action:'ingest',messageId:7,order:7,text:'Name: Synthetic\nLast name: Compact\nlog: 00444447\ninvestor pass: SyntheticAlias7##\nMT5: FundedNext-Server\n\nSynthetic Short\nAccount Number: 00444448\npass: SyntheticShort<&8!\nBroker Name: motamed\nServer: WMMarkets-Demo\nPlatform: MT5',mentor:{id:OWNER_ID,name:'Synthetic Mentor'}})).json();if(!aliases.ok||aliases.receivedRows!==2)throw 0;
  const aliasExcel=await call({action:'excel'}),aliasXml=new TextDecoder().decode(await aliasExcel.arrayBuffer());if(!aliasXml.includes('SyntheticAlias7##')||!aliasXml.includes('SyntheticShort&lt;&amp;8!')||!aliasXml.includes('Synthetic Compact')||!aliasXml.includes('FundedNext-Server'))throw 0;
  stage='linked-name-and-candidates';
  const receivedAt=Math.floor(Date.now()/1000);
  const account=await(await call({action:'ingest',messageId:8,order:8,threadId:'55',receivedAt,text:'Account Number: 00444449\nInvestor Password: SyntheticOption1<&9!\nInvestor Password: SyntheticOption2#8!\nServer: Synthetic-Demo\nPlatform: MT5',mentor:{id:OWNER_ID,name:'Synthetic Mentor'}})).json();if(!account.ok)throw 0;
  const name=await(await call({action:'ingest',messageId:9,order:9,threadId:'55',receivedAt:receivedAt+1,replyToMessageId:8,text:'Name: Synthetic Linked',mentor:{id:OWNER_ID,name:'Synthetic Mentor'}})).json();if(!name.ok||!name.changed)throw 0;
  const linkedExport=await call({action:'excel'}),linkedXml=new TextDecoder().decode(await linkedExport.arrayBuffer());if(!linkedXml.includes('Synthetic Linked')||!linkedXml.includes('SyntheticOption1&lt;&amp;9!')||!linkedXml.includes('SyntheticOption2#8!')||!linkedXml.includes('InvestorAlternatives'))throw 0;
  const linkedErrors=await(await call({action:'issues'})).json();if(linkedErrors.summary?.accounts!==8||linkedErrors.summary?.passwordTests!==1||JSON.stringify(linkedErrors).includes('SyntheticOption'))throw 0;
  stage='erase';await store.clear(groupId);if((await store.status(groupId)).totalRows!==0)throw 0;
  return{ok:true,encrypted_persistence:true,accounts_verified:8,linked_name:true,candidate_passwords_preserved:true,unique_accounts:8,short_labels:true,split_names:true,compact_platform_server:true,flexible_formats:true,ambiguous_quarantined:true,excel_password_exact:true,mentor_report:true,minimal_errors:true,irrelevant_ignored:true,test_rows_erased:true,telegram_messages_sent:0};
 }catch{return{ok:false,stage};}
 finally{await store.clear(groupId).catch(()=>{});if(config)await env.DB.prepare('DELETE FROM bot_config WHERE key=? AND json_extract(value,\'$.nonce\')=?').bind(archiveConfigKey(groupId),config.nonce).run().catch(()=>{});}
}
