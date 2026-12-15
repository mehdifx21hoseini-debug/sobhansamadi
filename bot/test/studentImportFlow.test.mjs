import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {StudentImportSession,SESSION_TTL} from '../src/studentImport/session.js';
import {OWNER_IDS,CERT_ONLY_IDS,OWNER_USERNAMES} from '../src/owner.js';
import {importAdmin,IMPORT_LABEL} from '../src/studentImport/access.js';
import {clearAll} from '../src/cache.js';
const OWNER=OWNER_IDS[0],OTHER=OWNER_IDS[1],NONCE='a'.repeat(24),TOKEN='123456:synthetic';
const SECRET='Synthetic<Pass>& Keep  Spaces9!';
const TEXT=`Name: Ali Rezaei\nPlatform: MT5\nAccount Number: 00123456\nServer: WMMarkets-Demo\nInvestor Password: ${SECRET}`;
function actor(){return new StudentImportSession({storage:new Proxy({}, {get(){throw Error('Persistent storage forbidden');}})},{});}
async function request(a,patch={}){const r=await a.fetch(new Request('https://test/',{method:'POST',body:JSON.stringify({owner:OWNER,chat:OWNER,nonce:NONCE,...patch})}));return {status:r.status,...await r.json()};}
function environment(){
 const raw=new DatabaseSync(':memory:');raw.exec(`CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,current_flow TEXT,current_step TEXT,temp_data TEXT,phone TEXT,intro_progress INTEGER DEFAULT 0,source_first_seen TEXT,last_interaction_at TEXT,blocked_at TEXT); CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)`);
 const writes=[],actors=new Map();const DB={raw,prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return raw.prepare(sql).get(...args)||null;},async all(){return {results:raw.prepare(sql).all(...args)};},async run(){writes.push({sql,args});return {meta:{changes:Number(raw.prepare(sql).run(...args).changes)}};}};},async batch(items){return Promise.all(items.map(s=>s.run()));}};
 return {DB,BOT_TOKEN:TOKEN,writes,actors,STUDENT_IMPORT_SESSIONS:{idFromName:x=>x,get(id){if(!actors.has(String(id)))actors.set(String(id),actor());return {fetch:(r,init)=>actors.get(String(id)).fetch(r instanceof Request?r:new Request(r,init))};}},close(){for(const a of actors.values())a.destroy();raw.close();}};
}
function context(env,{id=OWNER,chat=id,type='private',text,callback,messageId=1}={}){return {env,from:{id:Number(id),first_name:'Admin'},chat:{id:Number(chat),type},message:{message_id:messageId,text},callbackQuery:callback?{id:'q',data:callback,message:{message_id:50,chat:{id:Number(chat),type}}}:undefined,reply:async()=>({message_id:50}),answerCallbackQuery:async()=>{},editMessageReplyMarkup:async()=>{},api:{}};}
async function run(env,options){const {studentImportMiddleware}=await import('../src/studentImport/admin.js');const c=context(env,options);let passed=false;await studentImportMiddleware()(c,async()=>{passed=true;});return {...c,passed};}
function transport(t){const old=globalThis.fetch,calls=[];clearAll();globalThis.fetch=async(url,init={})=>{const method=String(url).split('/').pop(),body=JSON.parse(init.body||'{}');calls.push({method,body});return Response.json({ok:true,result:method==='getChatMember'?{status:'member'}:{message_id:calls.length,date:0,chat:{id:Number(body.chat_id||OWNER),type:'private'}}});};t.after(()=>{globalThis.fetch=old;clearAll();});return calls;}
const buttons=calls=>calls.flatMap(c=>c.body?.reply_markup?.inline_keyboard?.flat()||[]).map(b=>b.callback_data).filter(Boolean);
async function prepare(env,calls){await run(env,{text:'/import_student'});await run(env,{text:TEXT,messageId:2});const finish=buttons(calls).findLast(b=>b.includes(':finish'));assert.ok(finish);await run(env,{callback:finish});return buttons(calls).findLast(b=>b.includes(':export'));}
await test('numeric owner/private identity only; certificate and username aliases denied',()=>{for(const id of [OWNER,OTHER])assert.equal(importAdmin(context({}, {id})),true);for(const id of ['42',...CERT_ONLY_IDS])assert.equal(importAdmin(context({}, {id})),false);for(const options of [{id:OWNER,type:'supergroup',chat:'-1'},{id:OWNER,chat:OTHER}])assert.equal(importAdmin(context({},options)),false);OWNER_USERNAMES.push('alias');try{const c=context({}, {id:'42'});c.from.username='alias';assert.equal(importAdmin(c),false);}finally{OWNER_USERNAMES.pop();}});
await test('actor never persists credentials, safe views redact and HTML export preserves exact password',async(t)=>{const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});const r=await request(a,{action:'ingest',text:TEXT,messageId:2});assert.equal(r.readyCount,1);assert.ok(!JSON.stringify(r).includes(SECRET));await request(a,{action:'finish'});const x=await request(a,{action:'export'});assert.equal(x.chunks.length,1);assert.ok(x.chunks[0].includes('Synthetic&lt;Pass&gt;&amp; Keep  Spaces9!'));assert.ok(x.chunks[0].includes('Account Number: 00123456'));assert.equal(x.chunks[0].split('\n').length,5);});
await test('every actor action rechecks identity, owner/chat/nonce and revoked numeric ID',async(t)=>{const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});await request(a,{action:'ingest',text:TEXT,messageId:2});await request(a,{action:'finish'});for(const action of ['peek','ingest','finish','undo','cancel','export','issues','edit','select','back','page','preview','new'])for(const patch of [{owner:OTHER,chat:OTHER},{owner:CERT_ONLY_IDS[0],chat:CERT_ONLY_IDS[0]},{chat:OTHER},{nonce:'b'.repeat(24)}]){const r=await request(a,{action,...patch,text:TEXT,row:'r0'});assert.equal(r.status,403,action);assert.ok(!JSON.stringify(r).includes(SECRET));}const i=OWNER_IDS.indexOf(OWNER);OWNER_IDS.splice(i,1);try{assert.equal((await request(a,{action:'export'})).status,403);}finally{OWNER_IDS.splice(i,0,OWNER);}});
await test('cancel/TTL destroy credentials and stale revision cannot mutate',async(t)=>{const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});await request(a,{action:'ingest',text:TEXT,messageId:2});assert.equal((await request(a,{action:'finish',revision:0})).status,409);assert.equal((await request(a,{action:'cancel'})).cancelled,true);assert.equal(a.session,null);assert.equal((await request(a,{action:'export'})).status,410);await request(a,{action:'start',messageId:3});const now=Date.now;Date.now=()=>now()+SESSION_TTL+1;try{assert.equal((await request(a,{action:'peek'})).status,410);assert.equal(a.session,null);}finally{Date.now=now;}});
await test('middleware denies nonowners/certificate/group without creating actor',async(t)=>{const env=environment();t.after(()=>env.close());transport(t);for(const id of ['42',...CERT_ONLY_IDS])for(const options of [{text:'/import_student'},{text:IMPORT_LABEL},{callback:`SI:${NONCE}:0:export`}])await run(env,{id,...options});await run(env,{id:OWNER,type:'group',chat:'-1',text:'/import_student'});assert.equal(env.actors.size,0);});
await test('all copied callback actions fail across owner/chat and export is private; SQL has no raw input',async(t)=>{const env=environment();t.after(()=>env.close());const calls=transport(t),button=await prepare(env,calls);assert.ok(button);const prefix=button.split(':').slice(0,3).join(':');for(const action of ['finish','undo','cancel','export','issues','edit','select:r0','back','new','page:p1','preview:p1','export:p1','issues:p1'])for(const identity of [{id:OTHER},{id:OWNER,chat:OTHER},{id:OWNER,chat:'-1',type:'supergroup'}]){const before=calls.length;await run(env,{...identity,callback:`${prefix}:${action}`});assert.ok(!JSON.stringify(calls.slice(before)).includes('Synthetic&lt;Pass&gt;'));}const before=calls.length;await run(env,{callback:button});assert.ok(JSON.stringify(calls.slice(before)).includes('Synthetic&lt;Pass&gt;'));assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes('Investor Password'));});
await test('middleware revocation blocks export; cancel clears D1 pointer',async(t)=>{const env=environment();t.after(()=>env.close());const calls=transport(t),button=await prepare(env,calls);const i=OWNER_IDS.indexOf(OWNER);OWNER_IDS.splice(i,1);try{const before=calls.length;await run(env,{callback:button});assert.ok(!JSON.stringify(calls.slice(before)).includes('Synthetic&lt;Pass&gt;'));}finally{OWNER_IDS.splice(i,0,OWNER);}await run(env,{callback:button.split(':').slice(0,3).join(':')+':cancel'});const row=env.DB.raw.prepare('SELECT * FROM user_state WHERE telegram_user_id=?').get(OWNER);assert.ok(!row?.current_flow);});
await test('export command is retained while student shortcuts are absent from every main menu',async()=>{const {ADMIN_COMMANDS,CERT_COMMANDS,PUBLIC_COMMANDS}=await import('../src/commands/registry.js');assert.ok(!ADMIN_COMMANDS.some(c=>c.command==='import_student'));assert.ok(ADMIN_COMMANDS.some(c=>c.command==='investor_excel'));assert.ok(![...CERT_COMMANDS,...PUBLIC_COMMANDS].some(c=>c.command==='import_student'));const {mainMenuKeyboard}=await import('../src/menu.js');const env=environment();try{for(const [options,expected] of [[{id:OWNER},true],[{id:OTHER},true],[{id:CERT_ONLY_IDS[0]},false],[{id:'42'},false],[{id:OWNER,type:'group',chat:'-1'},false]]){const menu=JSON.stringify(await mainMenuKeyboard(env,context(env,options)));assert.equal(menu.includes('دریافت اکسل Investor'),false);assert.equal(menu.includes('فرم دانشجو در پیوی منتور'),false);}}finally{env.close();}});
await test('whole createBot intercepts importer before active broadcast or AI',async(t)=>{const env=environment();t.after(()=>env.close());const calls=transport(t);const {createBot}=await import('../src/bot.js');const bot=createBot(TOKEN,env,{id:999,is_bot:true,first_name:'Test',username:'synthetic_bot'});let n=1;async function update(text){const id=n++;await bot.handleUpdate({update_id:id,message:{message_id:id,date:0,chat:{id:Number(OWNER),type:'private'},from:{id:Number(OWNER),is_bot:false,first_name:'Admin'},text,...(text.startsWith('/')?{entities:[{type:'bot_command',offset:0,length:text.length}]}:{})}});}await update('/broadcast');await update('/import_student');await update(TEXT);assert.notEqual(env.DB.raw.prepare('SELECT current_flow FROM user_state WHERE telegram_user_id=?').get(OWNER)?.current_flow,'student_import');assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes('Investor Password'));assert.ok(!calls.some(c=>/generateContent|forwardMessage/.test(c.method)));assert.ok(!calls.some(c=>/^send|^forward|^copy/.test(c.method)&&c.body.chat_id&&String(c.body.chat_id)!==OWNER));assert.ok(!env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE name='telegram_broadcasts'").get()||env.DB.raw.prepare('SELECT COUNT(*) AS n FROM telegram_broadcasts').get().n===0);});
await test('single-row correction preserves unrelated account and refuses multirow replacement',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 const second=TEXT.replace('00123456','00987654').replace('Ali Rezaei','Sara Ahmadi');
 await request(a,{action:'ingest',text:TEXT+'\n\n'+second,messageId:2});let s=await request(a,{action:'finish'});assert.equal(s.checked,2);const untouched=JSON.stringify(s.rows[1]);
 await request(a,{action:'edit',revision:s.revision});s=await request(a,{action:'select',row:s.rows[0].id});
 const bad=await request(a,{action:'ingest',text:TEXT+'\n\n'+second,messageId:3});assert.equal(bad.error,'one_account');
 s=await request(a,{action:'ingest',text:TEXT.replace('Ali Rezaei','Amir Rezaei'),messageId:4});assert.equal(s.rows[0].latinName,'Amir Rezaei');assert.equal(JSON.stringify(s.rows[1]),untouched);assert.equal(s.readyCount,2);
 const x=await request(a,{action:'export'});assert.ok(x.chunks[0].indexOf('00123456')<x.chunks[0].indexOf('00987654'));
});
await test('master password and malformed account never appear in safe issue output',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 const master='MASTER-SYNTHETIC-NEVER-ECHO';await request(a,{action:'ingest',text:TEXT+'\nMaster Password: '+master,messageId:2});await request(a,{action:'ingest',text:TEXT.replace('00123456','1.23456E+7'),messageId:3});await request(a,{action:'finish'});
 const issues=await request(a,{action:'issues'}),out=await request(a,{action:'export'});assert.equal(issues.readyCount,0);assert.ok(issues.needsFix>=2);for(const v of [issues,out]){assert.ok(!JSON.stringify(v).includes(master));assert.ok(!JSON.stringify(v).includes(SECRET));}assert.equal(out.chunks.length,0);
});
await test('backend/Telegram failures never log raw text or password and remain consumed',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t);await run(env,{text:'/import_student'});
 const logs=[],original={error:console.error,warn:console.warn,log:console.log};for(const key of Object.keys(original))console[key]=(...args)=>logs.push(args);
 try{
  const get=env.STUDENT_IMPORT_SESSIONS.get;env.STUDENT_IMPORT_SESSIONS.get=()=>({fetch:async()=>{throw Error(TEXT);}});
  const result=await run(env,{text:TEXT,messageId:2});assert.equal(result.passed,false);env.STUDENT_IMPORT_SESSIONS.get=get;
  const start=calls.length;const previous=globalThis.fetch;globalThis.fetch=async(url,init)=>{if(String(url).endsWith('/sendMessage'))throw Error(TEXT);return previous(url,init);};
  await run(env,{text:TEXT,messageId:3});globalThis.fetch=previous;
  assert.ok(!JSON.stringify(calls.slice(start)).includes(SECRET));assert.ok(!JSON.stringify(logs).includes(SECRET));assert.ok(!JSON.stringify(logs).includes('Investor Password'));assert.ok(!JSON.stringify(env.writes).includes(SECRET));
 }finally{Object.assign(console,original);}
});
await test('forwarded message identity does not override initiating admin; expired pointer is cleared',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t);await run(env,{text:IMPORT_LABEL});
 const {studentImportMiddleware}=await import('../src/studentImport/admin.js');const c=context(env,{text:TEXT,messageId:2});c.message.forward_origin={type:'user',sender_user:{id:42,is_bot:false,first_name:'Student'},date:0};await studentImportMiddleware()(c,()=>assert.fail('must consume forwarded credentials'));
 const finish=buttons(calls).findLast(b=>b.includes(':finish'));await run(env,{callback:finish});assert.ok(buttons(calls).some(b=>b.includes(':export')));
 const now=Date.now;Date.now=()=>now()+SESSION_TTL+1;try{const before=calls.length;await run(env,{callback:buttons(calls).findLast(b=>b.includes(':export'))});assert.ok(!JSON.stringify(calls.slice(before)).includes('Synthetic&lt;Pass&gt;'));assert.ok(!env.DB.raw.prepare('SELECT current_flow FROM user_state WHERE telegram_user_id=?').get(OWNER)?.current_flow);}finally{Date.now=now;}
});
await test('Persian leading zeros and supplied English spelling survive review; undo removes only last message',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 const persian='نام و نام خانوادگی: علی رضایی\nName: Ali Rezaei\nمتاتریدر ۵\nشماره حساب: ۰۰۱۲۳۴۵۶\nServer: WMMarkets-Demo\nInvestor Password: Synthetic9!';
 let s=await request(a,{action:'ingest',text:persian,messageId:2});assert.equal(s.rows[0].login,'00123456');assert.equal(s.rows[0].latinName,'Ali Rezaei');
 await request(a,{action:'ingest',text:TEXT.replace('00123456','00987654').replace('WMMarkets-Demo','Demo'),messageId:3});s=await request(a,{action:'undo'});assert.equal(s.received,1);s=await request(a,{action:'finish'});assert.equal(s.checked,1);assert.equal(s.readyCount,1);
});
await test('malformed and stale callbacks for every action do not mutate a reviewed batch',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t),button=await prepare(env,calls),prefix=button.split(':').slice(0,3).join(':');
 const a=[...env.actors.values()][0],before=JSON.stringify(a.session);
 for(const action of ['finish','undo','cancel','export:p1','issues:p1','edit','select:r0','back','new','page:p1','preview:p1']){
  for(const forged of [`SI:${'b'.repeat(24)}:0:${action}`,`${prefix}:${action}:!invalid`,`${prefix}:${action}`.replace(/^SI:/,'SI:malformed:')])await run(env,{callback:forged});
 }
 assert.equal(JSON.stringify(a.session),before);
 const stale=prefix.split(':');stale[2]=String(Number(stale[2])-1);
 for(const action of ['finish','undo','export:p1','issues:p1','edit','select:r0','back','new','page:p1','preview:p1'])await run(env,{callback:stale.join(':')+':'+action});
 assert.equal(JSON.stringify(a.session),before);
});
await test('Telegram 429 retries exact escaped credentials only, bounded at three attempts without credential persistence',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t);const {sendImport}=await import('../src/studentImport/admin.js');
 const original=globalThis.fetch,attempts=[];globalThis.fetch=async(url,init)=>{
  if(!String(url).endsWith('/sendMessage'))return original(url,init);
  const body=JSON.parse(init.body);attempts.push(body);return attempts.length<3?Response.json({ok:false,error_code:429,parameters:{retry_after:0.001}},{status:429}):Response.json({ok:true,result:{message_id:90}});
 };
 const html='<pre>Investor Password: Synthetic&lt;Pass&gt;&amp; Keep  Spaces9!</pre>',before=env.writes.length;
 assert.equal(await sendImport(context(env),html),true);assert.equal(attempts.length,3);assert.ok(attempts.every(b=>b.text===html&&b.parse_mode==='HTML'&&String(b.chat_id)===OWNER));assert.ok(!JSON.stringify(env.writes.slice(before)).includes('Investor Password'));assert.ok(!JSON.stringify(env.writes.slice(before)).includes(SECRET));
 attempts.length=0;globalThis.fetch=async(url,init)=>{if(!String(url).endsWith('/sendMessage'))return original(url,init);attempts.push(JSON.parse(init.body));return Response.json({ok:false,error_code:429,parameters:{retry_after:0.001}},{status:429});};
 assert.equal(await sendImport(context(env),html),false);assert.equal(attempts.length,3);assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.equal(calls.filter(c=>c.method==='forwardMessage').length,0);
});
await test('lost actor after restart consumes credentials safely and clears stale routing pointer',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t);await prepare(env,calls);
 for(const a of env.actors.values())a.destroy();env.actors.clear();const before=calls.length;
 const result=await run(env,{text:TEXT,messageId:8});assert.equal(result.passed,false);assert.ok(!JSON.stringify(calls.slice(before)).includes(SECRET));assert.ok(!JSON.stringify(env.writes).includes(SECRET));assert.ok(!env.DB.raw.prepare('SELECT current_flow FROM user_state WHERE telegram_user_id=?').get(OWNER)?.current_flow);
});
await test('multi-page export retrieves every account once in receipt order with whole five-line blocks',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 const secrets=[];
 for(let i=0;i<24;i++){
  const secret=`Synthetic${i}<>&`+'X'.repeat(680);secrets.push(secret);
  const text=TEXT.replace('00123456',String(i+1).padStart(8,'0')).replace(SECRET,secret);
  const s=await request(a,{action:'ingest',text,messageId:i+2});assert.equal(s.ok,true);
 }
 const s=await request(a,{action:'finish'});assert.equal(s.readyCount,24);
 const chunks=[];let page=0,more=true;
 while(more){const x=await request(a,{action:'export',revision:s.revision,page});assert.equal(x.outputPage,page);assert.ok(x.chunks.length<=4);chunks.push(...x.chunks);more=x.hasMore;page++;assert.ok(page<10);}
 assert.ok(page>1);const blocks=chunks.flatMap(chunk=>{assert.ok(chunk.startsWith('<pre>')&&chunk.endsWith('</pre>'));return chunk.slice(5,-6).split('\n\n');});assert.equal(blocks.length,24);
 for(let i=0;i<blocks.length;i++){assert.equal(blocks[i].split('\n').length,5);assert.ok(blocks[i].includes('Account Number: '+String(i+1).padStart(8,'0')));assert.ok(blocks[i].includes('Investor Password: '+secrets[i].replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')));}
});
await test('actor queue releases export response and cancellation result instead of retaining credentials',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 await request(a,{action:'ingest',text:TEXT,messageId:2});await request(a,{action:'finish'});
 const exported=await request(a,{action:'export'});assert.equal(exported.ok,true);assert.ok(exported.chunks[0].includes('Synthetic&lt;Pass&gt;&amp;'));
 assert.equal(await a.queue,undefined,'queue must retain only completion, never the export Response');
 const cancelled=await request(a,{action:'cancel'});assert.equal(cancelled.cancelled,true);
 assert.equal(await a.queue,undefined,'queue must release cancellation Response too');assert.equal(a.session,null);
});
await test('revoked owner pending importer consumes text and forwarded caption before AI without credential writes',async(t)=>{
 const env=environment();t.after(()=>env.close());const calls=transport(t);await run(env,{text:'/import_student'});
 const index=OWNER_IDS.indexOf(OWNER);OWNER_IDS.splice(index,1);
 try{
  const before=env.writes.length,start=calls.length;
  const result=await run(env,{text:TEXT,messageId:2});assert.equal(result.passed,false,'revoked owner text must not fall through to AI');
  const {studentImportMiddleware}=await import('../src/studentImport/admin.js');
  const c=context(env,{messageId:3});delete c.message.text;c.message.caption=TEXT;c.message.forward_origin={type:'user',sender_user:{id:42,is_bot:false,first_name:'Student'},date:0};
  let passed=false;await studentImportMiddleware()(c,async()=>{passed=true;});assert.equal(passed,false,'forwarded caption must also be consumed');
  assert.ok(!JSON.stringify(env.writes.slice(before)).includes(SECRET));assert.ok(!JSON.stringify(env.writes.slice(before)).includes('Investor Password'));
  assert.ok(!JSON.stringify(calls.slice(start)).includes(SECRET));assert.ok(!calls.slice(start).some(c=>/generateContent|forwardMessage/.test(c.method)));
 }finally{OWNER_IDS.splice(index,0,OWNER);}
});
await test('inline Master credentials are excluded from all safe views, issues, and export responses',async(t)=>{
 const a=actor();t.after(()=>a.destroy());await request(a,{action:'start',messageId:1});
 const master='SyntheticMasterSecret928';
 for(const [i,text] of [TEXT.replace('Name: Ali Rezaei',`Name: Ali Rezaei Master Password: ${master}`),TEXT.replace('Server: WMMarkets-Demo',`Server: WMMarkets-Demo Master: ${master}`),TEXT+`\nPassword: ${master} Master`].entries()){
  const received=await request(a,{action:'ingest',text,messageId:i+2});assert.ok(!JSON.stringify(received).includes(master),'safe receive view must never expose Master');
 }
 await request(a,{action:'finish'});for(const action of ['peek','issues','export','preview']){const result=await request(a,{action});assert.ok(!JSON.stringify(result).includes(master),action+' must not expose Master');}
});
