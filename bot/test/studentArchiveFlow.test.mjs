import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {StudentImportSession,SESSION_TTL} from '../src/studentImport/session.js';
import {OWNER_IDS,CERT_ONLY_IDS} from '../src/owner.js';
import {clearAll} from '../src/cache.js';
const OWNER=OWNER_IDS[0],OTHER=OWNER_IDS[1],CHAT='-100987654321',BOT=999,TOKEN='123456:synthetic';
const SECRET='FakeOnly<Investor>&9!';
const TEXT=`Name: Synthetic Student\nPlatform: MT5\nAccount Number: 00123456\nServer: Synthetic-Demo\nInvestor Password: ${SECRET}`;
function actor(env={}){return new StudentImportSession({storage:new Proxy({}, {get(){throw Error('Persistent credentials forbidden');}})},env);}
function environment(){const raw=new DatabaseSync(':memory:');raw.exec(`CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT); CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,current_flow TEXT,current_step TEXT,temp_data TEXT,phone TEXT,intro_progress INTEGER DEFAULT 0,source_first_seen TEXT,last_interaction_at TEXT,blocked_at TEXT)`);const writes=[],actors=new Map();const env={BOT_TOKEN:TOKEN,STUDENT_ARCHIVE_KEY:'synthetic-archive-root',writes,actors,DB:{raw,prepare(sql){let args=[];return {bind(...v){args=v;writes.push({sql,args:[...v]});return this;},async first(){return raw.prepare(sql).get(...args)||null;},async all(){return {results:raw.prepare(sql).all(...args)};},async run(){writes.push({sql,args});return {meta:{changes:Number(raw.prepare(sql).run(...args).changes)}};}};},async batch(items){raw.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());raw.exec('COMMIT');return results;}catch(error){raw.exec('ROLLBACK');throw error;}}},STUDENT_IMPORT_SESSIONS:{idFromName:x=>x,get(id){if(!actors.has(String(id)))actors.set(String(id),actor(env));return {fetch:(r,init)=>actors.get(String(id)).fetch(r instanceof Request?r:new Request(r,init))};}},close(){for(const a of actors.values())a.destroy();raw.close();}};return env;}
function transport(t){const old=globalThis.fetch,calls=[],roles=new Map([[OWNER,'administrator'],[OTHER,'administrator'],[String(BOT),'administrator']]);clearAll();globalThis.fetch=async(url,init={})=>{const method=String(url).split('/').pop();const body=init.body instanceof FormData?Object.fromEntries(init.body):JSON.parse(init.body||'{}');calls.push({method,body});const result=method==='getChatMember'?{status:Number(body.chat_id)>0||String(body.chat_id)!==CHAT&&String(body.chat_id)!=='-100111'?roles.get('channelStatus')||'member':roles.get(String(body.user_id))||'member'}:method==='getMe'?{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'}:method==='getChat'?{id:Number(body.chat_id),type:'supergroup',...(roles.get('chatUsername')?{username:roles.get('chatUsername')}:{})}:{message_id:calls.length,date:0,chat:{id:Number(body.chat_id||CHAT),type:'supergroup'}};return Response.json({ok:true,result});};t.after(()=>{globalThis.fetch=old;clearAll();});return {calls,roles};}
function context(env,{id=OWNER,chat=CHAT,type='supergroup',text,callback,messageId=1,username,anonymous=false,isBot=false}={}){const c={env,from:{id:Number(id),is_bot:isBot,first_name:'Synthetic'},chat:{id:Number(chat),type,...(username?{username}:{})},me:{id:BOT},message:{message_id:messageId,text},api:{setMyCommands:async()=>{},getMe:async()=>({id:BOT}),getChatMember:async(chat,user)=>{const r=await fetch('https://api.telegram.org/bot'+TOKEN+'/getChatMember',{body:JSON.stringify({chat_id:chat,user_id:user})});return (await r.json()).result;}},reply:async()=>({message_id:50}),answerCallbackQuery:async()=>{},editMessageReplyMarkup:async()=>{}};if(anonymous)c.message.sender_chat={id:Number(chat),type};if(callback)c.callbackQuery={id:'q',data:callback,message:{message_id:50,chat:c.chat}};return c;}
async function run(env,options){const {archiveGroupMiddleware}=await import('../src/studentImport/archiveGroup.js');const c=context(env,options);c.from.first_name=options?.name||'Mentor Alpha';c.from.username='synthetic_mentor';c.update={update_id:options?.order||options?.messageId||1};if(options?.origin)c.message.forward_origin=options.origin;if(options?.threadId)c.message.message_thread_id=options.threadId;if(options?.replyTo)c.message.reply_to_message=options.replyTo;if(options?.date)c.message.date=options.date;if(Object.hasOwn(options||{},'caption')){c.message.caption=options.caption;delete c.message.text;}if(options?.edited){c.editedMessage=c.message;delete c.message;}let passed=false;await archiveGroupMiddleware()(c,async()=>{passed=true;});return {...c,passed};}
const buttons=calls=>calls.flatMap(c=>c.body?.reply_markup?.inline_keyboard?.flat()||[]).map(b=>b.callback_data).filter(Boolean);
const config=env=>JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_archive_group_'+CHAT).value);
const cb=(env,action,id=OWNER)=>`SA:${config(env).nonce}:${id}:${action}`;
async function started(env,calls){await run(env,{text:'/investor_excel'});assert.equal(Boolean(config(env).receive),true);}
async function archive(env,action,patch={}){const a=env.actors.get('archive:'+CHAT)||actor(env);return a.fetch(new Request('https://test/',{method:'POST',body:JSON.stringify({scope:'archive',groupId:CHAT,caller:OWNER,nonce:config(env).nonce,groupAuthorized:true,action,...patch})}));}
async function excel(env){const r=await archive(env,'excel');assert.equal(r.status,200);return unzip(new Uint8Array(await r.arrayBuffer()));}
function unzip(bytes){const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),files={};let p=0;while(v.getUint32(p,true)===0x04034b50){assert.equal(v.getUint16(p+8,true),0);const size=v.getUint32(p+18,true),n=v.getUint16(p+26,true),e=v.getUint16(p+28,true),start=p+30+n+e;files[new TextDecoder().decode(bytes.slice(p+30,p+30+n))]=new TextDecoder().decode(bytes.slice(start,start+size));p=start+size;}return files;}
const decode=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const rows=xml=>[...xml.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map(m=>[...m[1].matchAll(/<t xml:space="preserve">(.*?)<\/t>/gs)].map(c=>decode(c[1])));
await test('automatic activation, idempotent install, nine automatic accounts and encrypted SQL bindings',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);
 await run(env,{text:'/investor_excel'});const nonce=config(env).nonce;assert.match(nonce,/^[a-f0-9]{16}$/);assert.equal(Boolean(config(env).receive),true);
 await run(env,{text:'Unrelated discussion',messageId:2});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 await run(env,{callback:cb(env,'on')});await run(env,{text:'/investor_excel'});assert.equal(config(env).nonce,nonce);
 for(let i=0;i<9;i++)await run(env,{text:TEXT.replace('00123456','00'+(700000+i)),messageId:10+i});
 const status=await archive(env,'status').then(r=>r.json());assert.equal(status.totalMessages,9);assert.equal(status.totalRows,9);
 assert.equal(rows((await excel(env))['xl/worksheets/sheet1.xml']).length,10);
 assert.ok(env.actors.has('archive:'+CHAT));assert.ok(!env.actors.has('group:'+CHAT));
 for(const value of [SECRET,'Synthetic Student','Investor Password','00700000'])assert.ok(!JSON.stringify(env.writes).includes(value));
});
await test('legacy configured group auto-migrates even after old temporary-session expiry',async t=>{
 const env=environment();t.after(()=>env.close());transport(t);
 env.DB.raw.prepare('INSERT INTO bot_config(key,value) VALUES(?,?)').run('student_group_'+CHAT,JSON.stringify({enabled:true,owner:OWNER,expiresAt:1}));
 await run(env,{text:TEXT,messageId:2});assert.equal(Boolean(config(env).receive),true);assert.equal(config(env).migrated,true);assert.equal(rows((await excel(env))['xl/worksheets/sheet1.xml']).length,2);
});
await test('every callback binds caller/group; other admin can open their own panel',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 for(const action of ['on','off','excel','issues','status'])for(const identity of [{id:OTHER},{chat:'-100111'},{chat:OWNER,type:'private'}]){
  const before=calls.length;await run(env,{...identity,callback:cb(env,action)});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));assert.equal(Boolean(config(env).receive),true);
 }
 await run(env,{id:OTHER,text:'/investor_excel',messageId:7});assert.ok(buttons(calls).includes(cb(env,'excel',OTHER)));await run(env,{id:OTHER,callback:cb(env,'excel',OTHER)});assert.ok(calls.some(c=>c.method==='sendDocument'));
});
await test('control permissions remain strict after member intake scope expansion',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);
 for(const role of ['owner','bot','registered','outsider','certificate','public','anonymous']){
  const options={};let index;
  if(role==='owner')roles.set(OWNER,'member');if(role==='bot')roles.set(String(BOT),'member');if(role==='registered'){index=OWNER_IDS.indexOf(OWNER);OWNER_IDS.splice(index,1);}if(role==='outsider')options.id='42';if(role==='certificate')options.id=CERT_ONLY_IDS[0];if(role==='public')roles.set('chatUsername','public_group');if(role==='anonymous')options.anonymous=true;
  try{const before=calls.length;for(const action of ['on','off','excel','issues','status'])assert.equal((await run(env,{...options,callback:cb(env,action,options.id||OWNER)})).passed,false);assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));assert.equal(Boolean(config(env).receive),true);assert.equal((await archive(env,'status',{caller:OTHER}).then(r=>r.json())).totalRows,0);}
  finally{roles.set(OWNER,'administrator');roles.set(String(BOT),'administrator');roles.delete('chatUsername');if(index!==undefined)OWNER_IDS.splice(index,0,OWNER);}
 }
});
await test('errors identify actual mentor, not forwarded student; report and Review contain only three fields',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await run(env,{text:TEXT.replace('Synthetic-Demo','Demo'),messageId:20,origin:{type:'user',sender_user:{id:345678,first_name:'Forwarded Student',username:'forwarded_student'}}});
 const r=await archive(env,'issues').then(r=>r.json());assert.equal(r.errors.length,1);const e=r.errors[0];assert.deepEqual(Object.keys(e).sort(),['login','mentor','name']);assert.equal(e.login,'00123456');assert.equal(e.mentor.id,OWNER);assert.equal(e.mentor.name,'Mentor Alpha');
 assert.match(r.pages.join(''),/Account 00123456/);assert.match(r.pages.join(''),/Mentor Alpha/);
 for(const value of [SECRET,'Forwarded Student','345678','Synthetic-Demo','MT5','Investor Password'])assert.ok(!JSON.stringify(r).includes(value));
 const review=rows((await excel(env))['xl/worksheets/sheet2.xml']);assert.deepEqual(review[0],['Name','Login','Mentor']);assert.equal(review[1].length,3);assert.ok(review[1][2].includes(OWNER));
 await run(env,{callback:cb(env,'issues')});assert.ok(calls.some(c=>c.method==='sendMessage'&&c.body.text.includes('Account 00123456')));
});
await test('HTML passwords round-trip; Master discarded, no plaintext D1, no credential RAM or retained Response',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await run(env,{text:TEXT,messageId:30});await run(env,{text:TEXT.replace('00123456','00777777')+'\nMaster Password: SyntheticForbiddenMaster9!',messageId:31});
 const file=await excel(env),students=rows(file['xl/worksheets/sheet1.xml']);assert.equal(students.length,2);assert.equal(students[1][4],SECRET);assert.equal(students[1][7],'');
 for(const value of [TEXT,SECRET,'SyntheticForbiddenMaster9!','Synthetic Student','00123456','Investor Password'])assert.ok(!JSON.stringify(env.writes).includes(value));assert.ok(!JSON.stringify(file).includes('SyntheticForbiddenMaster9!'));
 for(const a of env.actors.values()){assert.equal(a.session,null);assert.equal(a.timer,null);assert.equal(await a.queue,undefined);}
});
await test('cold actor beyond TTL exports persisted archive; stop preserves rows and resume captures',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);await run(env,{text:TEXT,messageId:40});await run(env,{callback:cb(env,'off')});await run(env,{text:TEXT.replace('00123456','00222222'),messageId:41});
 for(const a of env.actors.values())a.destroy();env.actors.clear();const now=Date.now;Date.now=()=>now()+SESSION_TTL*3;
 try{await run(env,{callback:cb(env,'excel')});const document=calls.findLast(c=>c.method==='sendDocument').body.document;assert.equal(rows(unzip(new Uint8Array(await document.arrayBuffer()))['xl/worksheets/sheet1.xml'])[1][4],SECRET);}finally{Date.now=now;}
 assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);await run(env,{callback:cb(env,'on')});await run(env,{text:TEXT.replace('00123456','00222222'),messageId:42});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,2);
});
await test('edit update_id wins and old replay cannot overwrite new password',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await run(env,{text:TEXT,messageId:50,order:100});await run(env,{text:TEXT.replace(SECRET,'SyntheticEdited9!'),messageId:50,order:102,edited:true});await run(env,{text:TEXT,messageId:50,order:101,edited:true});await run(env,{text:TEXT,messageId:50,order:100});
 const out=rows((await excel(env))['xl/worksheets/sheet1.xml']);assert.equal(out.length,2);assert.equal(out[1][4],'SyntheticEdited9!');
});
await test('RPC denies untrusted scope authorization, caller, nonce and mentor spoof for all actions',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 for(const patch of [{groupAuthorized:false},{caller:'42'},{groupId:OWNER},{nonce:'b'.repeat(16)}])for(const action of ['on','off','status','ingest','excel','issues']){const r=await archive(env,action,{...patch,text:TEXT,messageId:3,order:3,mentor:{id:OWNER}});assert.ok(r.status>=400);assert.ok(!(await r.text()).includes(SECRET));}
 assert.equal((await archive(env,'ingest',{text:TEXT,messageId:3,order:3,mentor:{id:OTHER}})).status,403);
});
await test('missing key and backend failures consume input, never log secrets or leak to fallback',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);const logs=[],saved={log:console.log,warn:console.warn,error:console.error};for(const k of Object.keys(saved))console[k]=(...args)=>logs.push(args);
 try{delete env.STUDENT_ARCHIVE_KEY;assert.equal((await run(env,{text:TEXT,messageId:60})).passed,false);assert.equal((await archive(env,'excel')).status,503);env.STUDENT_ARCHIVE_KEY='synthetic-archive-root';env.STUDENT_IMPORT_SESSIONS.get=()=>({fetch:async()=>{throw Error(TEXT);}});assert.equal((await run(env,{text:TEXT,messageId:61})).passed,false);await run(env,{callback:cb(env,'excel')});assert.ok(!JSON.stringify(logs).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!calls.some(c=>c.method==='sendMessage'&&c.body.text.includes(SECRET)));}finally{Object.assign(console,saved);}
});
await test('whole createBot captures text, captions and edits before AI and library routes',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 for(const [id,kind] of [[70,'text'],[71,'caption'],[72,'edited']]){const message={message_id:kind==='edited'?70:id,date:0,chat:{id:Number(CHAT),type:'supergroup'},from:{id:42,is_bot:false,first_name:'Member Mentor'},...(kind==='caption'?{caption:TEXT.replace('00123456','00666666'),document:{file_id:'synthetic-file',file_unique_id:'synthetic-unique'}}:{text:TEXT})};await bot.handleUpdate({update_id:id,[kind==='edited'?'edited_message':'message']:message});}
 assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,2);assert.ok(!calls.some(c=>/getFile|copyMessage|forwardMessage|generateContent/.test(c.method)));assert.ok(!env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE name='content_items'").get());assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('leaving required channel denies input and every callback despite current group admin role',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);roles.set('channelStatus','left');clearAll();
 const before=calls.length;assert.equal((await run(env,{text:TEXT,messageId:80})).passed,false);
 for(const action of ['on','off','excel','issues','status'])await run(env,{callback:cb(env,action)});
 assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 roles.delete('channelStatus');clearAll();await run(env,{text:TEXT,messageId:81});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
});
await test('duplicate on page two is deduplicated against earlier page, not exported again',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 for(let i=0;i<201;i++){
  const login=i===200?'00800000':'00'+(800000+i);
  const r=await archive(env,'ingest',{text:TEXT.replace('00123456',login),messageId:1000+i,order:1000+i,mentor:{id:OWNER,name:'Mentor Alpha',username:'synthetic_mentor'}});assert.equal(r.status,200);
 }
 const first=await archive(env,'excel');assert.equal(first.headers.get('X-Archive-Next'),'');assert.ok(first.headers.get('X-Archive-Generated-At'));assert.equal(rows(unzip(new Uint8Array(await first.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,201);
 const second=await archive(env,'excel',{cursor:'rs.0'});assert.equal(rows(unzip(new Uint8Array(await second.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,201);
});
await test('parallel archive requests serialize and retain no binary Response in actor queue',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const responses=await Promise.all(Array.from({length:8},(_,i)=>archive(env,'ingest',{text:TEXT.replace('00123456','00'+(900000+i)),messageId:2000+i,order:2000+i,mentor:{id:OWNER,name:'Mentor Alpha'}})));
 assert.ok(responses.every(r=>r.status===200));assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,8);
 const exports=await Promise.all([archive(env,'excel'),archive(env,'excel')]);for(const r of exports)assert.equal(rows(unzip(new Uint8Array(await r.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,9);assert.equal(await env.actors.get('archive:'+CHAT).queue,undefined);
});
await test('identified non-owner member ingests with actual mentor ID but cannot access any controls',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);assert.equal(config(env).captureMembers,true);
 await run(env,{id:'42',name:'Member Mentor',text:TEXT.replace('Synthetic-Demo','Demo'),messageId:3000,origin:{type:'user',sender_user:{id:345678,first_name:'Forwarded Student'}}});
 const errors=(await archive(env,'issues').then(r=>r.json())).errors;assert.equal(errors.length,1);assert.equal(errors[0].mentor.id,'42');assert.equal(errors[0].mentor.name,'Member Mentor');assert.equal(errors[0].login,'00123456');
 const before=calls.length;for(const action of ['on','off','excel','issues','status']){
  await run(env,{id:'42',callback:cb(env,action,'42')});await run(env,{id:'42',callback:cb(env,action)});
  assert.equal((await archive(env,action,{caller:'42',senderVerified:true})).status,403);
 }
 await run(env,{id:'42',text:'/investor_excel',messageId:3001});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));assert.ok(!buttons(calls.slice(before)).length);assert.equal(Boolean(config(env).receive),true);
 assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('non-owner ingest RPC requires sender verification and exact caller/mentor match',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const input={caller:'42',messageId:3100,order:3100,text:TEXT,mentor:{id:'42',name:'Member Mentor'}};
 for(const senderVerified of [undefined,false,'true',1])assert.equal((await archive(env,'ingest',{...input,senderVerified})).status,403);
 assert.equal((await archive(env,'ingest',{...input,senderVerified:true,mentor:{id:OWNER}})).status,403);
 assert.equal((await archive(env,'ingest',{...input,senderVerified:true})).status,200);assert.equal(rows((await excel(env))['xl/worksheets/sheet1.xml']).length,2);
});
await test('registered-only configuration filters member intake both controller and actor',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 env.DB.raw.prepare("UPDATE bot_config SET value=json_set(value,'$.captureMembers',json('false')) WHERE key=?").run('student_archive_group_'+CHAT);clearAll();assert.equal(config(env).captureMembers,false);
 assert.equal((await run(env,{id:'42',text:TEXT,messageId:3200})).passed,false);
 assert.equal((await archive(env,'ingest',{caller:'42',senderVerified:true,messageId:3200,order:3200,text:TEXT,mentor:{id:'42'}})).status,403);assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 await run(env,{text:TEXT,messageId:3201});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
});
await test('member cannot enroll unconfigured group via command, data or forged callback',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);
 for(const input of [{text:'/investor_excel'},{text:TEXT},{callback:'SA:'+ 'a'.repeat(16)+':42:on'}])await run(env,{id:'42',...input});
 assert.equal(env.actors.size,0);assert.equal(env.DB.raw.prepare('SELECT count(*) AS n FROM bot_config').get().n,0);assert.ok(!calls.some(c=>c.method==='sendDocument'));
});
await test('member intake rejects left/kicked/restricted nonmember, bot, anonymous, public group and channel leaver',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);
 for(const scenario of ['left','kicked','restricted','bot','anonymous','edited-anonymous','public','bot-admin-loss','channel-left']){
  const options={id:'42',text:TEXT,messageId:3300};
  if(['left','kicked','restricted'].includes(scenario))roles.set('42',scenario);if(scenario==='bot')options.isBot=true;if(scenario==='anonymous'||scenario==='edited-anonymous')options.anonymous=true;if(scenario==='edited-anonymous')options.edited=true;if(scenario==='public')roles.set('chatUsername','public_group');if(scenario==='bot-admin-loss')roles.set(String(BOT),'member');if(scenario==='channel-left')roles.set('channelStatus','left');clearAll();
  try{assert.equal((await run(env,options)).passed,false);assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0,scenario);}
  finally{roles.delete('42');roles.delete('chatUsername');roles.delete('channelStatus');roles.set(String(BOT),'administrator');clearAll();}
 }
 await run(env,{id:'42',text:TEXT,messageId:3301});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
});
await test('first member can migrate a legacy enrollment only after revalidating its registered owner',async t=>{
 for(const scenario of ['valid','missing-owner','unregistered-owner','owner-not-admin','bot-not-admin']){
  const env=environment();t.after(()=>env.close());const {roles}=transport(t);
  env.DB.raw.prepare('INSERT INTO bot_config(key,value) VALUES(?,?)').run('student_group_'+CHAT,JSON.stringify({enabled:true,expiresAt:1,...(scenario==='missing-owner'?{}:{owner:scenario==='unregistered-owner'?'43':OWNER})}));
  if(scenario==='owner-not-admin')roles.set(OWNER,'member');if(scenario==='bot-not-admin')roles.set(String(BOT),'member');
  await run(env,{id:'42',text:TEXT,messageId:3400});
  const stored=env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_archive_group_'+CHAT);
  if(scenario==='valid'){assert.ok(stored);assert.equal(config(env).owner,OWNER);assert.equal(config(env).captureMembers,true);assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);}
  else{assert.equal(stored,undefined,scenario);assert.equal(env.actors.size,0,scenario);}
 }
});
await test('editing credentials into a slash command, blank caption or import command withdraws without opening a panel',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 for(const [offset,edit] of [[0,{text:'/removed'}],[1,{caption:''}],[2,{text:'/investor_excel'}]]){
  const messageId=4000+offset,order=5000+offset*10;
  await run(env,{text:TEXT,messageId,order});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
  const nonce=config(env).nonce,before=calls.length;
  assert.equal((await run(env,{...edit,messageId,order:order+2,edited:true})).passed,false);
  const status=await archive(env,'status').then(r=>r.json());assert.equal(status.totalRows,0);assert.equal(status.totalMessages,0);assert.equal(config(env).nonce,nonce);assert.equal(Boolean(config(env).receive),true);
  assert.equal(buttons(calls.slice(before)).length,0,'edited import command must not execute a panel command');assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));
  await run(env,{text:TEXT,messageId,order});await run(env,{text:TEXT,messageId,order:order+1,edited:true});
  assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0,'late original and older edit cannot resurrect withdrawn data');
  assert.equal(rows((await excel(env))['xl/worksheets/sheet1.xml']).length,1);
 }
 assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('paused edit withdraws old account, does not ingest replacement or resurrect after resume',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await run(env,{text:TEXT,messageId:4100,order:5100});await run(env,{callback:cb(env,'off')});
 await run(env,{text:TEXT.replace('00123456','00333333'),messageId:4100,order:5102,edited:true});
 assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);assert.equal(Boolean(config(env).receive),false);
 await run(env,{callback:cb(env,'on')});await run(env,{text:TEXT,messageId:4100,order:5100});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 await run(env,{text:TEXT,messageId:4101,order:5103});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
});
await test('member policy tightening still permits verified member edit withdrawal, never new ingestion',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await run(env,{id:'42',text:TEXT,messageId:4200,order:5200});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
 env.DB.raw.prepare("UPDATE bot_config SET value=json_set(value,'$.captureMembers',json('false')) WHERE key=?").run('student_archive_group_'+CHAT);clearAll();
 await run(env,{id:'42',text:TEXT.replace('00123456','00444444'),messageId:4200,order:5202,edited:true});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 await run(env,{id:'42',text:TEXT,messageId:4201,order:5203});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 assert.equal((await archive(env,'withdraw',{caller:'42',senderVerified:false,messageId:4201,order:5204})).status,403);
 assert.equal((await archive(env,'withdraw',{caller:'42',senderVerified:true,messageId:4200,order:5204})).status,200);
 for(const action of ['on','off','excel','issues','status'])assert.equal((await archive(env,action,{caller:'42',senderVerified:true})).status,403);
});
await test('whole createBot receives empty edited caption and import-command edits as withdrawals, not new commands',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 for(const [id,edit] of [[4300,{caption:'',document:{file_id:'synthetic-caption',file_unique_id:'synthetic-caption'}}],[4301,{text:'/investor_excel'}]]){
  const base={message_id:id,date:0,chat:{id:Number(CHAT),type:'supergroup'},from:{id:42,is_bot:false,first_name:'Member Mentor'}};
  await bot.handleUpdate({update_id:id*2,message:{...base,text:TEXT}});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
  const before=calls.length;await bot.handleUpdate({update_id:id*2+1,edited_message:{...base,...edit,edit_date:1}});
  assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);assert.equal(buttons(calls.slice(before)).length,0);
  await bot.handleUpdate({update_id:id*2,message:{...base,text:TEXT}});assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 }
 assert.ok(!calls.some(c=>/getFile|copyMessage|forwardMessage|generateContent/.test(c.method)));assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('webhook required update contract includes normal and edited messages for archival withdrawals',async()=>{
 const {REQUIRED_UPDATES}=await import('../src/worker.js');assert.ok(REQUIRED_UPDATES.includes('message'));assert.ok(REQUIRED_UPDATES.includes('edited_message'));
 assert.ok(REQUIRED_UPDATES.includes('channel_post'));assert.ok(REQUIRED_UPDATES.includes('edited_channel_post'));
});
await test('mixed-topic group ignores unrelated files, discussion and non-trading credentials without writes or acknowledgements',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 await archive(env,'status');const before=calls.length,writes=env.writes.length;
 const irrelevant=['جلسه فردا برگزار می‌شود','شماره حساب: 00123456\nموضوع: ثبت نام','Email: synthetic@example.invalid\nPassword: SyntheticOnly8!','Phone: 09123456789\nجلسه فردا','Synthetic Student\n09123456789\nجلسه فردا'];
 let n=6000;for(const text of irrelevant)await run(env,{text,messageId:n++});
 await run(env,{caption:'فایل جزوه جلسه',messageId:n++});
 const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 await bot.handleUpdate({update_id:n,message:{message_id:n++,date:0,chat:{id:Number(CHAT),type:'supergroup'},from:{id:42,is_bot:false,first_name:'Mentor'},caption:'فایل آموزشی جلسه',document:{file_id:'synthetic-unrelated-file',file_unique_id:'synthetic-unrelated'}}});
 assert.equal(env.writes.length,writes);assert.equal(calls.length,before);assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,0);
 const known=env.DB.raw.prepare('SELECT count(*) n FROM student_archive_messages').get().n;
 await run(env,{text:'ویرایش یک پیام نامرتبط',messageId:n++,order:9000,edited:true});
 assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM student_archive_messages').get().n,known);
 assert.ok(!calls.slice(before).some(c=>c.method==='sendMessage'||c.method==='getFile'));
});
await test('removed private import cannot start, cached SI buttons and Investor credentials never enter forms or AI',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);const {createBot}=await import('../src/bot.js');
 const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 for(const [i,text] of ['/import_student','آماده‌سازی اطلاعات دانشجو',TEXT,'Investor Password: NoLoginSynthetic9!'].entries())await bot.handleUpdate({update_id:7000+i,message:{message_id:7000+i,date:0,chat:{id:Number(OWNER),type:'private'},from:{id:Number(OWNER),is_bot:false,first_name:'Admin'},text}});
 assert.equal(env.actors.size,0);assert.ok(!env.DB.raw.prepare('SELECT current_flow FROM user_state WHERE telegram_user_id=?').get(OWNER)?.current_flow);
 assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!calls.some(c=>/generateContent|getFile|sendDocument/.test(c.method)));
 const {ADMIN_COMMANDS}=await import('../src/commands/registry.js');assert.ok(!ADMIN_COMMANDS.some(c=>c.command==='import_student'));assert.ok(ADMIN_COMMANDS.some(c=>c.command==='investor_excel'));
 const {mainMenuKeyboard}=await import('../src/menu.js');const keyboard=await mainMenuKeyboard(null,context(env,{id:OWNER,chat:OWNER,type:'private'}));assert.ok(!JSON.stringify(keyboard).includes('آماده‌سازی اطلاعات دانشجو'));assert.ok(!JSON.stringify(keyboard).includes('دریافت اکسل Investor'));assert.ok(!JSON.stringify(keyboard).includes('فرم دانشجو در پیوی منتور'));
});
await test('private admin one-click export returns full current snapshot and every button rechecks group role',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);await run(env,{text:TEXT,messageId:7100});
 const {archivePrivateMiddleware}=await import('../src/studentImport/archivePrivate.js');
 const invoke=async(options={})=>{const c=context(env,{id:OWNER,chat:OWNER,type:'private',...options});await archivePrivateMiddleware()(c,async()=>assert.fail('Private export cannot fall through'));};
 await invoke({text:'دریافت اکسل Investor'});let document=calls.findLast(c=>c.method==='sendDocument').body.document;
 assert.equal(rows(unzip(new Uint8Array(await document.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,2);assert.match(document.name,/MetaFactory-.*T.*Z.xlsx/);
 await run(env,{text:TEXT.replace('00123456','00999999'),messageId:7101});
 await invoke({text:'/investor_excel'});document=calls.findLast(c=>c.method==='sendDocument').body.document;assert.equal(rows(unzip(new Uint8Array(await document.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,3);
 const callback=`AX:${CHAT}:${config(env).nonce}:${OWNER}:excel`;
 for(const options of [{id:OTHER,chat:OTHER},{callback:'AX:'+CHAT+':'+config(env).nonce+':'+OTHER+':excel'},{chat:OTHER}]){const before=calls.length;await invoke({callback,...options});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));}
 roles.set(OWNER,'member');const before=calls.length;await invoke({callback});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));
});
await test('authorized admin first relevant message automatically enrolls, group member cannot bootstrap it',async t=>{
 const env=environment();t.after(()=>env.close());const {roles}=transport(t);
 await run(env,{id:'42',text:TEXT,messageId:7200});assert.equal(env.actors.size,0);
 roles.set(OWNER,'member');await run(env,{text:TEXT,messageId:7201});assert.equal(env.actors.size,0);
 roles.set(OWNER,'administrator');await run(env,{text:TEXT,messageId:7202});assert.equal(Boolean(config(env).receive),true);assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);
});
await test('two accounts in one relevant message keep order; edited unrelated content removes only that message',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const block=TEXT.replace('Platform: MT5\n','')+'\nPlatform: MT5';
 await run(env,{text:block+'\n\n'+block.replace('00123456','00987654'),messageId:7300,order:7300});
 assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,2);
 await run(env,{text:TEXT.replace('00123456','00888888'),messageId:7301,order:7301});
 await run(env,{text:'جلسه فردا برگزار می‌شود',messageId:7300,order:7302,edited:true});
 assert.equal((await archive(env,'status').then(r=>r.json())).totalRows,1);const out=rows((await excel(env))['xl/worksheets/sheet1.xml']);assert.equal(out[1][2],'00888888');
});

