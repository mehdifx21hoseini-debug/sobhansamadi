import {telegram} from './access.js';
const validId=value=>Number.isSafeInteger(value)&&value>0;
// Message IDs and routing metadata only. Never account fields, questions or passwords.
export function cleanupStore(env){
 let ready;
 const init=()=>ready||=(env.DB.prepare('CREATE TABLE IF NOT EXISTS business_student_messages (connection_id TEXT NOT NULL,student_id TEXT NOT NULL,nonce TEXT NOT NULL,owner_id TEXT NOT NULL,message_id INTEGER NOT NULL,kind TEXT NOT NULL,PRIMARY KEY(connection_id,student_id,message_id))').run());
 const bind=(s)=>[s.connectionId,String(s.student),s.nonce,String(s.owner)];
 return {
  async add(s,messageId,kind){if(!validId(messageId)||!['start','prompt','answer','receipt'].includes(kind))throw Error('Form message unavailable');await init();await env.DB.prepare('INSERT OR IGNORE INTO business_student_messages(connection_id,student_id,nonce,owner_id,message_id,kind) VALUES(?,?,?,?,?,?)').bind(...bind(s),messageId,kind).run();},
  async list(s){await init();return (await env.DB.prepare('SELECT message_id,kind FROM business_student_messages WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=? ORDER BY message_id').bind(...bind(s)).all()).results||[];},
  async receipt(s){await init();return env.DB.prepare("SELECT message_id FROM business_student_messages WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=? AND kind='receipt' ORDER BY message_id DESC LIMIT 1").bind(...bind(s)).first();},
  async forget(s,ids){await init();const safe=[...new Set(ids.filter(validId))];for(let i=0;i<safe.length;i+=100){const part=safe.slice(i,i+100);await env.DB.prepare(`DELETE FROM business_student_messages WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=? AND message_id IN (${part.map(()=>'?').join(',')})`).bind(...bind(s),...part).run();}},
  async forgetDeleted(s,ids){await init();const safe=[...new Set(ids.filter(validId))];for(let i=0;i<safe.length;i+=100){const part=safe.slice(i,i+100);await env.DB.prepare(`DELETE FROM business_student_messages WHERE connection_id=? AND student_id=? AND owner_id=? AND message_id IN (${part.map(()=>'?').join(',')})`).bind(s.connectionId,String(s.student),String(s.owner),...part).run();}},
  async makePrompt(s,messageId){await init();await env.DB.prepare("UPDATE business_student_messages SET kind='prompt' WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=? AND message_id=? AND kind='receipt'").bind(...bind(s),messageId).run();},
  async cleanup(s){
   const rows=(await this.list(s)).filter(row=>row.kind!=='receipt'),ids=rows.map(row=>row.message_id);let removed=0;
   for(let i=0;i<ids.length;i+=100){const chunk=ids.slice(i,i+100),out=await telegram(env,'deleteBusinessMessages',{business_connection_id:s.connectionId,message_ids:chunk});if(!out.ok)return {ok:false,removed,pending:ids.length-removed};await this.forget(s,chunk);removed+=chunk.length;}
   return {ok:true,removed,pending:0};
  }
 };
}
export function cleanupRights(connection){return connection?.rights?.can_delete_sent_messages===true&&connection?.rights?.can_delete_all_messages===true;}
export function receiptKeyboard(nonce,pending=false,copyText=''){
 const button=(text,action)=>({text,callback_data:`BF:${nonce}:0:${action}`}),rows=[];
 if(copyText&&copyText.length<=256)rows.push([{text:'کپی متن نهایی',copy_text:{text:copyText}}]);
 if(pending)rows.push([button('تلاش دوباره','cleanup')]);return {inline_keyboard:rows};
}
