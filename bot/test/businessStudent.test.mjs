import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDraft,advance,formRecord,prompt,validateField,accountReceipt} from '../src/businessStudent/form.js';
import {BusinessStudentSession} from '../src/businessStudent/actor.js';
import {commitBusinessForm,FORM_MESSAGE_BASE,grantFor} from '../src/businessStudent/commit.js';
import {businessStudentMiddleware} from '../src/businessStudent/middleware.js';
import {createArchiveStore} from '../src/studentImport/archiveStore.js';
import {ensureArchiveConfig} from '../src/studentImport/archiveConfig.js';
import {saveDestination,businessAccess} from '../src/businessStudent/access.js';
import {buildArchiveView,buildArchiveWorkbook} from '../src/studentImport/archiveView.js';
const owner='6923823275',student='555001',groupId='-100987654',connectionId='synthetic-business';
const fields={name:'علی رضایی',latin:'Ali Rezaei',platform:'MT5',broker:'WM Markets',type:'Demo',login:'00123456',server:'WMMarkets-Demo',password:'Synthetic<& Internal9!'};
function fixture(t){
 const raw=new DatabaseSync(':memory:'),binds=[],calls=[],actors=new Map();
 const DB={prepare(sql){let values=[];return {bind(...v){values=v;binds.push(v);return this;},async first(){return raw.prepare(sql).get(...values)||null;},async all(){return {results:raw.prepare(sql).all(...values)};},async run(){return {meta:{changes:Number(raw.prepare(sql).run(...values).changes)}};}};},async batch(stmts){raw.exec('BEGIN');try{const result=[];for(const stmt of stmts)result.push(await stmt.run());raw.exec('COMMIT');return result;}catch(e){raw.exec('ROLLBACK');throw e;}}};
 const env={DB,STUDENT_ARCHIVE_KEY:'synthetic-key',BOT_TOKEN:'synthetic-token'},control={enabled:true,canReply:true,canDelete:true,deleteOk:true,editOk:true,sendCount:0,photoOk:true,nextMessageId:123,ownerMember:true,studentMember:true,groupAdmin:true,delivery:true};
 const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{
  const method=String(url).split('/').pop(),body=JSON.parse(init?.body||'{}');calls.push({method,body});
  if(method==='getBusinessConnection')return Response.json({ok:true,result:{id:connectionId,user:{id:Number(owner),first_name:'Synthetic',last_name:'Mentor'},is_enabled:control.enabled,rights:{can_reply:control.canReply,can_delete_sent_messages:control.canDelete,can_delete_all_messages:control.canDelete}}});
  if(method==='getMe')return Response.json({ok:true,result:{id:99,is_bot:true,username:'synthetic_bot'}});
  if(method==='getChat')return Response.json({ok:true,result:{type:'supergroup'}});
  if(method==='getChatMember'){let status='member';if(String(body.chat_id)===groupId)status=control.groupAdmin?'administrator':'left';else if(String(body.user_id)===owner&&!control.ownerMember||String(body.user_id)===student&&!control.studentMember)status='left';return Response.json({ok:true,result:{status}});}
  if(method==='sendMessage'){control.sendCount++;return Response.json({ok:control.delivery,result:{message_id:control.nextMessageId++}});}
  if(method==='sendPhoto'){control.sendCount++;return Response.json({ok:control.delivery&&control.photoOk,result:{message_id:control.nextMessageId++,photo:[{file_id:'synthetic-guide-photo'}]}});}
  if(method==='editMessageCaption')return Response.json({ok:control.editOk,result:{message_id:body.message_id}});
  if(method==='editMessageText')return Response.json({ok:control.editOk,result:{message_id:body.message_id}});
  if(method==='editMessageReplyMarkup')return Response.json({ok:true,result:true});
  if(method==='deleteBusinessMessages')return Response.json({ok:control.deleteOk&&control.canDelete,result:true});
  assert.fail('Unexpected Telegram method '+method);
 };
 env.__clock=control;
 env.STUDENT_IMPORT_SESSIONS={idFromName:name=>name,get(name){return {fetch:async req=>{const b=await req.json();if(b.scope==='business_commit')return commitBusinessForm(env,b);if(!actors.has(name))actors.set(name,new BusinessStudentSession(env));return actors.get(name).handle(b);}};}};
 t.after(()=>{globalThis.fetch=original;for(const actor of actors.values())actor.destroy();raw.close();});
 return {env,raw,binds,calls,control,actors,async setup(){const c=await ensureArchiveConfig(env,groupId,owner,{receive:true});await saveDestination(env,owner,{groupId,nonce:c.nonce});return c;}};
}
const start=(more={})=>({connectionId,owner,student,caller:owner,action:'start',updateId:100,messageId:10,...more});
async function request(actor,body){if(!body.callback&&actor.env.__clock)actor.env.__clock.nextMessageId=Math.max(actor.env.__clock.nextMessageId,Number(body.messageId||0)+1);return (await actor.handle(body)).json();}
async function fill(actor){actor.draft.fields={...fields};actor.draft.phase='review';}
function callback(actor,action,updateId=200,extra={}){return {connectionId,owner,student,caller:student,action,callback:true,updateId,messageId:actor.draft.promptMessageId||123,nonce:actor.draft.nonce,revision:actor.draft.revision,...extra};}

