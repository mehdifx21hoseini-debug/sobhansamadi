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
