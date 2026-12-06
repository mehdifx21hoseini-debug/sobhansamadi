import test from 'node:test';
import assert from 'node:assert/strict';
import {investorArchiveRows as parse} from '../src/studentImport/archiveFilter.js';
import {reviewRecords} from '../src/studentImport/parser.js';
const review=text=>reviewRecords(parse(text,3));
const base='Name: Synthetic Student\nAccount Number: ۰۰۱۲۳۴۵۶\nPassword: SyntheticOnly<& 9!\nServer: Synthetic-Demo\nPlatform: MT5';
test('original generic labels are accepted under group Investor consent without editing',()=>{
 for(const label of ['Password','رمز','پسورد','Investor Password','Investot Password']){const result=review(base.replace('Password:',label+':'));assert.equal(result.ready.length,1);assert.equal(result.ready[0].login,'00123456');assert.equal(result.ready[0].investorPassword,'SyntheticOnly<& 9!');}
});
test('nine historical synthetic shapes are captured without rewriting and unnamed one goes to review',()=>{
 const samples=[
 'Sender:\nSynthetic Tester\n✅ Account Number: 0042680\n✅ Investor Password: Fake7!\nBroker Name: WM Markets\nServer: WMMarkets-REAL8\nPlatform: MT4',
 'نام خانوادگی: سارا نوری Sara Noori\nAccount number: 0042681\nInvestor Password: Fake7!\nBroker Name: WM Markets\nServer: Demo\nPlatform: MT4',
 'سارا نوری\n0042682\nFake7!\nWmmarkets\nDemo\nMT4',
 'Account Number: 0042683\nInvestor Password: Fake7!\nBroker Name: WM market\nServer: Real\nPlatform: MT5',
 'Name: Synthetic Tester\nAccount Number: 0042684\nInvestot Password: Fake7!\nBroker Name: WM markets\nServer: Demo\nPlatform: MT4',
 'نام و نام خانوادگی:\nسارا نوری\nاکانت:\n0042685\nرمز:\nFake7!\nبروکر:\nدبلیو ام مارکت mt5\nحساب:\nدمو',
 'به نام خدا 🤍\nسارا نوری هستم\nاسم حسابم fictional alias میاره اسم ایمیلم\n0042686\nFake7!\nWmmarkets\nDemo\nMT5\nخدمت شما 🌹',
 'سارا(نگار) نوری\nAccount Number: 0042687\nInvestor Password: Fake7!\nBroker Name: WMMarkets\nServer (Real / Demo): Demo\nPlatform (MT4 / MT5): MT4',
 'Synthetic Tester\n0042688 شماره حساب Real\nFake7!\nWm markets\nReal-6 wmmarkets\nMT4'];
 const all=samples.map(review);assert.ok(all.every(result=>result.rows.length===1));assert.equal(all.reduce((n,r)=>n+r.ready.length,0),8);assert.equal(all[3].issues.length,1);assert.equal(review(samples[2].replace('MT4','متاتریدر ۴')).ready.length,1);assert.equal(review(samples[2].replace('MT4','MT۴')).ready.length,1);
});
test('ambiguous and incomplete trading messages become review rows instead of being silently dropped',()=>{
 const inputs=[
 'Synthetic Student\n00123456\nFirstSynthetic9!\nOtherSynthetic8!\nWMMarkets\nDemo\nMT5',
 'Synthetic Student\n00123456\nSyntheticOnly9!\nWMMarkets\nDemo',
 base.replace('Platform: MT5','Platform: unclear'),
 base.replace('Server: Synthetic-Demo','Server: unclear'),
 base.replace('Account Number: ۰۰۱۲۳۴۵۶\n',''),
 base.replace('Account Number: ۰۰۱۲۳۴۵۶','Account Number: 1.234E+8'),
 'Synthetic Student\n00123456\nSyntheticOnly9!\nMT5',
 'Investor Password: SyntheticMissingLogin9!',
 ];
 for(const text of inputs){const result=review(text);assert.ok(result.rows.length>0,text);assert.equal(result.ready.length,0,text);assert.ok(result.issues.length>0);}
});
test('Master is always quarantined with every password removed, even in otherwise valid free format',()=>{
 for(const text of [base.replace('Password:','Master Password:'),base+'\nMaster: ForbiddenSynthetic9!','Synthetic Student\n00123456\nSyntheticOnly9!\nWMMarkets\nDemo\nMT5\nMaster:\nForbidden Synthetic Words']){
 const result=review(text);assert.ok(result.rows.length);assert.equal(result.ready.length,0);assert.ok(!JSON.stringify(result).includes('Forbidden Synthetic Words'));assert.ok(!JSON.stringify(result).includes('ForbiddenSynthetic9!'));assert.ok(result.rows.every(row=>!row.investorPassword));}
});
test('mixed-topic unrelated discussion, phone/email credentials and ordinary files are ignored',()=>{
 for(const text of ['درس امروز درباره بازار است','Email: synthetic@example.invalid\nPassword: SyntheticOnly9!','Phone: 09123456789\nPassword: SyntheticOnly9!','Account Number: 00123456\nموضوع: ثبت نام','file.pdf','MT5 بازار امروز تعطیل است'])assert.equal(parse(text).length,0,text);
});
