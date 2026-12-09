// Normalized student records only. No raw Telegram text enters this datastore.
const te=new TextEncoder(),td=new TextDecoder();
const FAIL='Student archive unavailable';
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const str=v=>typeof v==='string'?v:'';
const id=v=>{const s=String(v);if(!/^-?\d+$/.test(s)||!Number.isSafeInteger(Number(s)))throw Error(FAIL);return s;};
const num=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error(FAIL);return v;};
function person(v){return {id:v?.id==null?'':id(v.id),name:str(v?.name),username:str(v?.username)};}
function normalize(r,mentor,origin){
 const issues=Array.isArray(r.issues)?r.issues.filter(x=>typeof x==='string'):[];
 // Master declarations are forbidden even when a caller accidentally supplies a value.
 const master=issues.some(x=>/master|مستر|رمز اصلی/i.test(x));
 const out={};for(const k of ['originalName','latinName','platform','login','server','passwordSource','broker','accountType','studentTelegramId'])out[k]=str(r[k]);
 out.investorPassword=master?'':str(r.investorPassword);out.issues=issues;
 if(!master&&Array.isArray(r.investorCandidates))out.investorCandidates=[...new Set(r.investorCandidates.filter(v=>typeof v==='string'&&v.length&&v.length<=3000))];
 if(r.kind==='name')out.kind='name';
 for(const k of ['threadId','replyToMessageId'])if(/^\d+$/.test(String(r[k]||'')))out[k]=String(r[k]);
 if(Number.isSafeInteger(r.receivedAt)&&r.receivedAt>0)out.receivedAt=r.receivedAt;
 if(Array.isArray(r.replyLogins))out.replyLogins=r.replyLogins.filter(v=>typeof v==='string'&&/^\d{4,20}$/.test(v));
 if(r.nameExplicit===true)out.nameExplicit=true;
 if(Number.isSafeInteger(r.messageIndex))out.messageIndex=r.messageIndex;
 out.mentor=person(mentor);if(origin)out.origin=person(origin);
 return out;
}
export function createArchiveStore(env){
 const db=env.DB;let initialized;
 const roots=[env.STUDENT_ARCHIVE_KEY,env.STUDENT_ARCHIVE_PREVIOUS_KEY,env.ADMIN_KEY,env.ECON_EXPORT_KEY].filter(x=>typeof x==='string'&&x.length);
 const current=env.STUDENT_ARCHIVE_KEY||env.ADMIN_KEY||env.ECON_EXPORT_KEY;
 const memo=new Map();
 const safe=fn=>async(...args)=>{try{if(!current||!db)throw Error();return await fn(...args);}catch{throw Error(FAIL);}};
 async function init(){if(!initialized)initialized=db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS student_archive_messages (group_id TEXT NOT NULL,message_id INTEGER NOT NULL,update_order INTEGER NOT NULL,active INTEGER NOT NULL,revision TEXT NOT NULL,PRIMARY KEY(group_id,message_id))'),
 db.prepare('CREATE TABLE IF NOT EXISTS student_archive_items (group_id TEXT NOT NULL,message_id INTEGER NOT NULL,row_no INTEGER NOT NULL,update_order INTEGER NOT NULL,cipherEnvelope TEXT NOT NULL,login_key TEXT NOT NULL,PRIMARY KEY(group_id,message_id,row_no))'),
 db.prepare('CREATE INDEX IF NOT EXISTS student_archive_login ON student_archive_items(group_id,login_key)')]);await initialized;}
 async function keys(root,group){const tag=JSON.stringify([root,group]);if(!memo.has(tag))memo.set(tag,(async()=>{
 const material=await crypto.subtle.importKey('raw',te.encode(root),'HKDF',false,['deriveKey']);
 const derive=(info,algorithm,uses)=>crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:te.encode('student-archive-v1:'+group),info:te.encode(info)},material,algorithm,false,uses);
 const enc=await derive('encryption',{name:'AES-GCM',length:256},['encrypt','decrypt']);
 const mac=await derive('login-index',{name:'HMAC',hash:'SHA-256',length:256},['sign']);
 const kid=b64(await crypto.subtle.digest('SHA-256',te.encode('student-archive-key-id:'+root))).slice(0,16);
 return {enc,mac,kid};})());return memo.get(tag);}
 const aad=(g,m,r,o)=>te.encode(JSON.stringify(['student-archive',1,g,String(m),r,o]));
 async function index(root,g,login){if(!login)return '';const k=await keys(root,g);return b64(await crypto.subtle.sign('HMAC',k.mac,te.encode('login:'+login)));}
 async function encrypt(g,m,r,o,value){const k=await keys(current,g),iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(g,m,r,o)},k.enc,te.encode(JSON.stringify(value)));return JSON.stringify({v:1,kid:k.kid,iv:b64(iv),data:b64(data)});}
 async function decode(g,row){const e=JSON.parse(row.cipherEnvelope);if(e.v!==1)throw Error();let value;
 for(const root of new Set(roots)){const k=await keys(root,g);if(k.kid!==e.kid)continue;try{value=JSON.parse(td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(e.iv),additionalData:aad(g,row.message_id,row.row_no,row.update_order)},k.enc,un64(e.data))));break;}catch{}}
 if(!value)throw Error();return {...value,id:`${row.message_id}.${row.row_no}`,sourceMessageId:String(row.message_id)};}
 async function counts(g){const a=await db.prepare('SELECT COUNT(*) AS n FROM student_archive_messages WHERE group_id=? AND active=1').bind(g).first();const b=await db.prepare('SELECT COUNT(*) AS n FROM student_archive_items WHERE group_id=?').bind(g).first();return {totalMessages:Number(a.n),totalRows:Number(b.n)};}
 async function write({groupId,messageId,order,rows=[],mentor,origin},active){await init();const g=id(groupId),m=id(messageId),o=num(order);if(Number(m)<0||!Array.isArray(rows)||rows.length>1000)throw Error();
 const rev=crypto.randomUUID();const statements=[db.prepare('INSERT INTO student_archive_messages(group_id,message_id,update_order,active,revision) VALUES(?,?,?,?,?) ON CONFLICT(group_id,message_id) DO UPDATE SET update_order=excluded.update_order,active=excluded.active,revision=excluded.revision WHERE excluded.update_order>student_archive_messages.update_order').bind(g,m,o,active,rev),db.prepare('DELETE FROM student_archive_items WHERE group_id=? AND message_id=? AND EXISTS(SELECT 1 FROM student_archive_messages WHERE group_id=? AND message_id=? AND revision=?)').bind(g,m,g,m,rev)];
 const clean=active?rows.map(r=>normalize(r,mentor,origin)):[];
 const encrypted=[];
 for(let r=0;r<clean.length;r++)encrypted.push({row_no:r,cipherEnvelope:await encrypt(g,m,r,o,clean[r]),login_key:await index(current,g,clean[r].login)});
 // One statement regardless of row count; the JSON bind contains no plaintext records.
 statements.push(db.prepare("INSERT INTO student_archive_items(group_id,message_id,row_no,update_order,cipherEnvelope,login_key) SELECT ?,?,json_extract(j.value,'$.row_no'),?,json_extract(j.value,'$.cipherEnvelope'),json_extract(j.value,'$.login_key') FROM json_each(?) AS j WHERE EXISTS(SELECT 1 FROM student_archive_messages WHERE group_id=? AND message_id=? AND revision=?)").bind(g,m,o,JSON.stringify(encrypted),g,m,rev));
 const result=await db.batch(statements);const changed=Number(result[0]?.meta?.changes||0)>0;return {changed,rows:changed?clean.length:0,count:(await counts(g)).totalRows};}
 return {
 saveMessage:safe(input=>write(input,1)),
 findLogin:safe(async(groupId,login)=>{await init();const g=id(groupId);if(!/^\d{4,20}$/.test(login))throw Error();const indexes=[...new Set(await Promise.all([...new Set(roots)].map(root=>index(root,g,login))))];const found=(await db.prepare(`SELECT * FROM student_archive_items WHERE group_id=? AND login_key IN (${indexes.map(()=>'?').join(',')}) ORDER BY message_id,row_no`).bind(g,...indexes).all()).results;return Promise.all(found.map(row=>decode(g,row)));}),
 deleteMessage:safe((groupId,messageId,order)=>write({groupId,messageId,order},0)),
 hasMessage:safe(async(groupId,messageId)=>{await init();return !!await db.prepare('SELECT message_id FROM student_archive_messages WHERE group_id=? AND message_id=?').bind(id(groupId),id(messageId)).first();}),
 readWindow:safe(async(groupId,before)=>{await init();const g=id(groupId),m=num(before);const found=(await db.prepare('SELECT * FROM student_archive_items WHERE group_id=? AND message_id<? AND message_id>=? ORDER BY message_id,row_no').bind(g,m,Math.max(1,m-5)).all()).results;return Promise.all(found.map(row=>decode(g,row)));}),
 readAll:safe(async groupId=>{await init();const g=id(groupId),rows=[];let m=-1,r=-1;
  while(true){const found=(await db.prepare('SELECT * FROM student_archive_items WHERE group_id=? AND (message_id>? OR (message_id=? AND row_no>?)) ORDER BY message_id,row_no LIMIT 200').bind(g,m,m,r).all()).results;
   rows.push(...await Promise.all(found.map(row=>decode(g,row))));if(found.length<200)break;const last=found.at(-1);m=Number(last.message_id);r=last.row_no;}
  return {rows,related:rows,nextCursor:'',...await counts(g)};
 }),
 status:safe(async groupId=>{await init();return counts(id(groupId));}),
 clear:safe(async groupId=>{await init();const g=id(groupId);await db.batch([db.prepare('DELETE FROM student_archive_items WHERE group_id=?').bind(g),db.prepare('DELETE FROM student_archive_messages WHERE group_id=?').bind(g)]);return {changed:true,rows:0,count:0};}),
 readPage:safe(async(groupId,cursor='',pageSize=200)=>{await init();const g=id(groupId);let m=-1,r=-1;
 if(cursor){if(!/^[0-9a-z]+\.[0-9a-z]+$/.test(cursor))throw Error();[m,r]=cursor.split('.').map(x=>num(parseInt(x,36)));}
 const size=Math.max(1,Math.min(200,Math.floor(Number(pageSize)||200)));
 const found=(await db.prepare('SELECT * FROM student_archive_items WHERE group_id=? AND (message_id>? OR (message_id=? AND row_no>?)) ORDER BY message_id,row_no LIMIT ?').bind(g,m,m,r,size+1).all()).results;
 const page=found.slice(0,size),rows=await Promise.all(page.map(x=>decode(g,x)));const indexes=new Set();
 for(const row of rows)if(row.login)for(const root of new Set(roots))indexes.add(await index(root,g,row.login));
 const relatedMap=new Map();const list=[...indexes];for(let i=0;i<list.length;i+=80){const chunk=list.slice(i,i+80);const matches=(await db.prepare(`SELECT * FROM student_archive_items WHERE group_id=? AND login_key IN (${chunk.map(()=>'?').join(',')}) ORDER BY message_id,row_no`).bind(g,...chunk).all()).results;for(const match of matches){const v=await decode(g,match);relatedMap.set(v.id,v);}}
 const last=page.at(-1);return {rows,related:[...relatedMap.values()],nextCursor:found.length>size?`${Number(last.message_id).toString(36)}.${last.row_no.toString(36)}`:'',...await counts(g)};
 })
 };
}
