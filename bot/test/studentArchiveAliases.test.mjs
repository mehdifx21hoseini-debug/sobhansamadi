import test from 'node:test';
import assert from 'node:assert/strict';
import {investorArchiveRows} from '../src/studentImport/archiveFilter.js';
import {parseFlexibleStudentMessage} from '../src/studentImport/flexible.js';
import {reviewRecords} from '../src/studentImport/parser.js';
import {buildArchiveView,buildArchiveWorkbook} from '../src/studentImport/archiveView.js';
// Entirely synthetic reproductions. Never substitute actual student credentials.
const bare='منتورينگ آكادمى ساختگى:\nبه نام خدا 🤍✨\nسارا نوری هستم\nاسم حسابم synthetic alias میاره اسم ایمیلم\n0042680\nSynthetic_03\nWmmarkets\nDemo\nMT5\nخدمت شما 🌹🙏🏻';
const inline='synthetic kiani kori\n0042681 شماره حساب Real\n@Synthetic77\nWm markets\nReal-6 wmmarkets\nMT4';
const short='Synthetic Tester\nAccount Number: 0042682\npass: Synthetic77<&!\nBroker Name: motamed\nServer: WMMarkets-Demo\nPlatform: MT5';
const parts='Name: Synthetic\nLast name : Tester\nlog: 0042683\ninvestor pass: Synthetic77##\nMT5: FundedNext-Server';
const control='سارا(نگار) نوری\nAccount Number: 0042684\nInvestor Password: SyntheticKnown9!\nBroker Name: WMMarkets\nServer (Real / Demo): Demo\nPlatform (MT4 / MT5): MT4';
const parse=text=>reviewRecords(investorArchiveRows(text,5));
test('all reported shapes parse independently with original names, exact passwords and servers',()=>{
 const samples=[bare,inline,short,parts,control];
 const expected=[['0042680','MT5','WMMarkets-Demo','Synthetic_03'],['0042681','MT4','WMMarkets-REAL6','@Synthetic77'],['0042682','MT5','WMMarkets-Demo','Synthetic77<&!'],['0042683','MT5','FundedNext-Server','Synthetic77##'],['0042684','MT4','WMMarkets-DEMO','SyntheticKnown9!']];
 for(const [i,text] of samples.entries()){const result=parse(text);assert.equal(result.rows.length,1);assert.equal(result.ready.length,1,JSON.stringify(result.issues));assert.deepEqual([result.ready[0].login,result.ready[0].platform,result.ready[0].server,result.ready[0].investorPassword],expected[i]);}
 assert.equal(parse(parts).ready[0].latinName,'Synthetic Tester');assert.ok(!parse(bare).ready[0].originalName.includes('آكادمى'));assert.ok(!parse(bare).ready[0].latinName.includes('alias'));
});
test('one combined forward preserves six rows and emits five distinct accounts into Students workbook',()=>{
 const text=[control,bare,inline,short,parts,bare].join('\n\n'),parsed=investorArchiveRows(text,5);
 const source=parsed.map((row,i)=>({...row,id:`5.${i}`,sourceMessageId:'5',mentor:{id:'42',name:'Synthetic Mentor',username:'synthetic_mentor'}}));
 const view=buildArchiveView({rows:source,related:source,totalRows:source.length,totalMessages:1});
 assert.equal(view.rows.length,6);assert.equal(view.ready.length,5);assert.equal(view.errors.length,0);
 const workbook=new TextDecoder().decode(buildArchiveWorkbook(view));assert.match(workbook,/Synthetic77&lt;&amp;!/);assert.match(workbook,/FundedNext-Server/);assert.match(workbook,/Synthetic Tester/);
 assert.deepEqual(view.ready.map(r=>r.login),['0042684','0042680','0042681','0042682','0042683']);
});
test('name parts join in either order; full existing name is not duplicated and contradictions stay in review',()=>{
 for(const text of [parts.replace('Name: Synthetic\nLast name : Tester','Last name: Tester\nFirst Name: Synthetic'),parts.replace('Name: Synthetic','Name: Synthetic Tester')])assert.equal(parse(text).ready[0].latinName,'Synthetic Tester');
 for(const text of [parts.replace('Name: Synthetic','Name: Synthetic Other'),parts.replace('Last name : Tester','Last name: Tester\nLast name: Other'),parts.replace('Name: Synthetic','First Name: Synthetic\nName: Someone Else')]){const result=parse(text);assert.ok(result.rows.length);assert.equal(result.ready.length,0);}
});
test('short password labels preserve credentials and still require consent for generic pass',()=>{
 assert.equal(reviewRecords(parseFlexibleStudentMessage(short,1,{})).ready.length,0);
 for(const label of ['investor pass','Investor Password','Read-only pass'])assert.equal(parse(parts.replace('investor pass',label)).ready[0].investorPassword,'Synthetic77##');
 const contradictory=parse(parts.replace('MT5: FundedNext-Server','Platform: MT4\nMT5: FundedNext-Server'));assert.equal(contradictory.ready.length,0);
});
test('Master and two inline short credentials cannot leak through the newly supported aliases',()=>{
 for(const text of [parts+'\nMaster pass: ForbiddenSynthetic9!',parts+'\nTrading pass: ForbiddenSynthetic9!',parts.replace('investor pass: Synthetic77##','investor pass: Synthetic77## pass: OtherSynthetic8!')]){const result=parse(text);assert.ok(result.rows.length);assert.equal(result.ready.length,0);assert.ok(result.rows.every(row=>!row.investorPassword));assert.ok(!JSON.stringify(result).includes('ForbiddenSynthetic9!'));}
});
test('reforward after an older incomplete parse exports the corrected account without inventing a password conflict',()=>{
 const full=investorArchiveRows(short,1)[0],old={...full,investorPassword:'',issues:['نوع رمز مشخص نیست؛ Investor Password را مشخص کنید.']};
 const result=reviewRecords([old,full]);assert.equal(result.ready.length,1);assert.equal(result.ready[0].investorPassword,'Synthetic77<&!');assert.equal(result.issues.length,1);
 assert.equal(reviewRecords([{...full,investorPassword:'DifferentSynthetic9!'},full]).ready.length,0);
 assert.equal(reviewRecords([{...full,latinName:'Someone Else',originalName:'Someone Else'},full]).ready.length,0);
});