test('guided fields preserve leading zeros, Persian name and literal password characters',()=>{
 const s=createDraft({});advance(s,{action:'begin'});advance(s,{action:'text',text:'علی رضایی'});assert.equal(s.phase,'platform');assert.equal(s.fields.latin,'Ali Rezaei');
 for(const [action,text]of [['MT5'],['text','WM Markets'],['Demo'],['text','۰۰۱۲۳۴۵۶'],['text','WMMarkets-Demo'],['text',fields.password]])assert.ok(!advance(s,{action,text}).error);
 assert.equal(s.phase,'review');assert.equal(s.fields.login,'00123456');assert.equal(formRecord(s).investorPassword,fields.password);assert.ok(!prompt(s).text.includes(fields.password));assert.ok(advance(s,{action:'confirm'}).commit);
});
test('server and platform are explicit; incomplete, phone and scientific logins rejected',()=>{
 for(const value of ['Demo','Real','WM Markets'])assert.ok(validateField('server',value,{fields}).error);
 for(const value of ['12','000000','09123456789','1.23E+7','00123 شماره حساب'])assert.ok(validateField('login',value,{fields}).error);
 assert.ok(validateField('server','WMMarkets-Real6',{fields}).error);assert.ok(validateField('platform','MT6',{fields}).error);assert.ok(validateField('password','Synthetic۱۲۳',{fields}).error);
});
test('master declaration clears secret candidates; generic labels are not treated as values',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticSecond8!'};s.phase='password';const out=advance(s,{action:'text',text:'Master Password: ForbiddenSynthetic!'});assert.ok(out.master);assert.equal(s.fields.password,undefined);assert.equal(s.fields.second,undefined);assert.ok(!JSON.stringify(s).includes('ForbiddenSynthetic!'));assert.ok(validateField('password','password: SomeSynthetic!',s).error);
});
test('individual edits and second candidate keep primary unchanged and never show secrets',()=>{
 const s=createDraft({});s.fields={...fields};s.phase='review';advance(s,{action:'edit'});advance(s,{action:'field_login'});advance(s,{action:'text',text:'۰۰۹۹۸۸۷۷'});assert.equal(s.phase,'review');assert.equal(s.fields.login,'00998877');advance(s,{action:'second'});advance(s,{action:'text',text:'OtherSynthetic<&9!'});assert.equal(s.fields.password,fields.password);assert.equal(formRecord(s).investorCandidates.length,2);assert.ok(!prompt(s).text.includes('OtherSynthetic'));
});
test('connection requires a registered operator, current rights and enabled business connection',async t=>{
 const f=fixture(t);assert.ok(await businessAccess(f.env,{connectionId,owner,student}));assert.equal(await businessAccess(f.env,{connectionId,owner:'555002',student}),null);f.control.canReply=false;assert.equal(await businessAccess(f.env,{connectionId,owner,student}),null);f.control.canReply=true;f.control.enabled=false;assert.equal(await businessAccess(f.env,{connectionId,owner,student}),null);
});
test('draft passwords live only in RAM; cancellation wipes the draft and SQL contains no fields',async t=>{
 const f=fixture(t);await f.setup();const actor=new BusinessStudentSession(f.env);await request(actor,start());await fill(actor);const serialized=JSON.stringify(f.binds);for(const secret of [fields.password,fields.login,fields.name,fields.latin,fields.server])assert.ok(!serialized.includes(secret));await request(actor,callback(actor,'cancel'));assert.equal(actor.draft,null);assert.equal((await grantFor(f.env,connectionId,student)).status,'cancelled');
});
test('buttons bind nonce, student and revision; strangers and old buttons cannot mutate state',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());let r=await request(a,callback(a,'begin',110,{caller:'555002'}));assert.equal(r.error,'forbidden');r=await request(a,callback(a,'begin',111,{nonce:'0000000000000000'}));assert.equal(r.error,'stale');await request(a,callback(a,'begin',112));assert.equal(a.draft.phase,'name');r=await request(a,callback(a,'cancel',113,{revision:0}));assert.equal(r.error,'stale');assert.equal(a.draft.phase,'name');
});
test('membership is checked per answer; group privilege loss cancels access',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());f.control.studentMember=false;assert.equal((await request(a,callback(a,'begin',110))).error,'membership');assert.equal(a.draft.phase,'invited');f.control.studentMember=true;f.control.groupAdmin=false;assert.equal((await request(a,callback(a,'begin',111))).error,'forbidden');assert.equal(a.draft,null);
});
test('final confirmation writes one encrypted record, exports MetaFactory fields and survives retries',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const cb=callback(a,'confirm');assert.ok((await request(a,cb)).saved);assert.equal(a.draft,null);
 const store=createArchiveStore(f.env),page=await store.readAll(groupId);assert.equal(page.rows.length,1);assert.equal(page.rows[0].login,'00123456');assert.equal(page.rows[0].investorPassword,fields.password);assert.equal(page.rows[0].mentor.id,owner);assert.equal(page.rows[0].origin.id,student);assert.equal(page.rows[0].broker,fields.broker);assert.equal(Number(page.rows[0].sourceMessageId),FORM_MESSAGE_BASE+1);
 const sql=JSON.stringify(f.binds);for(const secret of [fields.password,fields.name,fields.latin,fields.login,fields.server])assert.ok(!sql.includes(secret));
 assert.ok((await request(a,cb)).ignored);assert.equal((await store.status(groupId)).totalRows,1);
 const workbook=new TextDecoder().decode(buildArchiveWorkbook(buildArchiveView(page)));assert.ok(workbook.includes('name="MetaFactory"'));assert.ok(workbook.includes('Synthetic&lt;&amp; Internal9!'));assert.ok(workbook.includes('00123456'));assert.ok(workbook.includes('InvestorAlternatives'));
});
test('same login with conflicting information is never overwritten',async t=>{
 const f=fixture(t);await f.setup();await createArchiveStore(f.env).saveMessage({groupId,messageId:1,order:1,rows:[{...formRecord({fields}),investorPassword:'PriorSynthetic9!',investorCandidates:['PriorSynthetic9!']}],mentor:{id:owner}});
 const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);assert.equal((await request(a,callback(a,'confirm'))).error,'account_conflict');assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
test('actor restart expires unconfirmed memory without resurrecting an old start update',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());a.destroy();const b=new BusinessStudentSession(f.env);t.after(()=>b.destroy());assert.ok((await request(b,start())).replayed);assert.equal(b.draft,null);assert.ok((await request(b,start({updateId:101,messageId:11}))).ok);assert.ok(b.draft);
});
test('business traffic never falls through to CRM/AI; owner command starts selected chat only',async t=>{
 const f=fixture(t);await f.setup();let next=0;const middleware=businessStudentMiddleware();
 const ctx={env:f.env,update:{update_id:100,business_message:{business_connection_id:connectionId,message_id:10,date:Math.floor(Date.now()/1000),from:{id:Number(owner)},chat:{id:Number(student),type:'private'},text:'/student_form'}},from:{id:Number(owner)}};
 await middleware(ctx,()=>next++);assert.equal(next,0);assert.equal(f.actors.size,1);
 await middleware({...ctx,update:{update_id:101,business_message:{...ctx.update.business_message,message_id:11,from:{id:Number(student)},text:'Unrelated synthetic text'}}},()=>next++);assert.equal(next,0);
 await middleware({env:f.env,update:{update_id:102},chat:{id:123,type:'group'},message:{text:'hello'}},()=>next++);assert.equal(next,1);
});
test('forwards, media and edits cannot silently fill form fields',async t=>{
 const f=fixture(t);await f.setup();const mid=businessStudentMiddleware();let next=0;const base={business_connection_id:connectionId,message_id:10,date:Math.floor(Date.now()/1000),from:{id:Number(student)},chat:{id:Number(student),type:'private'},text:fields.password};
 for(const message of [{...base,forward_origin:{type:'hidden_user'}},{...base,text:undefined,document:{file_id:'synthetic'}}])await mid({env:f.env,update:{update_id:150,business_message:message}},()=>next++);
 await mid({env:f.env,update:{update_id:151,edited_business_message:base}},()=>next++);assert.equal(next,0);assert.equal(f.actors.size,0);
});
test('lost commit response recovers the existing encrypted row after actor restart',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const old=f.env.STUDENT_IMPORT_SESSIONS.get;
 f.env.STUDENT_IMPORT_SESSIONS.get=name=>({fetch:async req=>{const response=await old(name).fetch(req);if((await response.clone().json()).saved)throw Error('Synthetic transport loss');return response;}});
 await assert.rejects(()=>a.handle(callback(a,'confirm')));a.destroy();f.env.STUDENT_IMPORT_SESSIONS.get=old;
 assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
 const b=new BusinessStudentSession(f.env);t.after(()=>b.destroy());assert.ok((await request(b,start({updateId:101,messageId:11}))).ok);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
test('a crash before encrypted save can recover a committing grant without retaining the password',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());a.destroy();await f.env.DB.prepare("UPDATE business_student_grants SET status='committing'").run();
 const b=new BusinessStudentSession(f.env);t.after(()=>b.destroy());assert.ok((await request(b,start({updateId:101,messageId:11}))).ok);assert.equal((await grantFor(f.env,connectionId,student)).start_message,11);assert.ok(!JSON.stringify(f.binds).includes(fields.password));
});
test('reused/randomized Telegram update IDs use distinct reserved source IDs and message ordering',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);await request(a,callback(a,'confirm'));
 assert.ok((await request(a,start({updateId:50,messageId:200}))).ok);await fill(a);a.draft.fields.login='00987654';assert.ok((await request(a,callback(a,'confirm',51))).saved);
 const page=await createArchiveStore(f.env).readAll(groupId);assert.equal(page.rows.length,2);assert.equal(new Set(page.rows.map(r=>r.sourceMessageId)).size,2);
});
test('plain typed answers require the latest prompt; expiry and deletions erase draft memory',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await request(a,callback(a,'begin',110));
 let r=await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),replyToMessageId:122,text:'Ali Rezaei'});assert.ok(r.ignored);assert.equal(a.draft.phase,'name');
 r=await request(a,{...start(),caller:student,action:'text',updateId:112,messageId:125,date:Math.floor(Date.now()/1000),replyToMessageId:123,text:'Ali Rezaei'});assert.ok(r.ok);assert.equal(a.draft.phase,'platform');
 await request(a,{...start(),caller:student,action:'deleted',updateId:113,messageId:125,deletedIds:[125]});assert.equal(a.draft,null);
 await request(a,start({updateId:114,messageId:126}));a.draft.expiresAt=Date.now()-1;const cb=callback(a,'begin',115);assert.ok((await request(a,cb)).ignored);assert.equal(a.draft,null);
});
test('revoked business rights deny subsequent input without saving any credentials',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const cb=callback(a,'confirm');f.control.enabled=false;assert.equal((await request(a,cb)).error,'forbidden');assert.equal(a.draft,null);assert.equal(f.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='student_archive_items'").get().n,0);
});
test('status endpoint is authenticated and enabling webhook updates is POST only',async t=>{
 const f=fixture(t);const {default:worker}=await import('../src/worker.js');f.env.ADMIN_KEY='synthetic-admin';
 for(const path of ['status','enable'])assert.equal((await worker.fetch(new Request('https://synthetic.invalid/admin/business-student-'+path),f.env,{})).status,401);
 assert.equal((await worker.fetch(new Request('https://synthetic.invalid/admin/business-student-enable',{headers:{'x-admin-key':'synthetic-admin'}}),f.env,{})).status,405);
});
test('expired committing metadata reconciles an already saved row and allows a new invitation',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);await request(a,callback(a,'confirm'));
 await f.env.DB.prepare("UPDATE business_student_grants SET status='committing',expires_at=1").run();
 const b=new BusinessStudentSession(f.env);t.after(()=>b.destroy());assert.ok((await request(b,start({updateId:101,messageId:200}))).ok);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);assert.equal((await grantFor(f.env,connectionId,student)).start_message,200);
});
test('student screens are concise, neutral and never name backend software or a preferred broker',()=>{
 const s=createDraft({});s.fields={...fields};
 for(const phase of ['invited','name','latin','platform','broker','type','login','server','password','second','review','edit']){
  s.phase=phase;const view=prompt(s),text=JSON.stringify(view);assert.ok(!/MetaFactory|متافکتوری|بروکر معتمد|سرور حدس|صفرهای اول|آزمون بعدی/i.test(text));assert.ok(!text.includes(fields.password));assert.ok(!view.reply_markup.inline_keyboard.flat().some(b=>b.text==='سؤال دارم'));assert.ok(view.reply_markup.inline_keyboard.flat().some(b=>b.text==='انصراف'));
 }
 s.phase='broker';assert.ok(prompt(s).text.includes('نام بروکر حسابتان را فارسی یا انگلیسی بنویسید.'));assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':trusted')));
});
test('questions and the help button leave the current step, saved values and revision intact',()=>{
 const s=createDraft({});s.fields={...fields};s.phase='password';const before=JSON.stringify(s);
 for(const text of ['پسورد رو از کجا باید پیدا کنم؟','رمز ندارم','چطور رمز اینوستور بسازم؟','Where can I find my investor password?']){
  const out=advance(s,{action:'text',text});assert.ok(out.help);assert.ok(!out.error);assert.equal(JSON.stringify(s),before);assert.ok(!out.help.includes(fields.password));
 }
 assert.ok(advance(s,{action:'help'}).help);assert.equal(JSON.stringify(s),before);
 const result=advance(s,{action:'text',text:'Question?Pass<&9!'});assert.ok(!result.error);assert.equal(s.fields.password,'Question?Pass<&9!');assert.equal(s.phase,'review');
});
test('ordinary English password symbols are not mistaken for single-word questions',()=>{
 for(const value of ['What?Pass9!','Where?Pass<&9!','Why?Both&9!','Synthetic? Internal9!']){
  const s=createDraft({});s.phase='password';s.fields={...fields};const out=advance(s,{action:'text',text:value});assert.ok(!out.help);assert.equal(s.fields.password,value);assert.equal(s.phase,'review');
 }
});
test('unrelated questions are referred to the mentor without being saved as account data',()=>{
 const s=createDraft({});s.phase='broker';s.fields={name:'Synthetic Student'};const before=JSON.stringify(s);
 const out=advance(s,{action:'text',text:'آیا فردا بازار باز است؟'});assert.ok(out.help.includes('منتور'));assert.equal(JSON.stringify(s),before);
 const second=advance(s,{action:'text',text:'چی بنویسم؟'});assert.ok(second.help);assert.equal(JSON.stringify(s),before);
 advance(s,{action:'text',text:'آلپاری'});assert.equal(s.fields.broker,'آلپاری');assert.equal(s.phase,'type');
});
test('help can be requested for another field without consuming its value or moving the form',()=>{
 const s=createDraft({});s.fields={...fields};s.phase='login';const before=JSON.stringify(s);const out=advance(s,{action:'text',text:'سرور رو از کجا بیارم؟'});assert.ok(out.help.includes('Server'));assert.equal(JSON.stringify(s),before);
});
test('final copy block has five complete fields and escapes password characters losslessly',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticAlternative9!'};s.phase='review';const receipt=accountReceipt(s);
 assert.equal(receipt.parse_mode,'HTML');assert.ok(!/MetaFactory|متافکتوری|بروکر معتمد/i.test(receipt.text));const block=receipt.text.match(/<pre>([\s\S]*?)<\/pre>/)[1].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');assert.deepEqual(block.split('\n'),['Name: Ali Rezaei','Platform: MT5','Account Number: 00123456','Server: WMMarkets-Demo','Investor Password: '+fields.password]);assert.ok(!receipt.text.includes('SyntheticAlternative9!'));assert.ok(receipt.text.length<4096);
});
test('help in business chat preserves draft privacy and allows the same password step to continue',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='password';delete a.draft.fields.password;
 const before=f.calls.length;await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'پسورد رو از کجا پیدا کنم؟'});assert.equal(a.draft.phase,'password');assert.equal(a.draft.fields.password,undefined);assert.ok(!JSON.stringify(f.binds).includes('پسورد رو از کجا'));
 assert.ok(f.calls.slice(before).some(c=>['sendMessage','editMessageText'].includes(c.method)&&c.body.text.includes('کابین')));
 await request(a,{...start(),caller:student,action:'text',updateId:112,messageId:a.draft.promptMessageId+1,date:Math.floor(Date.now()/1000),text:fields.password});assert.equal(a.draft.phase,'review');assert.equal(a.draft.fields.password,fields.password);
});
test('successful save sends the copyable receipt only to the same student business chat',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const before=f.calls.length;assert.ok((await request(a,callback(a,'confirm'))).saved);
 const receipt=f.calls.slice(before).find(c=>c.method==='sendMessage'&&c.body.parse_mode==='HTML');assert.ok(receipt);assert.equal(receipt.body.chat_id,student);assert.equal(receipt.body.business_connection_id,connectionId);assert.ok(receipt.body.text.includes('Synthetic&lt;&amp; Internal9!'));assert.ok(!receipt.body.text.includes('MetaFactory'));
});
test('cleanup requires both deletion rights before starting a new form',async t=>{
 const f=fixture(t);await f.setup();f.control.canDelete=false;const a=new BusinessStudentSession(f.env);assert.equal((await request(a,start())).error,'cleanup_permissions');assert.equal(a.draft,null);assert.ok(!f.calls.some(c=>c.method==='deleteBusinessMessages'));
});
test('button steps edit the prompt and typed answers move only the current question to the bottom',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await request(a,callback(a,'begin',110));await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'Synthetic Student'});
 assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,2);assert.equal(f.calls.filter(c=>c.method==='editMessageText').length,1);assert.equal(a.draft.promptMessageId,125);assert.ok(f.calls.some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(123)));assert.equal(a.draft.phase,'platform');
});
test('cleanup deletes only tracked form messages, only after save and successful final delivery',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await request(a,callback(a,'begin',110));await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'Synthetic Student'});await fill(a);const cb=callback(a,'confirm',112),nonce=a.draft.nonce;
 assert.ok(!f.calls.some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.some(id=>[10,124].includes(id))));const result=await request(a,cb);assert.ok(result.saved&&result.cleaned);
 const receipt=f.calls.find(c=>c.method==='sendMessage'&&c.body.parse_mode==='HTML'),deleted=f.calls.filter(c=>c.method==='deleteBusinessMessages').flatMap(c=>c.body.message_ids);assert.deepEqual([...deleted].sort((a,b)=>a-b),[10,123,124,125]);assert.ok(!deleted.includes(receipt.body.chat_id));assert.ok(!deleted.includes(receipt.body.message_id));assert.ok(!deleted.includes(1));assert.ok(!deleted.includes(122));
 assert.ok(f.calls.findIndex(c=>c===receipt)<f.calls.findIndex(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(124)));assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
 const remaining=await a.messages.list({connectionId,student,owner,nonce});assert.deepEqual(remaining.map(row=>({...row})),[{message_id:126,kind:'receipt'}]);
});
test('failed final delivery keeps form answers and permits confirmation retry without duplicate records',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);const cb=callback(a,'confirm');f.control.delivery=false;
 assert.equal((await request(a,cb)).error,'receipt_delivery');assert.ok(a.draft?.locked);assert.ok(!f.calls.some(c=>c.method==='deleteBusinessMessages'));assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
 f.control.delivery=true;assert.ok((await request(a,cb)).saved);assert.equal(a.draft,null);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
