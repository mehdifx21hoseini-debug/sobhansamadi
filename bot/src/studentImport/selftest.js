import {OWNER_ID} from '../owner.js';
import {SESSION_TTL} from './session.js';
export const importStatus=env=>({configured:!!env.STUDENT_IMPORT_SESSIONS,ttl_seconds:SESSION_TTL/1000,persistence:'memory-only; routing metadata only in D1',platforms:['MT4','MT5']});
// Operational synthetic check: no Telegram API calls, user data or DB writes.
export async function selfTestImport(env){
  if(!env.STUDENT_IMPORT_SESSIONS)return{ok:false,stage:'binding'};
  const nonce=crypto.randomUUID().replace(/-/g,'').slice(0,24),id=env.STUDENT_IMPORT_SESSIONS.idFromName('selftest:'+nonce),stub=env.STUDENT_IMPORT_SESSIONS.get(id);
  const call=async(action,extra={})=>{
    const response=await stub.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner:OWNER_ID,chat:OWNER_ID,nonce,action,...extra})}));return response.json();
  };
  let stage='start';
  try{
    if(!(await call('start',{messageId:1})).ok)throw 0;
    stage='parse';
    const parsed=await call('ingest',{messageId:2,text:'Name: Ali Rezaei\nPlatform: MT5\nAccount Number: 00123456\nServer: WMMarkets-Demo\nInvestor Password: Synthetic<>&9'});
    if(parsed.readyCount!==1||parsed.rows[0]?.login!=='00123456'||JSON.stringify(parsed).includes('Synthetic'))throw 0;
    stage='review';if(!(await call('finish')).ok)throw 0;
    stage='export';const result=await call('export');
    const expected='<pre>Name: Ali Rezaei\nPlatform: MT5\nAccount Number: 00123456\nServer: WMMarkets-Demo\nInvestor Password: Synthetic&lt;&gt;&amp;9</pre>';
    if(result.chunks?.length!==1||result.chunks[0]!==expected)throw 0;
    stage='cancel';if(!(await call('cancel')).cancelled)throw 0;
    stage='erasure';if((await call('peek')).error!=='expired')throw 0;
    return{ok:true,accounts:1,fields:5,leading_zeros:true,html_roundtrip:true,cancel_cleared:true,telegram_messages_sent:0};
  }catch{return{ok:false,stage};}
  finally{await call('cancel').catch(()=>{});}
}


// Synthetic group actor only; does not enroll a real group or contact Telegram.
export async function selfTestGroupImport(env){
  if(!env.STUDENT_IMPORT_SESSIONS)return{ok:false,stage:'binding'};
  const nonce=crypto.randomUUID().replace(/-/g,'').slice(0,24),stub=env.STUDENT_IMPORT_SESSIONS.get(env.STUDENT_IMPORT_SESSIONS.idFromName('group-selftest:'+nonce));
  const call=(action,extra={})=>stub.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner:OWNER_ID,caller:OWNER_ID,chat:'-900001',scope:'group',groupAuthorized:true,nonce,action,...extra})}));
  let stage='start';
  try{
    const begin=await(await call('start',{messageId:1})).json();if(!begin.ok||begin.phase!=='confirm')throw 0;
    stage='consent';if(!(await(await call('confirm')).json()).ok)throw 0;
    stage='parse';
    const row=await(await call('ingest',{messageId:2,text:'Synthetic Student\n00123456\nSyn<&  9!\nWM Markets\nDemo\nMT4'})).json();if(!row.ok||row.readyCount!==1)throw 0;
    stage='excel';const response=await call('excel'),bytes=new Uint8Array(await response.arrayBuffer()),xml=new TextDecoder().decode(bytes);
    if(bytes[0]!==80||bytes[1]!==75||!xml.includes('name="Students"')||!xml.includes('name="Review"')||!xml.includes('name="Guide"')||!xml.includes('00123456')||!xml.includes('Syn&lt;&amp;  9!'))throw 0;
    stage='erase';if(!(await(await call('cancel')).json()).cancelled)throw 0;
    if((await(await call('peek')).json()).error!=='expired')throw 0;
    return{ok:true,accounts:1,columns:8,sheets:3,login_text:true,xml_password_preserved:true,cancel_cleared:true,telegram_messages_sent:0};
  }catch{return{ok:false,stage};}finally{await call('cancel').catch(()=>{});}
}
