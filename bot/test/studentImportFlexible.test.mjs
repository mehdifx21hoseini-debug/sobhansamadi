import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFlexibleStudentMessage as parse} from '../src/studentImport/flexible.js';
import {reviewRecords,formatBlocks} from '../src/studentImport/parser.js';
const opts={investorConfirmed:true};
const block=(extra='')=>`Name: Synthetic Tester\nAccount Number: ۰۰۴۲۶۸۰\nInvestor Password: Fake<&Q 7!\nBroker Name: WM Markets\nServer: Demo\nPlatform: MT4${extra}`;
const ready=(text,options=opts)=>reviewRecords(parse(text,3,options));
test('labelled input preserves leading zeros, symbols and internal spaces',()=>{
 const r=ready(block());assert.equal(r.ready.length,1);assert.equal(r.ready[0].login,'0042680');assert.equal(r.ready[0].investorPassword,'Fake<&Q 7!');assert.match(formatBlocks(r.ready)[0],/Fake&lt;&amp;Q 7!/);
});
test('nine entirely synthetic shapes',()=>{
 const shapes=[
 'Sender:\nSynthetic Tester\n✅ Account Number: 0042680\n✅ Investor Password: Fake7!\nBroker Name: WM Markets\nServer: WMMarkets-REAL8\nPlatform: MT4',
 'نام خانوادگی: سارا نوری Sara Noori\nAccount number: 0042681\nInvestor Password: Fake7!\nBroker Name: WM Markets\nServer: Demo\nPlatform: MT4',
 'سارا نوری\n0042682\nFake7!\nWmmarkets\nDemo\nMT4',
 'Account Number: 0042683\nInvestor Password: Fake7!\nBroker Name: WM market\nServer: Real\nPlatform: MT5',
 'Name: Synthetic Tester\nAccount Number: 0042684\nInvestot Password: Fake7!\nBroker Name: WM markets\nServer: Demo\nPlatform: MT4',
 'نام و نام خانوادگی:\nسارا نوری\nاکانت:\n0042685\nرمز:\nFake7!\nبروکر:\nدبلیو ام مارکت mt5\nحساب:\nدمو',
 'به نام خدا 🤍\nسارا نوری\n0042686\nFake7!\nWmmarkets\nDemo\nMT5\nخدمت شما 🌹',
 'سارا(نگار) نوری\nAccount Number: 0042687\nInvestor Password: Fake7!\nBroker Name: WMMarkets\nServer (Real / Demo): Demo\nPlatform (MT4 / MT5): MT4',
 'Synthetic Tester\n0042688 شماره حساب Real\nFake7!\nWm markets\nReal-6 wmmarkets\nMT4'];
 shapes.forEach((s,i)=>{const r=ready(s);assert.equal(r.rows.length,1,`shape ${i}`);if(i===3)assert.equal(r.ready.length,0);else assert.equal(r.ready.length,1,`shape ${i}: ${r.rows[0].issues.join(';')}`);});
});
test('confirmed investor consent required for generic and unlabelled passwords',()=>{
 for(const text of ['Synthetic Tester\n0042680\nFake7!\nWMMarkets\nDemo\nMT4',block().replace('Investor Password','Password')]){assert.equal(ready(text,{}).ready.length,0);assert.equal(ready(text).ready.length,1);}
});
test('master anywhere discards all passwords without echo',()=>{const r=parse(block('\nMaster Password: ForbiddenSynthetic!'),1,opts);assert.ok(r.every(x=>x.investorPassword===''));assert.ok(!JSON.stringify(r).includes('ForbiddenSynthetic!'));assert.ok(!JSON.stringify(r).includes('Fake<&Q'));});
test('two complete accounts retain boundaries',()=>{const r=ready(block()+'\n'+block().replace('0042680','0042681').replace('۰۰۴۲۶۸۰','۰۰۴۲۶۸۱'));assert.equal(r.ready.length,2);});
test('approved server defaults and explicit numbered server',()=>{for(const [p,t,expected]of [['MT4','Demo','WMMarkets-DEMO'],['MT4','Real','WMMarkets-REAL'],['MT5','Demo','WMMarkets-Demo'],['MT5','Real','WMMarkets-Real1']]){assert.equal(ready(block().replace('Platform: MT4',`Platform: ${p}`).replace('Server: Demo',`Server: ${t}`)).ready[0].server,expected);}assert.equal(ready(block().replace('Server: Demo','Server: WMMarkets-REAL8')).ready[0].server,'WMMarkets-REAL8');});
test('explicit account takes precedence over unrelated number',()=>{assert.equal(ready(block()+'\n7654321').ready[0].login,'0042680');});
test('scientific, phone and ambiguous account numbers never guessed',()=>{for(const login of ['4.2E+8','09123456789','42']){const r=ready(`Synthetic Tester\n${login}\nFake7!\nWMMarkets\nDemo\nMT4`);assert.equal(r.ready.length,0);}assert.equal(ready('Synthetic Tester\n0042680\n0042681\nFake7!\nWMMarkets\nDemo\nMT4').ready.length,0);});
test('multiple names stop; supplied Latin spelling wins',()=>{assert.equal(ready('Synthetic Tester\nAnother Person\n0042680\nFake7!\nWMMarkets\nDemo\nMT4').ready.length,0);assert.equal(ready(block().replace('Name: Synthetic Tester','نام خانوادگی: سارا نوری Sara Nouri')).ready[0].latinName,'Sara Nouri');});
test('unlabelled password with internal spaces survives',()=>{assert.equal(ready('Synthetic Tester\n0042680\nFake Q 7!\nWMMarkets\nDemo\nMT4').ready[0].investorPassword,'Fake Q 7!');});
test('master declaration embedded in investor line is never retained',()=>{const r=parse(block().replace('Fake<&Q 7!','ReadSynthetic! Master Password: HiddenSynthetic!'),1,opts);assert.ok(r.every(x=>x.investorPassword===''));assert.ok(!JSON.stringify(r).includes('HiddenSynthetic!'));});
test('conflicting explicit servers need correction',()=>{const r=ready(block('\nServer: WMMarkets-REAL9'));assert.equal(r.ready.length,0);assert.ok(r.issues.length);});
test('unknown broker never receives approved WM defaults',()=>{assert.equal(ready(block().replace('WM Markets','Other Synthetic Broker')).ready.length,0);});
test('name missing never borrowed from broker or metadata',()=>{assert.equal(ready(block().replace('Name: Synthetic Tester\n','')).ready.length,0);});
test('footer never creates phantom account, including between complete blocks',()=>{for(const footer of ['با تشکر','خدمت شما 🌹','سپاس فراوان']){assert.equal(ready(block()+'\n'+footer).rows.length,1);const r=ready(block()+'\n'+footer+'\n'+block().replace('۰۰۴۲۶۸۰','۰۰۴۲۶۸۱'));assert.equal(r.rows.length,2);assert.equal(r.ready.length,2);}});
test('simple Persian introduction and account display-name metadata',()=>{for(const name of ['سارا نوری هستم','من سارا نوری هستم','من سارا نگار نوری هستم']){const r=ready(`${name}\nاسم حسابم fictional alias میاره اسم ایمیلم\n0042680\nFakeOnly9!\nWMMarkets\nDemo\nMT5`);assert.equal(r.ready.length,1);assert.ok(!r.ready[0].originalName.includes('هستم'));assert.ok(!r.ready[0].originalName.includes('حسابم'));}});
test('confirmed multiword structural password preserves exact internal spaces',()=>{const text='Synthetic Tester\n0042680\nPaper  Moon  Phrase\nWMMarkets\nDemo\nMT4';assert.equal(ready(text).ready[0].investorPassword,'Paper  Moon  Phrase');assert.equal(ready(text,{}).ready.length,0);});
test('multiple structural password candidates require review',()=>{assert.equal(ready('Synthetic Tester\n0042680\nPaper Moon Phrase\nOther Secret9!\nWMMarkets\nDemo\nMT4').ready.length,0);});
test('standalone Master label followed by newline discards every credential',()=>{for(const label of ['Master Password','رمز مستر']){const records=parse(block()+`\n${label}\nHiddenSynthetic9!`,1,opts);assert.ok(records.every(r=>!r.investorPassword));assert.ok(!JSON.stringify(records).includes('HiddenSynthetic9!'));assert.ok(!JSON.stringify(records).includes('Fake<&Q'));}});
test('reordered unlabelled generic full server is preserved',()=>{const r=ready('Synthetic Student\nMT5\n00123456\nSynthetic-Demo\nFakeOnlyInvestor9!');assert.equal(r.ready.length,1);assert.equal(r.ready[0].server,'Synthetic-Demo');assert.equal(r.ready[0].investorPassword,'FakeOnlyInvestor9!');});
test('two server-like values cannot be assigned as password',()=>{assert.equal(ready('Synthetic Student\nMT5\n00123456\nSynthetic-Demo\nOther-Real').ready.length,0);});
test('bare password checkmarks are preserved exactly or require review, never rewritten',()=>{for(const password of ['✅FakeOnly9!','✔FakeOnly9!','☑️FakeOnly9!']){const r=ready(`Synthetic Tester\n0042680\n${password}\nWMMarkets\nDemo\nMT4`);for(const row of r.ready)assert.equal(row.investorPassword,password);}});
test('decorated investor labels strip decoration but preserve password symbols',()=>{for(const password of ['✅FakeOnly9!','✔FakeOnly9!','☑️FakeOnly9!']){const r=ready(block().replace('Investor Password: Fake<&Q 7!',`✅ Investor Password: ${password}`));assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,password);}});
test('multiline Master secrets can never become inferred names or workbook fields',()=>{for(const label of ['Master:','Master Password:','Master','Master Password']){const text=`${block()}\n${label}\nHidden Synthetic Words`;const records=parse(text,1,opts);const reviewed=reviewRecords(records);assert.ok(!JSON.stringify(records).includes('Hidden Synthetic Words'));assert.ok(!JSON.stringify(reviewed).includes('Hidden Synthetic Words'));assert.ok(!JSON.stringify(records).includes('Fake<&Q'));assert.equal(reviewed.ready.length,0);assert.deepEqual(formatBlocks(reviewed.ready),[]);assert.ok(records.every(r=>r.investorPassword===''));}});
test('Master-contaminated bare input never infers name login or password',()=>{const records=parse('Synthetic Tester\n0042680\nFakeOnly9!\nWMMarkets\nDemo\nMT4\nMaster:\nHidden Synthetic Words',1,opts);assert.ok(records.every(r=>!r.originalName&&!r.latinName&&!r.login&&!r.investorPassword));assert.ok(!JSON.stringify(records).includes('Hidden Synthetic Words'));});
test('only explicit identity survives Master contamination for error headers',()=>{const records=parse(block()+'\nMaster:\nHidden Synthetic Words',1,opts);assert.equal(records[0].originalName,'Synthetic Tester');assert.equal(records[0].login,'0042680');assert.ok(records[0].issues.some(s=>s.includes('Master')));});
