// A keyed digest binds an exact final block to this student/chat. No plaintext
// name, login, server, question or password is stored by this handoff tracker.
const te=new TextEncoder();
const canonical=text=>text.replace(/\r\n?/g,'\n').replace(/^\n+|\n+$/g,'');
export function handoffStore(env){
 let ready;
 const init=()=>ready||=(env.DB.prepare('CREATE TABLE IF NOT EXISTS business_student_handoff (connection_id TEXT NOT NULL,student_id TEXT NOT NULL,owner_id TEXT NOT NULL,nonce TEXT NOT NULL,expected_mac TEXT NOT NULL,expires_at INTEGER NOT NULL,source_message_id INTEGER NOT NULL,student_message_id INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(connection_id,student_id,nonce))').run().catch(()=>{ready=null;throw Error('Student handoff unavailable');}));
 const bind=s=>[s.connectionId,String(s.student),s.nonce,String(s.owner)];
 const roots=()=>[...new Set([env.STUDENT_ARCHIVE_KEY,env.STUDENT_ARCHIVE_PREVIOUS_KEY,env.ADMIN_KEY,env.ECON_EXPORT_KEY].filter(v=>typeof v==='string'&&v))];
 async function mac(root,s,text){
  const key=await crypto.subtle.importKey('raw',te.encode(root),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,te.encode(JSON.stringify(['student-native-handoff-v1',...bind(s),canonical(text)]))))].map(v=>v.toString(16).padStart(2,'0')).join('');
 }
 return {
  async prepare(s,text,sourceId){await init();const root=roots()[0];if(!root||typeof text!=='string'||text.length>4000||!Number.isSafeInteger(sourceId)||sourceId<1)throw Error('Student handoff unavailable');const digest=await mac(root,s,text);await env.DB.prepare('INSERT OR IGNORE INTO business_student_handoff(connection_id,student_id,nonce,owner_id,expected_mac,expires_at,source_message_id) VALUES(?,?,?,?,?,?,?)').bind(...bind(s),digest,Date.now()+30*60*1000,sourceId).run();},
  async get(s){await init();return env.DB.prepare('SELECT expected_mac,expires_at,source_message_id,student_message_id FROM business_student_handoff WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=?').bind(...bind(s)).first();},
  async matches(s,row,text){if(!row||row.expires_at<Date.now()||typeof text!=='string'||text.length>4000)return false;for(const root of roots()){const actual=await mac(root,s,text);let diff=actual.length^row.expected_mac.length;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^row.expected_mac.charCodeAt(i);if(!diff)return true;}return false;},
  async accept(s,messageId){await init();await env.DB.prepare('UPDATE business_student_handoff SET student_message_id=? WHERE connection_id=? AND student_id=? AND nonce=? AND owner_id=? AND (student_message_id=0 OR student_message_id=?)').bind(messageId,...bind(s),messageId).run();}
 };
}