await test('my_chat_member activation requires registered promoting admin and preserves group-only scope',async t=>{
 const env=environment();t.after(()=>env.close());transport(t);const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 const member={chat:{id:Number(CHAT),type:'supergroup'},date:0,old_chat_member:{status:'member',user:{id:BOT,is_bot:true,first_name:'Synthetic'}},new_chat_member:{status:'administrator',user:{id:BOT,is_bot:true,first_name:'Synthetic'}}};
 await bot.handleUpdate({update_id:7400,my_chat_member:{...member,from:{id:42,is_bot:false,first_name:'Unregistered'}}});assert.equal(env.actors.size,0);
 await bot.handleUpdate({update_id:7401,my_chat_member:{...member,from:{id:Number(OWNER),is_bot:false,first_name:'Admin'}}});assert.equal(Boolean(config(env).receive),true);assert.equal(config(env).owner,OWNER);
});
await test('Investor-only operator retains scoped controls while full owners and all other role boundaries stay unchanged',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);
 const LIMITED='6741468260';roles.set(LIMITED,'administrator');
 const {isInvestorAdminId,INVESTOR_ONLY_IDS}=await import('../src/studentImport/archiveAccess.js');
 const {isOwner,isCertAdmin}=await import('../src/owner.js');const {importAdmin,importIdentity}=await import('../src/studentImport/access.js');
 const c=context(env,{id:LIMITED,chat:LIMITED,type:'private'});
 assert.equal(isInvestorAdminId(LIMITED),true);assert.equal(isOwner(c),false);assert.equal(isCertAdmin(c),false);assert.equal(importAdmin(c),false);assert.equal(importIdentity({owner:LIMITED,chat:LIMITED}),false);assert.ok(!OWNER_IDS.includes(LIMITED));
 assert.ok(OWNER_IDS.every(isInvestorAdminId));assert.ok(OWNER_IDS.every(id=>isOwner({from:{id}})));
 await run(env,{text:TEXT,messageId:7500});await run(env,{id:LIMITED,text:'/investor_excel',messageId:7501});
 assert.ok(buttons(calls).includes(cb(env,'excel',LIMITED)));
 await run(env,{id:LIMITED,callback:cb(env,'excel',LIMITED)});assert.ok(calls.some(c=>c.method==='sendDocument'));
 assert.equal((await archive(env,'issues',{caller:LIMITED}).then(r=>r.json())).ok,true);
 assert.equal((await archive(env,'off',{caller:LIMITED}).then(r=>r.json())).ok,true);await archive(env,'on',{caller:LIMITED});
 const index=INVESTOR_ONLY_IDS.indexOf(LIMITED);INVESTOR_ONLY_IDS.splice(index,1);
 try{const before=calls.length;await run(env,{id:LIMITED,callback:cb(env,'excel',LIMITED)});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));assert.equal((await archive(env,'excel',{caller:LIMITED})).status,403);}finally{INVESTOR_ONLY_IDS.splice(index,0,LIMITED);}
});
await test('Investor-only private operator gets current Excel and only the scoped slash menu, never general admin commands',async t=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);const LIMITED='6741468260';roles.set(LIMITED,'administrator');await started(env,calls);await run(env,{text:TEXT,messageId:7600});
 const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});
 let n=7601;const update=async text=>{const id=n++;await bot.handleUpdate({update_id:id,message:{message_id:id,date:0,chat:{id:Number(LIMITED),type:'private'},from:{id:Number(LIMITED),is_bot:false,first_name:'Scoped Operator'},text,...(text.startsWith('/')?{entities:[{type:'bot_command',offset:0,length:text.length}]}:{})}});};
 await update('/investor_excel');const doc=calls.findLast(c=>c.method==='sendDocument');assert.equal(String(doc.body.chat_id),LIMITED);assert.equal(rows(unzip(new Uint8Array(await doc.body.document.arrayBuffer()))['xl/worksheets/sheet1.xml']).length,2);
 const commands=calls.findLast(c=>c.method==='setMyCommands'&&String(c.body.scope?.chat_id)===LIMITED)?.body.commands;assert.deepEqual(commands.map(c=>c.command),['start','help','student_form','investor_excel']);
 const before=calls.length;for(const cmd of ['/broadcast','/broadcast_status','/edit','/diag','/members','/phones','/cert','/certassets'])await update(cmd);
 assert.ok(!calls.slice(before).some(c=>/sendDocument|copyMessage|forwardMessage|generateContent/.test(c.method)));assert.ok(!env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE name='telegram_broadcasts'").get());
 roles.set(LIMITED,'member');const blocked=calls.length;await update('/investor_excel');assert.ok(!calls.slice(blocked).some(c=>c.method==='sendDocument'));
});
await test('forward historical free formats unchanged: confident accounts export, ambiguous and missing logins stay in mentor review',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const samples=[TEXT.replace('Investor Password','رمز'),
 'Synthetic Other\n00987654\nSyntheticBare  9!\nWMMarkets\nDemo\nMT4\nخدمت شما 🌹',
 'Synthetic Ambiguous\n00888888\nFirstSynthetic9!\nSecondSynthetic9!\nWMMarkets\nDemo\nMT4',
 'Name: Synthetic Missing\nInvestor Password: SyntheticMissing9!\nPlatform: MT5\nServer: Synthetic-Demo',
 TEXT.replace('00123456','00777777').replace('Investor Password','Master Password')];
 for(const [i,text] of samples.entries())await run(env,{id:'42',text,messageId:8000+i,order:8000+i,origin:{type:'hidden_user',sender_user_name:'Original Sender'}});
 const status=await archive(env,'status').then(r=>r.json());assert.equal(status.totalMessages,5);assert.equal(status.totalRows,5);
 const exported=rows((await excel(env))['xl/worksheets/sheet1.xml']);assert.equal(exported.length,3);assert.equal(exported[1][4],SECRET);assert.equal(exported[2][4],'SyntheticBare  9!');
 const errors=await archive(env,'issues').then(r=>r.json());assert.equal(errors.errors.length,3);assert.ok(errors.errors.every(row=>row.mentor.id==='42'));assert.ok(errors.errors.some(row=>!row.login));
 for(const password of [SECRET,'SyntheticBare','FirstSynthetic','SecondSynthetic','SyntheticMissing9!'])assert.ok(!JSON.stringify(errors).includes(password));
 assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes('SyntheticMissing9!'));
 assert.ok(!calls.some(c=>c.method==='getFile'));
});
await test('combined copied archive survives sender title, short aliases, separate surname, compact platform/server and old incomplete parse',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const {createArchiveStore}=await import('../src/studentImport/archiveStore.js');
 await createArchiveStore(env).saveMessage({groupId:CHAT,messageId:8999,order:8999,rows:[{originalName:'Synthetic Tester',latinName:'Synthetic Tester',login:'0042682',platform:'MT5',server:'WMMarkets-Demo',investorPassword:'',issues:['نوع رمز مشخص نیست؛ Investor Password را مشخص کنید.']}],mentor:{id:'42',name:'Synthetic Mentor'}});
 const bare='منتورينگ آكادمى ساختگى:\nبه نام خدا 🤍✨\nسارا نوری هستم\nاسم حسابم synthetic alias میاره اسم ایمیلم\n0042680\nSynthetic_03\nWmmarkets\nDemo\nMT5\nخدمت شما 🌹🙏🏻';
 const text=[bare,'synthetic kiani kori\n0042681 شماره حساب Real\n@Synthetic77\nWm markets\nReal-6 wmmarkets\nMT4','Synthetic Tester\nAccount Number: 0042682\npass: Synthetic77<&!\nBroker Name: motamed\nServer: WMMarkets-Demo\nPlatform: MT5','Name: Synthetic\nLast name : Tester\nlog: 0042683\ninvestor pass: Synthetic77##\nMT5: FundedNext-Server',bare].join('\n\n');
 await run(env,{id:'42',text,messageId:9000,order:9000});
 const status=await archive(env,'status').then(r=>r.json());assert.equal(status.totalMessages,2);assert.equal(status.totalRows,6);
 const students=rows((await excel(env))['xl/worksheets/sheet1.xml']);assert.equal(students.length,5);assert.deepEqual(students.slice(1).map(row=>row[2]),['0042680','0042681','0042682','0042683']);assert.equal(students[3][4],'Synthetic77<&!');assert.equal(students[4][3],'FundedNext-Server');
 const errors=await archive(env,'issues').then(r=>r.json());assert.equal(errors.errors.length,0);assert.ok(!JSON.stringify(errors).includes('Synthetic77'));
 assert.ok(!JSON.stringify(env.writes).includes('Synthetic77'));assert.ok(!calls.some(c=>c.method==='getFile'));
});
await test('actual group pipeline links replied name and encrypted candidate options, export deduplicates all known accounts',async t=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const missing=TEXT.replace('Name: Synthetic Student\n','')+'\nInvestor Password: SyntheticOther8!';
 await run(env,{id:'42',text:missing,messageId:10000,order:10000,threadId:77,date:1000,origin:{type:'hidden_user',sender_user_name:'Synthetic Original'}});
 await run(env,{id:'42',text:'سارا نوری',messageId:10001,order:10001,threadId:77,date:1001,replyTo:{message_id:10000,text:missing},origin:{type:'hidden_user',sender_user_name:'Synthetic Original'}});
 const status=await archive(env,'status').then(r=>r.json());assert.equal(status.totalMessages,2);
 const errors=await archive(env,'issues').then(r=>r.json());assert.equal(errors.summary.accounts,1);assert.equal(errors.summary.passwordTests,1);assert.equal(errors.errors[0].name,'سارا نوری');assert.ok(!JSON.stringify(errors).includes('SyntheticOther'));
 const result=await excel(env);assert.ok(result['xl/worksheets/sheet5.xml'].includes('InvestorAlternatives'));assert.ok(result['xl/worksheets/sheet5.xml'].includes('SyntheticOther8!'));
 assert.ok(!JSON.stringify(env.writes).includes('SyntheticOther8!'));assert.ok(!JSON.stringify(env.writes).includes('سارا نوری'));
 await run(env,{id:'42',text:'جلسه فردا برگزار می‌شود',messageId:10001,order:10002,threadId:77,date:1001,edited:true});
 const after=await archive(env,'issues').then(r=>r.json());assert.equal(after.summary.passwordTests,0);assert.equal(after.summary.review,1);
 assert.ok(!calls.some(c=>c.method==='getFile'));
});