test('failed deletion retains exact IDs and exposes a retry without claiming cleanup success',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce;f.control.deleteOk=false;const r=await request(a,callback(a,'confirm'));assert.ok(r.saved);assert.equal(r.cleaned,false);
 const rows=await a.messages.list({connectionId,student,owner,nonce});assert.ok(rows.some(row=>row.kind==='start'));const receipt=rows.find(row=>row.kind==='receipt');assert.ok(receipt);
 const last=f.calls.findLast(c=>c.method==='editMessageReplyMarkup');assert.ok(last.body.reply_markup.inline_keyboard.flat().some(b=>b.callback_data?.endsWith(':cleanup')));
 f.control.deleteOk=true;const b=new BusinessStudentSession(f.env);const retry={...start(),caller:student,action:'cleanup',callback:true,nonce,revision:0,updateId:210,messageId:receipt.message_id};assert.ok((await request(b,retry)).cleaned);assert.equal((await b.messages.list({connectionId,student,owner,nonce})).length,1);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
test('receipt deletion is bound to the exact chat, sender, nonce and receipt ID and leaves account data intact',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce;await request(a,callback(a,'confirm'));const receipt=await a.messages.receipt({connectionId,student,owner,nonce});
 const action={...start(),caller:student,action:'delete_receipt',callback:true,nonce,revision:0,updateId:220,messageId:receipt.message_id};const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;
 for(const extra of [{caller:'555002'},{student:'555002',caller:'555002'},{nonce:'0000000000000000'},{messageId:receipt.message_id-1},{revision:1}])assert.equal((await request(a,{...action,...extra})).error,'forbidden');
 assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);assert.ok((await request(a,action)).deleted);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);assert.equal(await a.messages.receipt({connectionId,student,owner,nonce}),null);
});
test('mentor can remove their own receipt without gaining student form editing privileges',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce;await request(a,callback(a,'confirm'));const receipt=await a.messages.receipt({connectionId,student,owner,nonce});assert.ok((await request(a,{...start(),action:'delete_receipt',callback:true,nonce,revision:0,updateId:250,messageId:receipt.message_id})).deleted);
});
test('cancellation removes the current draft transcript but preserves ordinary chat and saved accounts',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await request(a,callback(a,'begin',110));await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'Synthetic Student'});const nonce=a.draft.nonce;
 assert.ok((await request(a,callback(a,'cancel',112))).cancelled);assert.equal(a.draft,null);const deleted=f.calls.filter(c=>c.method==='deleteBusinessMessages').flatMap(c=>c.body.message_ids);assert.deepEqual([...deleted].sort((a,b)=>a-b),[10,123,124,125]);assert.ok(!deleted.includes(122));assert.ok(!JSON.stringify(f.binds).includes('Synthetic Student'));assert.equal((await grantFor(f.env,connectionId,student)).status,'cancelled');
 assert.deepEqual((await a.messages.list({connectionId,student,owner,nonce})).map(row=>row.kind),['receipt']);
});
test('unrelated student questions and mentor conversation are never registered for deletion',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());const nonce=a.draft.nonce;
 await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'آیا فردا بازار باز است؟'});
 assert.ok(!(await a.messages.list({connectionId,student,owner,nonce})).some(row=>row.message_id===124));
});
test('bulk cleanup stays within Telegram limit and never mixes another student chat',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env),scope={connectionId,student,owner,nonce:'1234567890abcdef'};
 for(let id=1;id<=205;id++)await a.messages.add(scope,id,'answer');await a.messages.add({...scope,student:'555002'},999,'answer');await a.messages.add(scope,300,'receipt');
 const out=await a.messages.cleanup(scope);assert.deepEqual(out,{ok:true,removed:205,pending:0});const calls=f.calls.filter(c=>c.method==='deleteBusinessMessages');assert.deepEqual(calls.map(c=>c.body.message_ids.length),[100,100,5]);assert.ok(!calls.some(c=>c.body.message_ids.includes(999)||c.body.message_ids.includes(300)));assert.equal((await a.messages.list({...scope,student:'555002'})).length,1);
});
test('repeating confirmation after a failed cleanup retries without adding a second receipt or status message',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const cb=callback(a,'confirm');f.control.deleteOk=false;await request(a,cb);const before=f.calls.filter(c=>c.method==='sendMessage').length;
 f.control.deleteOk=true;const r=await request(a,cb);assert.ok(r.saved&&r.cleaned);assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,before);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
