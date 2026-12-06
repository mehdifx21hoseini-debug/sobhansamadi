import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStudentMessage as parse,reviewRecords as review,formatBlocks,rawBlock,transliterateName} from '../src/studentImport/parser.js';
const sample=(overrides={})=>({...{name:'Ali Rezaei',platform:'MT5',login:'00123456',server:'WMMarkets-Demo',password:'Syn< &  9'},...overrides});
function text(o={}) {const s=sample(o);return `Name: ${s.name}\nPlatform: ${s.platform}\nAccount Number: ${s.login}\nServer: ${s.server}\nInvestor Password: ${s.password}`;}
const result=(s)=>review(parse(s));
test('five-field exact contract; internal spaces, case and symbols preserved',()=>{
 const r=result(text()); assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,'Syn< &  9');
 assert.equal(rawBlock(r.ready[0]),'Name: Ali Rezaei\nPlatform: MT5\nAccount Number: 00123456\nServer: WMMarkets-Demo\nInvestor Password: Syn< &  9');
 assert.equal(formatBlocks(r.ready)[0],'<pre>Name: Ali Rezaei\nPlatform: MT5\nAccount Number: 00123456\nServer: WMMarkets-Demo\nInvestor Password: Syn&lt; &amp;  9</pre>');
});
test('Persian/Arabic digits preserve leading zeros and deterministic Persian name',()=>{
 for(const login of ['۰۰۱۲۳۴۵۶','٠٠١٢٣٤٥٦']) {
 const r=result(`نام و نام خانوادگی: علی رضایی\nمتاتریدر: ۵\nشماره حساب: ${login}\nسرور: WMMarkets-Demo\nرمز اینوستور: Syn!9`);
 assert.equal(r.ready.length,1);assert.equal(r.ready[0].login,'00123456');assert.equal(r.ready[0].originalName,'علی رضایی');assert.equal(r.ready[0].latinName,'Ali Rezaei');
 } assert.equal(transliterateName('علی رضایی'),'Ali Rezaei');
});
test('student English spelling has priority in any field order',()=>{
 const r=result('Investor Password: Syn!9\nServer: WMMarkets-Demo\nنام انگلیسی: Aly Rezayi\nشماره حساب: 00123456\nPlatform: MetaTrader 5\nنام: علی رضایی');
 assert.equal(r.ready.length,1);assert.equal(r.ready[0].latinName,'Aly Rezayi');assert.equal(r.ready[0].originalName,'علی رضایی');
});
test('multiple English names ambiguous; missing and single-word names need correction',()=>{
 for(const s of [text({name:''}),text({name:'Ali'}),text()+'\nEnglish Name: Different Person']) assert.equal(result(s).ready.length,0);
});
test('platform variants and ambiguity',()=>{
 for(const platform of ['MT4','MetaTrader 4','متاتریدر ۴','MetaTrader 5','MT5']) assert.equal(result(text({platform})).ready.length,1);
 for(const platform of ['MT4 MT5','MetaTrader','6','']) assert.equal(result(text({platform})).ready.length,0);
});
test('reject incomplete/scientific/phone/telegram/ticket account; never use unlabelled digits',()=>{
 for(const login of ['12','1.23456E+7','1e8','+989121234567','09121234567','@123456','0012 3456','']) assert.equal(result(text({login})).ready.length,0);
 const s='Name: Ali Rezaei\nMT5\nPhone: 09121234567\nTelegram ID: 12345678\nTicket: 123456\nServer: WMMarkets-Demo\nInvestor Password: Syn123456';
 assert.equal(parse(s)[0].login,'');assert.equal(result(s).ready.length,0);
 assert.equal(result(text()+'\n98765432').ready.length,0);
 assert.equal(result('12345678\n'+text()).ready[0].login,'00123456');
});
test('two complete accounts separated by name or paragraph preserve order',()=>{
 for(const sep of ['\n','\n\n']) {
 const r=result(text()+sep+text({name:'Sara Karimi',login:'00876543'})); assert.equal(r.ready.length,2);assert.deepEqual(r.ready.map(r=>r.login),['00123456','00876543']);
 }
});
test('ambiguous two-account association never distributes a shared password',()=>{
 const r=result('Name: Ali Rezaei\nPlatform: MT5\nAccount: 00123456\nAccount: 00876543\nServer: WMMarkets-Demo\nInvestor Password: SharedSynthetic!');
 assert.equal(r.rows.length,2);assert.equal(r.ready.length,0);assert.ok(r.rows.every(r=>r.investorPassword===''));
 assert.ok(!JSON.stringify(r).includes('SharedSynthetic!'));
});
test('full server required and conflicting servers/type blocked',()=>{
 for(const server of ['Demo','Real','WMMarkets','Broker','']) assert.equal(result(text({server})).ready.length,0);
 for(const extra of ['\nServer: WMMarkets-Live','\nAccount Type: Real']) assert.equal(result(text()+extra).ready.length,0);
 assert.equal(result(text({server:'WMMarkets-Real'})+'\nنوع حساب: دمو').ready.length,0);
});
test('generic passwords are discarded and never marked ready',()=>{
 for(const label of ['Password','رمز','پسورد']) {
 const r=parse(text().replace('Investor Password',label)); assert.equal(r[0].investorPassword,'');assert.ok(!JSON.stringify(review(r)).includes('Syn<'));
 }
});
test('Master anywhere discards all passwords without echo in errors or rows',()=>{
 for(const label of ['Master Password','رمز مستر','Trading Password']) {
 const r=review(parse(text()+`\n${label}: SECRET_SYNTHETIC_MASTER`)); assert.equal(r.ready.length,0);
 assert.ok(!JSON.stringify(r).includes('SECRET_SYNTHETIC_MASTER'));assert.ok(!JSON.stringify(r).includes('Syn<'));assert.equal(r.rows[0].investorPassword,'');
 }
 const r=result(text()+'\n\n'+text({login:'00987654'})+'\nMaster Password: MASTER_SYNTHETIC');assert.ok(r.rows.every(r=>r.investorPassword===''));
});
test('read-only alias, duplicate password disagreement and generic ambiguity',()=>{
 for(const label of ['Read-only password','Read only password','رمز سرمایه‌گذار']) assert.equal(result(text().replace('Investor Password',label)).ready.length,1);
 for(const extra of ['\nInvestor Password: OtherSynthetic','\nPassword: OtherSynthetic']) assert.equal(result(text()+extra).ready.length,0);
});
test('identical duplicates dedupe; conflicting credentials block both, no automatic selection',()=>{
 let r=review([...parse(text(),1),...parse(text(),2)]); assert.equal(r.rows.length,2);assert.equal(r.ready.length,1);
 for(const o of [{password:'OtherSynthetic'},{name:'Sara Karimi'},{server:'WMMarkets-Live'}]) {
 r=review([...parse(text(),1),...parse(text(o),2)]);assert.equal(r.ready.length,0);assert.ok(r.rows.every(r=>!r.ready));
 }
 r=review([...parse(text(),1),...parse(text({platform:'MT4'}),2)]);assert.equal(r.ready.length,2);
});
test('safe issue objects reference account/message/name, preserve opaque IDs',()=>{
 const records=parse(text({server:'Demo'}),3);records[0].id='opaque';const r=review(records);
 assert.equal(r.rows[0].id,'opaque');assert.equal(r.issues[0].login,'00123456');assert.equal(r.issues[0].messageIndex,3);
 assert.ok(!JSON.stringify(r.issues).includes('Syn'));assert.ok(!('raw' in r.rows[0]));
 const missing=review(parse('نام: علی رضایی',3));assert.equal(missing.issues[0].originalName,'علی رضایی');assert.equal(missing.issues[0].login,'');
});
test('chunks split only between whole accounts, never exceed 3800 HTML characters',()=>{
 const ready=review(Array.from({length:50},(_,i)=>parse(text({login:String(100000+i),password:'Synthetic<&'.repeat(10)}),i+1)[0])).ready;
 const chunks=formatBlocks(ready);assert.ok(chunks.length>1);assert.ok(chunks.every(s=>s.length<=3800&&s.startsWith('<pre>')&&s.endsWith('</pre>')));
 assert.equal(chunks.join('').match(/Account Number:/g).length,50);
 for(const chunk of chunks) for(const block of chunk.slice(5,-6).split('\n\n')) assert.equal(block.split('\n').length,5);
 assert.deepEqual(formatBlocks([]),[]);
});
test('formatter rejects unsafe unreviewed content; static errors do not echo secrets',()=>{
 const r=result(text()).ready[0];for(const patch of [{investorPassword:'SYNTHETIC\nextra'},{server:'Bad\nServer'},{login:'1e9'},{latinName:'<script>'}]) {
 assert.throws(()=>formatBlocks([{...r,...patch}]),e=>!e.message.includes('SYNTHETIC'));
 }
 assert.throws(()=>formatBlocks([{...r,investorPassword:'x'.repeat(4000)}]),/size limit/);
});
test('labels within Investor password are preserved verbatim rather than parsed into names',()=>{
 const password='Synthetic Name: Other Person & Password: X < Q';
 const r=result(text({password}));assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,password);assert.equal(r.ready[0].originalName,'Ali Rezaei');
});
test('bare platforms, emoji labels, no-colon labels and inline labelled fields',()=>{
 for(const source of [
 '👤 Name Ali Rezaei\nMT5\nAccount Number 00123456\nServer WMMarkets-Demo\nInvestor Password Syn!9',
 'Name: Ali Rezaei | Platform: MT5 | Account: 00123456 | Server: WMMarkets-Demo\nInvestor Password: Syn!9',
 ]) assert.equal(result(source).ready.length,1);
});
test('oversize passwords cannot be considered ready',()=>{
 assert.equal(result(text({password:'<&'.repeat(1000)})).ready.length,0);
});
test('input is not mutated and returned issue lists are independent',()=>{
 const input=parse(text());const before=JSON.stringify(input);const reviewed=review(input);reviewed.rows[0].issues.push('test');assert.equal(JSON.stringify(input),before);
});
test('account-first reordered multiaccount input cannot steal adjacent name/credentials',()=>{
 const s='Account: 00123456\nName: Ali Rezaei\nPlatform: MT5\nServer: WMMarkets-Demo\nInvestor Password: SynFirst\nAccount: 00876543\nName: Sara Karimi\nPlatform: MT5\nServer: WMMarkets-Demo\nInvestor Password: SynSecond';
 const r=result(s);assert.equal(r.ready.length,0);assert.ok(r.rows.every(r=>!r.investorPassword));
});
test('aggregate encoded account size checked before ready status',()=>{
 assert.equal(result(text({name:'Ali '+'a'.repeat(3800)})).ready.length,0);
});
test('multiword broker names do not establish a full server instance',()=>{
 for(const server of ['IC Markets','IC Markets Global','WM Markets','Pepperstone Group','FxPro.com','Broker DemoName']) {
  assert.equal(result(text({server})).ready.length,0);
 }
 for(const server of ['ICMarketsSC-Live33','IC Markets-Demo','Broker-Server1','MetaQuotes-MT5','Broker-2','Exness-MT5Real6','WMMarkets-Trade1','WMMarkets-EU','Broker_Production','Broker.Primary']) {
  const r=result(text({server}));assert.equal(r.ready.length,1);assert.equal(r.ready[0].server,server);
 }
});
test('master word in name or investor password does not imply Master credentials',()=>{
 for(const patch of [{password:'master'},{name:'Master Trader'}]) {
  const r=result(text(patch));assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,sample(patch).password);
 }
 for(const label of ['Master Password','رمز مستر','Trading Password']) {
  const r=result(text()+`\n${label} SYNTHETIC_MASTER`);assert.equal(r.ready.length,0);assert.ok(r.rows.every(r=>!r.investorPassword));assert.ok(!JSON.stringify(r).includes('SYNTHETIC_MASTER'));
 }
});
test('HTML copy contract roundtrip preserves account count and every field exactly',()=>{
 const inputs=[
 sample({password:'Aa<>&"\'  two  spaces!'}),
 sample({name:'Sara Karimi',login:'00003456',platform:'MT4',server:'ICMarketsSC-Live33',password:'Name: inside &lt; > < &    X'}),
 ];
 const ready=review(inputs.flatMap((s,i)=>parse(text(s),i+1))).ready;
 assert.equal(ready.length,2);
 const decode=s=>s.replace(/&(?:amp|lt|gt|quot|#39);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[x]));
 const pasted=formatBlocks(ready).map(html=>decode(html.slice(5,-6))).join('\n\n');
 const blocks=pasted.split('\n\n').map(block=>Object.fromEntries(block.split('\n').map(line=> {
  const colon=line.indexOf(': ');return [line.slice(0,colon),line.slice(colon+2)];
 })));
 assert.equal(blocks.length,inputs.length);
 for(let i=0;i<inputs.length;i++) assert.deepEqual(blocks[i],{
  Name:inputs[i].name,Platform:inputs[i].platform,'Account Number':inputs[i].login,Server:inputs[i].server,'Investor Password':inputs[i].password,
 });
});

test('safe single-word original name survives missing-login preview and issue reference',()=>{
 const parsed=parse('Name: Ali\nPlatform: MT5\nServer: WMMarkets-Demo\nInvestor Password: SyntheticOnly',3);
 assert.equal(parsed[0].originalName,'Ali');
 const r=review(parsed);assert.equal(r.ready.length,0);assert.equal(r.rows[0].originalName,'Ali');
 assert.equal(r.issues[0].originalName,'Ali');assert.equal(r.issues[0].login,'');assert.equal(r.issues[0].messageIndex,3);
 assert.ok(r.rows[0].issues.some(s=>s.includes('نام کامل')));
 for(const name of ['<script>','Ali: arbitrary raw','123456','Ali & raw']) assert.equal(parse(text({name}))[0].originalName,'');
});
test('explicit shorthand and emoji-glued Master labels discard every password',()=>{
 for(const label of ['Master:','رمز Master:','🔒Master Password:','🔒Master:','🛑رمز Master:']) {
  const r=result(text()+`\n${label} SYNTHETIC_MASTER_VALUE`);
  assert.equal(r.ready.length,0);assert.ok(r.rows.every(r=>!r.investorPassword));
  assert.ok(r.rows.every(r=>r.issues.some(s=>s.includes('Master'))));
  assert.ok(!JSON.stringify(r).includes('SYNTHETIC_MASTER_VALUE'));
 }
});
test('Arabic kaf/yeh label variants accepted without normalizing password values',()=>{
 const password='سنتتيك ي ك <&  ABC';
 const r=result(`نام و نام خانوادگي: علی رضایی\nپلتفرم: MT5\nشماره حساب: 00123456\nسرور: WMMarkets-Demo\nرمز سرمايه‌گذار: ${password}`);
 assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,password);
 assert.equal(result(text({password:'master'})).ready.length,1);
});

test('P1 inline Master declaration inside Investor line discards all credentials everywhere',()=>{
 for(const label of ['Master Password:','Master:','رمز Master:','🔒Master Password:','رمز مستر:']) {
  const parsed=parse(text({password:`Read123 ${label} Secret999`}),7);
  assert.ok(parsed.every(r=>r.investorPassword===''));
  const r=review(parsed);assert.equal(r.ready.length,0);
  assert.ok(r.rows.every(row=>row.issues.some(issue=>issue.includes('Master'))));
  for(const value of [parsed,r.rows,r.issues,formatBlocks(r.ready)]) {
   const serialized=JSON.stringify(value);assert.ok(!serialized.includes('Secret999'));assert.ok(!serialized.includes('Read123'));
  }
 }
 assert.equal(result(text({password:'master'})).ready.length,1);
 assert.equal(result(text({password:'Read123 Master Password without delimiter'})).ready.length,1);
});

test('labels accept one following nonempty value line including exact Investor internals',()=>{
 const s='Name:\nAli Rezaei\nPlatform:\nMT5\nAccount Number:\n\n00123456\nServer:\nWMMarkets-Demo\nInvestor Password:\n  Ab<&  two  spaces!  ';
 const r=result(s);assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,'Ab<&  two  spaces!');
 assert.equal(r.ready[0].login,'00123456');assert.equal(r.ready[0].platform,'MT5');
 const persian=result('نام:\nعلی رضایی\nپلتفرم:\nمتاتریدر ۵\nشماره حساب:\n۰۰۱۲۳۴۵۶\nسرور:\nWMMarkets-Demo\nرمز اینوستور:\nSyn!9');
 assert.equal(persian.ready.length,1);assert.equal(persian.ready[0].latinName,'Ali Rezaei');
});
test('unlabelled password continuation requires correction and never exports a truncated value',()=>{
 for(const password of ['abc\ndef','\nabc\ndef','abc\n\ndef']) {
  const parsed=parse(text({password}));assert.equal(parsed[0].investorPassword,'');
  const r=review(parsed);assert.equal(r.ready.length,0);assert.deepEqual(formatBlocks(r.ready),[]);
  assert.ok(!JSON.stringify(r).includes('abc'));assert.ok(!JSON.stringify(r).includes('def'));
 }
 assert.equal(result(text()+'\nInvestor Password:').ready.length,0);
});
test('bare MT declarations outside a password remain platform fields',()=>{
 for(const platform of ['MT4','MT5']) {
  const s=`Name: Ali Rezaei\nAccount: 00123456\nServer: WMMarkets-Demo\nInvestor Password: Syn!9\n${platform}`;
  const r=result(s);assert.equal(r.ready.length,1);assert.equal(r.ready[0].platform,platform);assert.equal(r.ready[0].investorPassword,'Syn!9');
 }
});

test('next-line Investor value owns embedded non-Master labels without changing password',()=>{
 const password='Ab Name: Other Person &  X';
 const r=result(text({password:'\n'+password}));assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,password);
 assert.equal(result(text({password:'\nRead123 Master Password: Secret999'})).ready.length,0);
});

test('metadata-qualified Account/Login labels never become trading account numbers',()=>{
 for(const label of ['Telegram Account','Ticket Account Number','Phone Login','Mobile Account','شماره تلفن Login']) {
  const metadata=`${label}: 12345678`;
  const noAccount=text().replace('Account Number: 00123456',metadata);
  const r=result(noAccount);assert.equal(r.ready.length,0);assert.equal(r.rows[0].login,'');
  const realAccount=result(metadata+'\n'+text());
  assert.equal(realAccount.ready.length,1);assert.equal(realAccount.ready[0].login,'00123456');
 }
 const inline=result('Telegram Account: 12345678 | '+text());
 assert.equal(inline.ready.length,1);assert.equal(inline.ready[0].login,'00123456');
});
