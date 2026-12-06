import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {StudentImportSession,SESSION_TTL} from '../src/studentImport/session.js';
import {OWNER_IDS,CERT_ONLY_IDS} from '../src/owner.js';
import {clearAll} from '../src/cache.js';
const OWNER=OWNER_IDS[0],OTHER=OWNER_IDS[1],CHAT='-100987654321',BOT=999,NONCE='a'.repeat(24),TOKEN='123456:synthetic';
const SECRET='FakeOnly<Investor>&9!';
const TEXT=`Name: Synthetic Student\nPlatform: MT5\nAccount Number: 00123456\nServer: Synthetic-Demo\nInvestor Password: ${SECRET}`;
function actor(env={}){return new StudentImportSession({storage:new Proxy({}, {get(){throw Error('Persistent credentials forbidden');}})},env);}
async function request(a,patch={}){return a.fetch(new Request('https://test/',{method:'POST',body:JSON.stringify({owner:OWNER,caller:OWNER,chat:CHAT,scope:'group',groupAuthorized:true,nonce:NONCE,...patch})}));}
async function json(a,patch){const r=await request(a,patch);return {status:r.status,...await r.json()};}
function environment(){const raw=new DatabaseSync(':memory:');raw.exec(`CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT); CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,current_flow TEXT,current_step TEXT,temp_data TEXT,phone TEXT,intro_progress INTEGER DEFAULT 0,source_first_seen TEXT,last_interaction_at TEXT,blocked_at TEXT)`);const writes=[],actors=new Map();const env={BOT_TOKEN:TOKEN,writes,actors,DB:{raw,prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return raw.prepare(sql).get(...args)||null;},async all(){return {results:raw.prepare(sql).all(...args)};},async run(){writes.push({sql,args});return {meta:{changes:Number(raw.prepare(sql).run(...args).changes)}};}};},async batch(items){return Promise.all(items.map(s=>s.run()));}},STUDENT_IMPORT_SESSIONS:{idFromName:x=>x,get(id){if(!actors.has(String(id)))actors.set(String(id),actor(env));return {fetch:(r,init)=>actors.get(String(id)).fetch(r instanceof Request?r:new Request(r,init))};}},close(){for(const a of actors.values())a.destroy();raw.close();}};return env;}
function transport(t){const old=globalThis.fetch,calls=[],roles=new Map([[OWNER,'administrator'],[OTHER,'administrator'],[String(BOT),'administrator']]);clearAll();globalThis.fetch=async(url,init={})=>{const method=String(url).split('/').pop();const body=init.body instanceof FormData?Object.fromEntries(init.body):JSON.parse(init.body||'{}');calls.push({method,body});const result=method==='getChatMember'?{status:roles.get(String(body.user_id))||'member'}:method==='getMe'?{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'}:method==='getChat'?{id:Number(body.chat_id),type:'supergroup',...(roles.get('chatUsername')?{username:roles.get('chatUsername')}:{})}:{message_id:calls.length,date:0,chat:{id:Number(body.chat_id||CHAT),type:'supergroup'}};return Response.json({ok:true,result});};t.after(()=>{globalThis.fetch=old;clearAll();});return {calls,roles};}
function context(env,{id=OWNER,chat=CHAT,type='supergroup',text,callback,messageId=1,username,anonymous=false}={}){const c={env,from:{id:Number(id),is_bot:false,first_name:'Synthetic'},chat:{id:Number(chat),type,...(username?{username}:{})},me:{id:BOT},message:{message_id:messageId,text},api:{getMe:async()=>({id:BOT}),getChatMember:async(chat,user)=>{const r=await fetch('https://api.telegram.org/bot'+TOKEN+'/getChatMember',{body:JSON.stringify({chat_id:chat,user_id:user})});return (await r.json()).result;}},reply:async()=>({message_id:50}),answerCallbackQuery:async()=>{},editMessageReplyMarkup:async()=>{}};if(anonymous)c.message.sender_chat={id:Number(chat),type};if(callback)c.callbackQuery={id:'q',data:callback,message:{message_id:50,chat:c.chat}};return c;}
async function run(env,options){const {groupImportMiddleware}=await import('../src/studentImport/group.js');const c=context(env,options);let passed=false;await groupImportMiddleware()(c,async()=>{passed=true;});return {...c,passed};}
const buttons=calls=>calls.flatMap(c=>c.body?.reply_markup?.inline_keyboard?.flat()||[]).map(b=>b.callback_data).filter(Boolean);
async function started(env,calls){await run(env,{text:'/import_student'});const confirm=buttons(calls).findLast(b=>b.endsWith(':confirm'));assert.ok(confirm,'explicit receive confirmation required');await run(env,{callback:confirm});}
function unzip(bytes){const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),files={};let p=0;while(v.getUint32(p,true)===0x04034b50){assert.equal(v.getUint16(p+8,true),0);const size=v.getUint32(p+18,true),n=v.getUint16(p+26,true),e=v.getUint16(p+28,true),start=p+30+n+e;files[new TextDecoder().decode(bytes.slice(p+30,p+30+n))]=new TextDecoder().decode(bytes.slice(start,start+size));p=start+size;}return files;}
const decode=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const rows=xml=>[...xml.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map(m=>[...m[1].matchAll(/<t xml:space="preserve">(.*?)<\/t>/gs)].map(c=>decode(c[1])));
await test('private identity remains strict and group scope requires explicit trusted authorization',async(t)=>{
 const a=actor();t.after(()=>a.destroy());for(const patch of [{groupAuthorized:false},{owner:CERT_ONLY_IDS[0],caller:CERT_ONLY_IDS[0]},{chat:OWNER},{scope:'private'},{caller:'42'}]){const r=await json(a,{action:'start',messageId:1,...patch});assert.equal(r.status,403);}
 const r=await json(a,{scope:undefined,groupAuthorized:undefined,caller:undefined,chat:OWNER,action:'start',messageId:2});assert.equal(r.ok,true);assert.equal(r.phase,'receive');
 assert.equal((await json(a,{scope:undefined,chat:OTHER,action:'peek'})).status,403);
});
await test('group requires starter confirmation and only starter can invoke actions while other registered admins ingest',async(t)=>{
 const a=actor();t.after(()=>a.destroy());let s=await json(a,{action:'start',messageId:1});assert.equal(s.phase,'confirm');
 assert.equal((await json(a,{action:'ingest',text:TEXT,messageId:2})).ok,false);
 s=await json(a,{action:'confirm',revision:s.revision});assert.equal(s.ok,true);
 s=await json(a,{action:'ingest',caller:OTHER,text:TEXT,messageId:3});assert.equal(s.ok,true);assert.equal(s.readyCount,1);
 for(const action of ['confirm','excel','undo','cancel','new']){const result=await json(a,{action,caller:OTHER,revision:s.revision});assert.equal(result.status,403,action);assert.ok(!JSON.stringify(result).includes(SECRET));}
 assert.equal((await json(a,{action:'peek',chat:'-100111'})).status,403);assert.equal((await json(a,{action:'peek',owner:OTHER,caller:OTHER})).status,403);
});
await test('private groups only with numeric registered Telegram admins, bot admin and nonanonymous identity',async(t)=>{
 for(const scenario of ['outsider','certificate','not-admin','bot-not-admin','public','anonymous']){
  const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);const options={text:'/import_student'};
  if(scenario==='outsider')options.id='42';if(scenario==='certificate')options.id=CERT_ONLY_IDS[0];if(scenario==='not-admin')roles.set(OWNER,'member');if(scenario==='bot-not-admin')roles.set(String(BOT),'member');if(scenario==='public'){options.username='public_synthetic';roles.set('chatUsername','public_synthetic');}if(scenario==='anonymous')options.anonymous=true;
  await run(env,options);assert.equal(env.actors.size,0,scenario);assert.ok(!calls.some(c=>c.method==='sendDocument'));
 }
});
await test('configured group captures admin input, denies every stolen callback and stores metadata only',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);assert.ok(env.actors.has('group:'+CHAT));
 assert.equal((await run(env,{id:OTHER,text:TEXT,messageId:3})).passed,false);
 const button=buttons(calls).findLast(b=>b.endsWith(':excel'));assert.ok(button);const prefix=button.split(':').slice(0,3).join(':');
 for(const action of ['confirm','excel','undo','cancel','new'])for(const identity of [{id:OTHER},{chat:'-100111'}]){const before=calls.length;await run(env,{...identity,callback:`${prefix}:${action}`});assert.ok(!calls.slice(before).some(c=>c.method==='sendDocument'));}
 const metadata=env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT);assert.ok(metadata);const saved=JSON.parse(metadata.value);assert.equal(saved.enabled,true);assert.equal(String(saved.owner),OWNER);assert.ok(saved.nonce);assert.ok(saved.expiresAt);assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes('Investor Password'));
 const textCalls=calls.filter(c=>c.method==='sendMessage');assert.ok(textCalls.every(c=>!c.body.text.includes(SECRET)&&!c.body.text.includes('00123456')));
});
await test('Excel binary stays in memory with exact Students/Review order and empty Folder/Master',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await json(a,{action:'start',messageId:1});await json(a,{action:'confirm'});
 await json(a,{action:'ingest',text:TEXT,messageId:2});await json(a,{action:'ingest',text:TEXT.replace('00123456','00987654').replace('Synthetic-Demo','Demo'),messageId:3});
 const r=await request(a,{action:'excel'});assert.equal(r.status,200);const f=unzip(new Uint8Array(await r.arrayBuffer()));const students=rows(f['xl/worksheets/sheet1.xml']),review=rows(f['xl/worksheets/sheet2.xml']);
 assert.deepEqual(students[0],['Name','Platform','Login','Server','Investor','Folder','Mode','Master']);assert.equal(students.length,2);assert.equal(students[1][2],'00123456');assert.equal(students[1][4],SECRET);assert.deepEqual(students[1].slice(5),['','investor','']);assert.equal(review[1][2],'00987654');assert.match(review[1][8],/^Account 00987654/);assert.equal(review[1][7],'');assert.equal(await a.queue,undefined);
});
await test('cancel and expiry discard group credentials and prevent old Excel callbacks',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await json(a,{action:'start',messageId:1});await json(a,{action:'confirm'});await json(a,{action:'ingest',text:TEXT,messageId:2});await json(a,{action:'cancel'});assert.equal(a.session,null);assert.equal((await request(a,{action:'excel'})).status,410);
 await json(a,{action:'start',messageId:3});const now=Date.now;Date.now=()=>now()+SESSION_TTL+1;try{assert.equal((await json(a,{action:'peek'})).status,410);assert.equal(a.session,null);}finally{Date.now=now;}
});
await test('group Excel transport is in-memory FormData, reauthorizes starter and never logs credentials',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);await run(env,{text:TEXT,messageId:4});const excel=buttons(calls).findLast(b=>b.endsWith(':excel'));assert.ok(excel);
 const logs=[],saved={error:console.error,warn:console.warn,log:console.log};for(const key of Object.keys(saved))console[key]=(...args)=>logs.push(args);
 try{
  const before=calls.length;await run(env,{callback:excel});const documents=calls.slice(before).filter(c=>c.method==='sendDocument');assert.equal(documents.length,1);const doc=documents[0].body.document;assert.ok(doc instanceof Blob);const f=unzip(new Uint8Array(await doc.arrayBuffer()));assert.equal(rows(f['xl/worksheets/sheet1.xml'])[1][4],SECRET);assert.equal(String(documents[0].body.chat_id),CHAT);
  roles.set(OWNER,'member');const count=calls.filter(c=>c.method==='sendDocument').length;await run(env,{callback:excel});assert.equal(calls.filter(c=>c.method==='sendDocument').length,count);
  assert.ok(!JSON.stringify(logs).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes(SECRET));
 }finally{Object.assign(console,saved);}
});
await test('whole createBot consumes configured group text/caption/files before library or AI handlers',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:BOT,is_bot:true,first_name:'Synthetic',username:'synthetic_bot'});let n=50;
 async function update(patch){const id=n++;await bot.handleUpdate({update_id:id,message:{message_id:id,date:0,chat:{id:Number(CHAT),type:'supergroup'},from:{id:Number(OTHER),is_bot:false,first_name:'Synthetic'},...patch}});}
 const before=calls.length;await update({text:TEXT});await update({caption:TEXT,document:{file_id:'fake-file',file_unique_id:'fake-unique',file_name:'fake.xlsx'}});await update({document:{file_id:'fake-file2',file_unique_id:'fake-unique2'}});
 assert.ok(!calls.slice(before).some(c=>/getFile|copyMessage|forwardMessage|generateContent/.test(c.method)));assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE name='content_items'").get());
});
await test('forward origin cannot grant group privileges and configured outsiders remain consumed',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);const a=env.actors.get('group:'+CHAT),before=JSON.stringify(a.session);
 const {groupImportMiddleware}=await import('../src/studentImport/group.js');const c=context(env,{id:'42',text:TEXT,messageId:7});c.message.forward_origin={type:'user',sender_user:{id:Number(OWNER),is_bot:false,first_name:'Synthetic'},date:0};let passed=false;await groupImportMiddleware()(c,async()=>{passed=true;});assert.equal(passed,false);assert.equal(JSON.stringify(a.session),before);assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('unconfigured group messages create no session and cannot reach private importer state',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:TEXT});assert.equal(env.actors.size,0);assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM bot_config').get().n,0);assert.ok(!calls.some(c=>c.method==='sendDocument'));assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('stale revision and wrong nonce cannot download group Excel or alter collection',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await json(a,{action:'start',messageId:1});await json(a,{action:'confirm'});const s=await json(a,{action:'ingest',text:TEXT,messageId:2}),before=JSON.stringify(a.session);
 for(const action of ['excel','undo','confirm']){assert.equal((await request(a,{action,revision:s.revision-1})).status,409);assert.equal((await request(a,{action,nonce:'b'.repeat(24)})).status,403);}assert.equal(JSON.stringify(a.session),before);
});
await test('group backend errors cannot log student text or leak it to next middleware',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await started(env,calls);
 const logs=[],saved={error:console.error,warn:console.warn,log:console.log};for(const key of Object.keys(saved))console[key]=(...args)=>logs.push(args);
 try{env.STUDENT_IMPORT_SESSIONS.get=()=>({fetch:async()=>{throw Error(TEXT);}});const result=await run(env,{text:TEXT,messageId:8});assert.equal(result.passed,false);assert.ok(!JSON.stringify(logs).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!calls.filter(c=>c.method==='sendMessage').some(c=>c.body.text.includes(SECRET)));}finally{Object.assign(console,saved);}
});
await test('freeform synthetic account accepts unlabeled Investor only after starter consent, private flow stays strict',async(t)=>{
 const freeform='Synthetic Student\nMT5\n00123456\nSynthetic-Demo\nFakeOnlyInvestor9!';
 const group=actor(),privateActor=actor();t.after(()=>{group.destroy();privateActor.destroy();});
 await json(group,{action:'start',messageId:1});assert.equal((await json(group,{action:'ingest',text:freeform,messageId:2})).ok,false);
 await json(group,{action:'confirm'});const result=await json(group,{action:'ingest',text:freeform,messageId:3});assert.equal(result.readyCount,1);assert.ok(!JSON.stringify(result).includes('FakeOnlyInvestor9!'));
 await json(privateActor,{scope:undefined,caller:undefined,groupAuthorized:undefined,chat:OWNER,action:'start',messageId:1});const strict=await json(privateActor,{scope:undefined,caller:undefined,groupAuthorized:undefined,chat:OWNER,action:'ingest',text:freeform,messageId:2});assert.equal(strict.readyCount,0);
});
await test('revoked starter and bot admin loss cannot export workbook or fall through to AI',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls,roles}=transport(t);await started(env,calls);await run(env,{text:TEXT,messageId:8});const excel=buttons(calls).findLast(b=>b.endsWith(':excel')),before=calls.filter(c=>c.method==='sendDocument').length;
 const index=OWNER_IDS.indexOf(OWNER);OWNER_IDS.splice(index,1);try{assert.equal((await run(env,{text:TEXT,messageId:9})).passed,false);await run(env,{callback:excel});}finally{OWNER_IDS.splice(index,0,OWNER);}
 roles.set(String(BOT),'member');await run(env,{callback:excel});assert.equal(calls.filter(c=>c.method==='sendDocument').length,before);assert.ok(!JSON.stringify(env.writes).includes(SECRET));
});
await test('group actor queue releases binary Excel Response and cancel clears all session memory',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await json(a,{action:'start',messageId:1});await json(a,{action:'confirm'});await json(a,{action:'ingest',text:TEXT,messageId:2});
 const binary=await request(a,{action:'excel'});assert.equal(binary.status,200);assert.match(binary.headers.get('Content-Type'),/spreadsheetml/);assert.ok((await binary.arrayBuffer()).byteLength>0);
 assert.equal(await a.queue,undefined,'queue must retain only completion, never binary workbook Response');
 const cancelled=await json(a,{action:'cancel'});assert.equal(cancelled.cancelled,true);assert.equal(await a.queue,undefined);assert.equal(a.session,null);assert.equal(a.timer,null);
});
await test('replayed Telegram start message reuses metadata nonce and retains confirmed accounts and working Excel',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:'/import_student',messageId:1});
 const metadata=()=>JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value);
 const initial=metadata();assert.ok(initial.nonce);const confirm=buttons(calls).findLast(b=>b.endsWith(':confirm'));await run(env,{callback:confirm});await run(env,{text:TEXT,messageId:2});
 const a=env.actors.get('group:'+CHAT),count=a.session.messages.length;assert.equal(count,1);
 await run(env,{text:'/import_student',messageId:1});assert.equal(metadata().nonce,initial.nonce);assert.equal(a.session.nonce,initial.nonce);assert.equal(a.session.messages.length,count);assert.equal(a.session.investorConfirmed,true);
 const before=calls.length;await run(env,{callback:buttons(calls).findLast(b=>b.endsWith(':excel'))});const file=calls.slice(before).find(c=>c.method==='sendDocument');assert.ok(file,'Excel must still work after duplicate start update');
 const f=unzip(new Uint8Array(await file.body.document.arrayBuffer()));assert.equal(rows(f['xl/worksheets/sheet1.xml'])[1][2],'00123456');
});
await test('same start message with a different nonce is stale and cannot replace group session',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await json(a,{action:'start',messageId:1});await json(a,{action:'confirm'});await json(a,{action:'ingest',text:TEXT,messageId:2});const before=JSON.stringify(a.session);
 const replay=await json(a,{action:'start',messageId:1,nonce:'b'.repeat(24)});assert.equal(replay.status,409);assert.equal(replay.error,'stale');assert.equal(JSON.stringify(a.session),before);
});
await test('stale cancel callback cannot erase accounts ingested after that button; revisionless cleanup still works',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:'/import_student',messageId:1});const oldCancel=buttons(calls).findLast(b=>b.endsWith(':cancel')),confirm=buttons(calls).findLast(b=>b.endsWith(':confirm'));
 await run(env,{callback:confirm});await run(env,{text:TEXT,messageId:2});const a=env.actors.get('group:'+CHAT),before=JSON.stringify(a.session);
 await run(env,{callback:oldCancel});assert.equal(JSON.stringify(a.session),before);assert.equal(a.session.messages.length,1);
 assert.equal((await json(a,{action:'cancel',nonce:a.session.nonce,revision:0})).status,409);assert.equal(JSON.stringify(a.session),before);
 assert.equal((await json(a,{action:'cancel',nonce:a.session.nonce})).cancelled,true);assert.equal(a.session,null);
});
await test('expired replayed start message cannot recreate group session until a new command message arrives',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:'/import_student',messageId:1});const first=JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value);
 const now=Date.now;Date.now=()=>now()+SESSION_TTL+1;
 try{await run(env,{text:'/import_student',messageId:1});const retained=JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value);assert.equal(retained.nonce,first.nonce);assert.ok(retained.expiresAt<=Date.now());
 await run(env,{text:'/import_student',messageId:2});const fresh=JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value);assert.notEqual(fresh.nonce,first.nonce);assert.ok(fresh.expiresAt>Date.now());assert.ok(buttons(calls).findLast(b=>b.endsWith(':confirm')).includes(fresh.nonce));
 }finally{Date.now=now;}
});
await test('delayed different older start cannot replace newer account batch or revive canceled actor',async(t)=>{
 const a=actor();t.after(()=>a.destroy());const newer='b'.repeat(24);
 await json(a,{action:'start',messageId:102,nonce:newer});await json(a,{action:'confirm',nonce:newer});await json(a,{action:'ingest',text:TEXT,messageId:103,nonce:newer});const before=JSON.stringify(a.session);
 const delayed=await json(a,{action:'start',messageId:101,nonce:NONCE});assert.equal(delayed.status,409);assert.equal(delayed.error,'stale');assert.equal(JSON.stringify(a.session),before);
 await json(a,{action:'cancel',nonce:newer});assert.equal(a.session,null);assert.equal((await json(a,{action:'start',messageId:101,nonce:NONCE})).status,409);assert.equal(a.session,null);
});
await test('middleware rejects command older than last ingested message both before and after cancellation',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:'/import_student',messageId:102});await run(env,{callback:buttons(calls).findLast(b=>b.endsWith(':confirm'))});await run(env,{text:TEXT,messageId:104});
 const metadata=()=>JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value),initial=metadata();assert.equal(initial.lastMessageId,104);
 const a=env.actors.get('group:'+CHAT),before=JSON.stringify(a.session);await run(env,{text:'/import_student',messageId:101});assert.equal(metadata().nonce,initial.nonce);assert.equal(metadata().generation,initial.generation);assert.equal(JSON.stringify(a.session),before);
 await run(env,{callback:buttons(calls).findLast(b=>b.endsWith(':cancel'))});assert.equal(a.session,null);assert.equal(metadata().lastMessageId,104);await run(env,{text:'/import_student',messageId:101});assert.equal(a.session,null);assert.equal(metadata().nonce,initial.nonce);assert.equal(metadata().generation,initial.generation);
});
await test('D1 generation fence rejects delayed old RPC after actor RAM reset and reads no credentials',async(t)=>{
 const env=environment();t.after(()=>env.close());const {calls}=transport(t);await run(env,{text:'/import_student',messageId:102});await run(env,{callback:buttons(calls).findLast(b=>b.endsWith(':confirm'))});await run(env,{text:TEXT,messageId:103});
 const metadata=JSON.parse(env.DB.raw.prepare('SELECT value FROM bot_config WHERE key=?').get('student_group_'+CHAT).value);
 const fresh=actor(env);t.after(()=>fresh.destroy());const stale=await json(fresh,{action:'start',messageId:101,generation:metadata.generation-1,nonce:'b'.repeat(24),bindingKey:'student_group_'+CHAT});assert.equal(stale.status,409);assert.equal(stale.error,'stale');assert.equal(fresh.session,null);
 const accepted=await json(fresh,{action:'start',messageId:102,generation:metadata.generation,nonce:metadata.nonce,bindingKey:'student_group_'+CHAT});assert.equal(accepted.ok,true);
 assert.equal((await json(fresh,{action:'peek',generation:metadata.generation,nonce:metadata.nonce,bindingKey:'student_group_-100000'})).status,403);
 assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes('Investor Password'));
});