test('deletion rights revoked after confirmation cannot remove any receipt or metadata',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce;await request(a,callback(a,'confirm'));const receipt=await a.messages.receipt({connectionId,student,owner,nonce});f.control.canDelete=false;
 const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;assert.equal((await request(a,{...start(),caller:student,action:'delete_receipt',callback:true,nonce,revision:0,updateId:230,messageId:receipt.message_id})).error,'cleanup_permissions');assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);assert.ok(await a.messages.receipt({connectionId,student,owner,nonce}));
});
test('receipt controls through middleware permit only the two actual chat participants',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce;await request(a,callback(a,'confirm'));const receipt=await a.messages.receipt({connectionId,student,owner,nonce});
 const middleware=businessStudentMiddleware(),answers=[];let next=0;const ctx={env:f.env,update:{update_id:300},callbackQuery:{from:{id:Number(owner)},data:`BF:${nonce}:0:delete_receipt`,message:{message_id:receipt.message_id,business_connection_id:connectionId,chat:{id:Number(student),type:'private'}}},answerCallbackQuery:async body=>answers.push(body)};
 await middleware(ctx,()=>next++);assert.equal(next,0);assert.equal(await a.messages.receipt({connectionId,student,owner,nonce}),null);assert.ok(answers.some(value=>value.text==='پیام حذف شد.'));
});
test('complete seven-stage conversation leaves exactly the final receipt tracked and preserves all account fields',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());let update=110;const nonce=a.draft.nonce,answers=[];
 const click=action=>request(a,callback(a,action,update++));
 const text=async value=>{const messageId=f.control.nextMessageId;answers.push(messageId);return request(a,{...start(),caller:student,action:'text',updateId:update++,messageId,date:Math.floor(Date.now()/1000),text:value});};
 await click('begin');await text('علی رضایی');await click('MT5');await text('WM Markets');await click('Demo');await text('۰۰۱۲۳۴۵۶');await text('WMMarkets-Demo');await text(fields.password);assert.equal(a.draft.phase,'review');
 const deletedBefore=f.calls.filter(c=>c.method==='deleteBusinessMessages').flatMap(c=>c.body.message_ids);assert.ok(answers.every(id=>!deletedBefore.includes(id)));assert.ok(!deletedBefore.includes(10));
 const result=await click('confirm');assert.ok(result.saved&&result.cleaned);const remaining=await a.messages.list({connectionId,owner,student,nonce});assert.equal(remaining.length,1);assert.equal(remaining[0].kind,'receipt');
 const deletedAfter=f.calls.filter(c=>c.method==='deleteBusinessMessages').flatMap(c=>c.body.message_ids);assert.ok(answers.every(id=>deletedAfter.includes(id)));assert.ok(deletedAfter.includes(10));assert.ok(!deletedAfter.includes(9));assert.ok(!deletedAfter.includes(remaining[0].message_id));
 const [row]=(await createArchiveStore(f.env).readAll(groupId)).rows;for(const key of ['originalName','latinName','platform','login','server','investorPassword'])assert.equal(row[key],({originalName:fields.name,latinName:fields.latin,platform:fields.platform,login:fields.login,server:fields.server,investorPassword:fields.password})[key]);
});
test('a failed replacement-question deletion remains tracked for final cleanup',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());const nonce=a.draft.nonce;await request(a,callback(a,'begin',110));f.control.deleteOk=false;await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'Synthetic Student'});
 assert.equal((await a.messages.list({connectionId,student,owner,nonce})).filter(row=>row.kind==='prompt').length,2);f.control.deleteOk=true;await fill(a);assert.ok((await request(a,callback(a,'confirm',112))).cleaned);assert.deepEqual((await a.messages.list({connectionId,student,owner,nonce})).map(row=>row.kind),['receipt']);
});
test('Persian full name is transliterated automatically without an English confirmation step',()=>{
 const s=createDraft({});advance(s,{action:'begin'});advance(s,{action:'text',text:'علی رضایی'});assert.equal(s.phase,'platform');assert.equal(s.fields.name,'علی رضایی');assert.equal(s.fields.latin,'Ali Rezaei');
 const screen=prompt(s);assert.ok(screen.text.startsWith('۲ از ۷'));assert.ok(!JSON.stringify(screen).includes('latin_ok'));
});
test('editing a name regenerates Latin spelling and returns directly to review',()=>{
 const s=createDraft({});s.fields={...fields};s.phase='review';advance(s,{action:'edit'});assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':field_latin')));advance(s,{action:'field_name'});advance(s,{action:'text',text:'Sara Ahmadi'});assert.equal(s.phase,'review');assert.equal(s.fields.latin,'Sara Ahmadi');assert.equal(s.fields.name,'Sara Ahmadi');assert.equal(s.fields.login,fields.login);assert.equal(s.fields.password,fields.password);
});
test('all seven student steps have consistent progress labels without asking for Latin approval',()=>{
 const s=createDraft({});s.fields={...fields};let step=1;for(const [phase,digit]of [['name','۱'],['platform','۲'],['broker','۳'],['type','۴'],['login','۵'],['server','۶'],['password','۷']]){s.phase=phase;assert.ok(prompt(s).text.startsWith(digit+' از ۷'));assert.ok(!JSON.stringify(prompt(s)).includes('latin_ok'));step++;}assert.equal(step,8);
});
test('automatic name conversion handles Arabic letter variants and Persian diacritics without changing the original',()=>{
 const s=createDraft({});advance(s,{action:'begin'});advance(s,{action:'text',text:'عَلِيّ رضايي'});assert.equal(s.fields.name,'عَلِيّ رضايي');assert.equal(s.fields.latin,'Ali Rezaei');assert.equal(s.phase,'platform');
});
test('server step sends the annotated guide photo with the bound form caption and buttons',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='login';await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'00123456'});
 assert.equal(a.draft.phase,'server');assert.equal(a.draft.promptKind,'photo');const photo=f.calls.find(c=>c.method==='sendPhoto');assert.ok(photo);assert.equal(photo.body.chat_id,student);assert.equal(photo.body.business_connection_id,connectionId);assert.ok(photo.body.photo.endsWith('/assets/student/server-name-guide.png'));assert.ok(photo.body.caption.startsWith('۶ از ۷'));assert.ok(photo.body.reply_markup.inline_keyboard.flat().every(b=>b.callback_data.startsWith('BF:'+a.draft.nonce+':')));assert.ok(!photo.body.caption.includes(fields.password));
});
test('photo prompt updates use captions and valid server input returns to a text password prompt',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='review';await request(a,callback(a,'edit',111));await request(a,callback(a,'field_server',112));assert.equal(a.draft.promptKind,'photo');const photoId=a.draft.promptMessageId;
 await request(a,callback(a,'help',113));assert.ok(f.calls.some(c=>c.method==='editMessageCaption'&&c.body.message_id===photoId));assert.ok(!f.calls.some(c=>c.method==='editMessageText'&&c.body.message_id===photoId));
 // In edit mode a corrected server returns directly to the text review.
 await request(a,{...start(),caller:student,action:'text',updateId:114,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:'WMMarkets-Demo'});assert.equal(a.draft.phase,'review');assert.equal(a.draft.promptKind,'text');assert.ok(f.calls.some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(photoId)));
});
test('image failure falls back to a usable text question without inventing account data',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='login';f.control.photoOk=false;
 await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:124,date:Math.floor(Date.now()/1000),text:'00123456'});assert.equal(a.draft.phase,'server');assert.equal(a.draft.promptKind,'text');const fallback=f.calls.findLast(c=>c.method==='sendMessage');assert.ok(fallback.body.text.includes('نام کامل سرور'));assert.ok(!fallback.body.text.includes('در تصویر'));assert.equal(a.draft.fields.server,fields.server);
});
test('account number and server stages show their distinct guides with correct captions',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='type';await request(a,callback(a,'Demo',111));
 assert.equal(a.draft.phase,'login');assert.equal(a.draft.promptKind,'photo');const photo=f.calls.findLast(c=>c.method==='sendPhoto');assert.ok(photo.body.caption.startsWith('۵ از ۷'));assert.ok(photo.body.caption.includes('فلش «شماره حساب»'));assert.ok(!photo.body.caption.includes(fields.password));assert.equal(photo.body.chat_id,student);assert.equal(photo.body.business_connection_id,connectionId);
 const first=photo.body.photo,old=a.draft.promptMessageId;await request(a,{...start(),caller:student,action:'text',updateId:112,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:'۰۰۱۲۳۴۵۶'});
 assert.equal(a.draft.phase,'server');assert.equal(a.draft.fields.login,'00123456');assert.equal(a.draft.promptKind,'photo');const next=f.calls.findLast(c=>c.method==='sendPhoto');assert.notEqual(next.body.photo,first);assert.ok(first.endsWith('/account-number-guide.png'));assert.ok(next.body.photo.endsWith('/server-name-guide.png'));assert.ok(next.body.caption.startsWith('۶ از ۷'));assert.ok(f.calls.some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(old)));
});
test('account guide delivery failure still asks for login without referring to a missing picture',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='type';f.control.photoOk=false;await request(a,callback(a,'Demo',111));assert.equal(a.draft.phase,'login');assert.equal(a.draft.promptKind,'text');const fallback=f.calls.findLast(c=>c.method==='sendMessage');assert.ok(fallback.body.text.includes('(Login)'));assert.ok(!/فلش|تصویر/.test(fallback.body.text));assert.equal(a.draft.fields.login,fields.login);
});
test('back navigation preserves every field and reaches the previous step without clearing passwords',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticSecond9!'};s.phase='password';const before=JSON.stringify(s.fields);
 for(const phase of ['server','login','type','broker','platform','name','invited']){const rev=s.revision;assert.ok(!advance(s,{action:'back'}).error);assert.equal(s.phase,phase);assert.equal(s.revision,rev+1);assert.equal(JSON.stringify(s.fields),before);}
 assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':back')));
});
test('returning to a populated field offers validated continuation without exposing passwords',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticSecond9!'};s.phase='review';advance(s,{action:'back'});assert.equal(s.phase,'password');const view=prompt(s);assert.ok(view.reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':keep')));assert.ok(!JSON.stringify(view).includes(fields.password));assert.ok(!JSON.stringify(view).includes(s.fields.second));
 advance(s,{action:'keep'});assert.equal(s.phase,'review');assert.equal(s.fields.password,fields.password);assert.equal(s.fields.second,'SyntheticSecond9!');
 s.phase='server';advance(s,{action:'back'});assert.equal(s.phase,'login');advance(s,{action:'keep'});assert.equal(s.phase,'server');assert.equal(s.fields.login,fields.login);
});
test('back out of edits returns to its starting panel without replacing any data',()=>{
 const s=createDraft({});s.fields={...fields};s.phase='review';const before=JSON.stringify(s.fields);advance(s,{action:'edit'});advance(s,{action:'field_login'});advance(s,{action:'back'});assert.equal(s.phase,'edit');assert.equal(JSON.stringify(s.fields),before);advance(s,{action:'back'});assert.equal(s.phase,'review');
 advance(s,{action:'second'});advance(s,{action:'back'});assert.equal(s.phase,'review');assert.equal(JSON.stringify(s.fields),before);
});
test('remove alternate password changes only the alternate and hides its delete button afterwards',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticSecond9!'};s.phase='review';advance(s,{action:'edit'});assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':clear_second')));const prior={...s.fields};advance(s,{action:'clear_second'});assert.equal(s.phase,'review');assert.equal(s.fields.second,undefined);delete prior.second;assert.deepEqual(s.fields,prior);assert.deepEqual(formRecord(s).investorCandidates,[fields.password]);advance(s,{action:'edit'});assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data.endsWith(':clear_second')));
});
test('alternate deletion is not accepted while receiving an unrelated field',()=>{
 const s=createDraft({});s.fields={...fields,second:'SyntheticSecond9!'};s.phase='login';const before=JSON.stringify(s);assert.ok(advance(s,{action:'clear_second'}).error);assert.equal(JSON.stringify(s),before);
});
test('back between photo stages actually switches the image rather than only changing its caption',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.phase='login';await request(a,{...start(),caller:student,action:'text',updateId:111,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:fields.login});assert.equal(a.draft.phase,'server');const serverPhoto=a.draft.promptMessageId;assert.ok(a.draft.promptGuide.endsWith('/server-name-guide.png'));
 await request(a,callback(a,'back',112));assert.equal(a.draft.phase,'login');assert.ok(a.draft.promptGuide.endsWith('/account-number-guide.png'));assert.notEqual(a.draft.promptMessageId,serverPhoto);assert.ok(f.calls.some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(serverPhoto)));
 await request(a,callback(a,'keep',113));assert.equal(a.draft.phase,'server');assert.ok(a.draft.promptGuide.endsWith('/server-name-guide.png'));assert.equal(a.draft.fields.login,fields.login);
});
test('back and alternate removal continue to enforce per-student revision and identity checks',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);t.after(()=>a.destroy());await request(a,start());await fill(a);a.draft.fields.second='SyntheticSecond9!';a.draft.phase='edit';const old=callback(a,'clear_second',111);assert.equal((await request(a,{...old,caller:'555002'})).error,'forbidden');await request(a,callback(a,'back',112));assert.equal((await request(a,old)).error,'stale');assert.equal(a.draft.fields.second,'SyntheticSecond9!');
});
test('confirmed export after removing an alternate contains only the unchanged primary password',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);a.draft.fields.second='SyntheticRemovedAlternative9!';a.draft.phase='edit';await request(a,callback(a,'clear_second',111));assert.equal(a.draft.phase,'review');assert.ok((await request(a,callback(a,'confirm',112))).saved);
 const page=await createArchiveStore(f.env).readAll(groupId);assert.equal(page.rows.length,1);assert.equal(page.rows[0].investorPassword,fields.password);assert.deepEqual(page.rows[0].investorCandidates,[fields.password]);const workbook=new TextDecoder().decode(buildArchiveWorkbook(buildArchiveView(page)));assert.ok(!workbook.includes('SyntheticRemovedAlternative9!'));assert.ok(workbook.includes('Synthetic&lt;&amp; Internal9!'));
});
test('full navigation with both photos, backtracking and alternate deletion leaves only one final receipt',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());const nonce=a.draft.nonce;let seq=110;
 const click=action=>request(a,callback(a,action,seq++));const text=value=>request(a,{...start(),caller:student,action:'text',updateId:seq++,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:value});
 await click('begin');await text('علی رضایی');await click('MT5');await text('WM Markets');await click('Demo');await text('۰۰۱۲۳۴۵۶');await click('back');await click('keep');await text('WMMarkets-Demo');await text(fields.password);await click('edit');await click('second');await text('SyntheticRemove9!');await click('edit');await click('clear_second');await click('back');await click('keep');const out=await click('confirm');assert.ok(out.saved&&out.cleaned);assert.equal(a.draft,null);
 const remaining=await a.messages.list({connectionId,student,owner,nonce});assert.deepEqual(remaining.map(r=>r.kind),['receipt']);const rows=(await createArchiveStore(f.env).readAll(groupId)).rows;assert.equal(rows.length,1);assert.deepEqual(rows[0].investorCandidates,[fields.password]);assert.equal(rows[0].login,'00123456');
 const photoUrls=new Set(f.calls.filter(c=>c.method==='sendPhoto').map(c=>c.body.photo));assert.equal(photoUrls.size,2);const deleted=f.calls.filter(c=>c.method==='deleteBusinessMessages').flatMap(c=>c.body.message_ids);assert.ok(!deleted.includes(remaining[0].message_id));assert.ok(!deleted.includes(9));
});
test('current form and final keyboard have no delete-labelled buttons',async()=>{
 const {receiptKeyboard}=await import('../src/businessStudent/cleanup.js');const s=createDraft({});s.fields={...fields,second:'SyntheticAlternative9!'};
 for(const phase of ['invited','name','platform','broker','type','login','server','password','second','review','edit']){s.phase=phase;assert.ok(!prompt(s).reply_markup.inline_keyboard.flat().some(b=>b.text.includes('حذف')));}
 assert.ok(!JSON.stringify(receiptKeyboard(s.nonce,false,accountReceipt(s).block)).includes('حذف'));assert.ok(!JSON.stringify(receiptKeyboard(s.nonce,true)).includes('حذف'));
});
test('final copy button contains only the exact block; long blocks use native code-copy without truncation',async()=>{
 const {receiptKeyboard}=await import('../src/businessStudent/cleanup.js');const s=createDraft({});s.fields={...fields};const short=accountReceipt(s);assert.ok(short.text.includes('کپی و همین‌جا ارسال'));assert.deepEqual(receiptKeyboard(s.nonce,false,short.block).inline_keyboard,[[{text:'کپی متن نهایی',copy_text:{text:short.block}}]]);
 s.fields.password='A'.repeat(250)+'<&9!';const long=accountReceipt(s);assert.ok(long.block.length>256);assert.ok(long.block.endsWith(s.fields.password));assert.deepEqual(receiptKeyboard(s.nonce,false,long.block).inline_keyboard,[]);assert.ok(long.text.includes('<pre>'));
});
test('the actual student message replaces the bot copy without sending any new bot-authored final message',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));assert.equal(a.draft,null);
 const source=(await a.handoff.get({connectionId,owner,student,nonce})).source_message_id,nativeId=f.control.nextMessageId,before=f.calls.length;
 const result=await request(a,{...start(),caller:student,action:'text',updateId:220,messageId:nativeId,date:Math.floor(Date.now()/1000),text:block});assert.ok(result.studentFinal&&result.cleaned);
 const remaining=await a.messages.list({connectionId,owner,student,nonce});assert.deepEqual(remaining.map(r=>({...r})),[{message_id:nativeId,kind:'receipt'}]);assert.ok(f.calls.slice(before).some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(source)));assert.ok(!f.calls.slice(before).some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(nativeId)));assert.ok(!f.calls.slice(before).some(c=>c.method==='sendMessage'));assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
 for(const secret of [fields.password,fields.name,fields.latin,fields.login,fields.server,block])assert.ok(!JSON.stringify(f.binds).includes(secret));
});
test('handoff accepts only the confirmed exact block from the bound student and ignores ordinary chat',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;
 const message={...start(),caller:student,action:'text',updateId:230,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000)};
 for(const text of ['سلام',block.replace('00123456','00123457'),block.replace(fields.password,fields.password.toLowerCase()),block.replace('Internal9!','Internal 9!')])assert.ok((await request(a,{...message,text})).ignored);
 assert.equal((await request(a,{...message,caller:'555002',text:block})).error,'forbidden');assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);assert.equal((await a.handoff.get({connectionId,owner,student,nonce})).student_message_id,0);
});
test('handoff survives actor restart and only normalizes line endings, not password characters',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));
 const b=new BusinessStudentSession(f.env),id=f.control.nextMessageId;const result=await request(b,{...start(),caller:student,action:'text',updateId:240,messageId:id,date:Math.floor(Date.now()/1000),text:'\n'+block.replace(/\n/g,'\r\n')+'\n'});assert.ok(result.studentFinal&&result.cleaned);assert.equal((await b.handoff.get({connectionId,owner,student,nonce})).student_message_id,id);
});
test('expired handoff does not delete or capture a later message',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));await f.env.DB.prepare('UPDATE business_student_handoff SET expires_at=1').run();const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;assert.ok((await request(a,{...start(),caller:student,action:'text',updateId:250,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:block})).ignored);assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);assert.equal((await a.handoff.get({connectionId,owner,student,nonce})).student_message_id,0);
});
test('failed bot-copy removal preserves the real student final and retries only the scoped bot copy',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));const source=(await a.handoff.get({connectionId,owner,student,nonce})).source_message_id,nativeId=f.control.nextMessageId;f.control.deleteOk=false;
 const result=await request(a,{...start(),caller:student,action:'text',updateId:260,messageId:nativeId,date:Math.floor(Date.now()/1000),text:block});assert.ok(result.studentFinal);assert.equal(result.cleaned,false);assert.equal((await a.messages.list({connectionId,owner,student,nonce})).length,2);
 f.control.deleteOk=true;const before=f.calls.length;assert.ok((await request(a,{...start(),caller:student,action:'cleanup',callback:true,nonce,revision:0,updateId:261,messageId:source})).cleaned);assert.ok(!f.calls.slice(before).some(c=>c.method==='editMessageReplyMarkup'&&c.body.message_id===nativeId));assert.ok(!f.calls.slice(before).some(c=>c.method==='deleteBusinessMessages'&&c.body.message_ids.includes(nativeId)));assert.deepEqual((await a.messages.list({connectionId,owner,student,nonce})).map(r=>r.message_id),[nativeId]);
});
test('forwarding a template is not treated as an original student final message',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));const middleware=businessStudentMiddleware();let next=0;await middleware({env:f.env,update:{update_id:270,business_message:{business_connection_id:connectionId,message_id:f.control.nextMessageId,date:Math.floor(Date.now()/1000),from:{id:Number(student)},chat:{id:Number(student),type:'private'},text:block,forward_origin:{type:'hidden_user',sender_user_name:'Synthetic'}}}},()=>next++);assert.equal(next,0);assert.equal((await a.handoff.get({connectionId,owner,student,nonce})).student_message_id,0);
});
test('handoff cannot remove the real student message even through a cached delete action',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));const nativeId=f.control.nextMessageId;await request(a,{...start(),caller:student,action:'text',updateId:280,messageId:nativeId,date:Math.floor(Date.now()/1000),text:block});const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;assert.equal((await request(a,{...start(),caller:student,action:'delete_receipt',callback:true,nonce,revision:0,updateId:281,messageId:nativeId})).error,'forbidden');assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);
});
test('handoff supports archive key rotation without exposing plaintext final data in metadata',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const nonce=a.draft.nonce,block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));f.env.STUDENT_ARCHIVE_PREVIOUS_KEY=f.env.STUDENT_ARCHIVE_KEY;f.env.STUDENT_ARCHIVE_KEY='synthetic-rotated-root';const b=new BusinessStudentSession(f.env);assert.ok((await request(b,{...start(),caller:student,action:'text',updateId:290,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:block})).studentFinal);assert.ok(!JSON.stringify(f.binds).includes(fields.password));assert.ok(await b.handoff.get({connectionId,student,owner,nonce}));
});
test('a different later duplicate is left as ordinary chat, while retry of the original student event stays idempotent',async t=>{
 const f=fixture(t);await f.setup();const a=new BusinessStudentSession(f.env);await request(a,start());await fill(a);const block=accountReceipt(a.draft).block;await request(a,callback(a,'confirm'));const event={...start(),caller:student,action:'text',updateId:300,messageId:f.control.nextMessageId,date:Math.floor(Date.now()/1000),text:block};assert.ok((await request(a,event)).studentFinal);assert.ok((await request(a,event)).studentFinal);const before=f.calls.filter(c=>c.method==='deleteBusinessMessages').length;assert.ok((await request(a,{...event,updateId:301,messageId:event.messageId+1})).ignored);assert.equal(f.calls.filter(c=>c.method==='deleteBusinessMessages').length,before);assert.equal((await createArchiveStore(f.env).status(groupId)).totalRows,1);
});
