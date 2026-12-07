import test from 'node:test';
import assert from 'node:assert/strict';
import {investorArchiveRows} from '../src/studentImport/archiveFilter.js';
import {parseNameNote,resolveAccountNames} from '../src/studentImport/archiveNames.js';
import {buildArchiveView,buildArchiveWorkbook} from '../src/studentImport/archiveView.js';
import fs from 'node:fs';
const text='Account Number: 00123456\nInvestor Password: SyntheticOne<&9!\nInvestor Password: SyntheticTwo#8!\nServer: Synthetic-Demo\nPlatform: MT5';
const record=(id,extra={})=>({...investorArchiveRows(text)[0],id:id+'.0',sourceMessageId:String(id),threadId:'77',receivedAt:1000+id,mentor:{id:'42',name:'Synthetic Mentor'},...extra});
const note=(id,extra={})=>({...parseNameNote('سارا نوری'),id:id+'.0',sourceMessageId:String(id),threadId:'77',receivedAt:1000+id,mentor:{id:'42',name:'Synthetic Mentor'},...extra});
const view=rows=>buildArchiveView({rows,related:rows,totalRows:rows.length,totalMessages:rows.length,nextCursor:''});
test('two explicit Investor alternatives retained exactly, linked name enables one MetaFactory row, never one arbitrarily ready account',()=>{
 const row=record(10),name=note(11,{replyToMessageId:'10'});assert.deepEqual(row.investorCandidates,['SyntheticOne<&9!','SyntheticTwo#8!']);
 const result=view([row,name]);assert.equal(result.ready.length,0);assert.equal(result.imports.length,1);assert.equal(result.accounts.length,1);assert.equal(result.summary.passwordTests,1);assert.deepEqual(result.imports[0].investorCandidates,row.investorCandidates);assert.equal(result.imports[0].latinName,'Sara Noori');assert.equal(result.errors.length,1);
 assert.ok(!JSON.stringify(result.errors).includes('SyntheticOne'));assert.ok(!JSON.stringify(result.errors).includes('SyntheticTwo'));
});
test('adjacent name linking is unique, same mentor/topic, bounded in time; ambiguous, unrelated and conflicting names stay out',()=>{
 const row=record(10);assert.equal(resolveAccountNames([row,note(11)]).accounts[0].latinName,'Sara Noori');
 for(const changed of [{threadId:'88'},{mentor:{id:'43'}},{receivedAt:2000},{sourceMessageId:'30'},{origin:{id:'999'}}]){const source={...row,origin:{id:'123'}};assert.equal(resolveAccountNames([source,note(11,changed)]).accounts[0].latinName,'');}
 assert.equal(resolveAccountNames([row,record(9,{login:'00888888'}),note(11)]).accounts[0].latinName,'');
 const second={...note(12,{replyToMessageId:'10'}),originalName:'Synthetic Other',latinName:'Synthetic Other'};const r=resolveAccountNames([row,note(11,{replyToMessageId:'10'}),second]);assert.equal(r.accounts[0].latinName,'');assert.equal(r.unlinked.length,2);
 assert.equal(parseNameNote('جلسه فردا برگزار می‌شود'),null);assert.equal(parseNameNote('Password: SensitiveSynthetic'),null);
});
test('duplicate known account appears once in summary, Sources, Accounts and native import; master candidates never export',()=>{
 const row=record(10,{originalName:'Synthetic Student',latinName:'Synthetic Student',issues:[]});const v=view([row,{...row,id:'20.0',sourceMessageId:'20'}]);assert.equal(v.accounts.length,1);assert.equal(v.imports.length,1);
 const master=investorArchiveRows(text+'\nMaster Password: ForbiddenSynthetic9!')[0];assert.ok(!master.investorCandidates);const m=view([{...master,id:'30.0'}]);assert.equal(m.imports.length,0);assert.ok(!new TextDecoder().decode(buildArchiveWorkbook(m)).includes('ForbiddenSynthetic9!'));
});
test('one thousand unique accounts plus duplicates and later names remain complete in the real Excel file',()=>{
 const rows=[];for(let i=0;i<1000;i++){
  const id=10+i*3;const row=record(id,{login:String(10000000+i),receivedAt:1000+id});rows.push(row,{...note(id+1),replyToMessageId:String(id)},{...row,id:(id+2)+'.0',sourceMessageId:String(id+2)});
 }
 const v=view(rows);assert.equal(v.accounts.length,1000);assert.equal(v.imports.length,1000);assert.equal(v.candidateAccounts.length,1000);assert.equal(v.summary.passwordTests,1000);
 const bytes=buildArchiveWorkbook(v);assert.ok(bytes.length<20*1024*1024);fs.mkdirSync('/workspace/reports/investor-linked-2026-12-07',{recursive:true});fs.writeFileSync('/workspace/reports/investor-linked-2026-12-07/synthetic-1000.xlsx',bytes);
});
test('unlabelled unfamiliar broker with explicitly matching server preserves the real server and password',()=>{
 const raw='Synthetic Student\n00801963\nSyntheticPlanet75@@\nSyntheticPlanet\nSyntheticPlanet-mt5\nMT5';
 const row=investorArchiveRows(raw)[0],r=view([{...row,id:'1.0'}]);assert.equal(r.ready.length,1);assert.equal(r.ready[0].investorPassword,'SyntheticPlanet75@@');assert.equal(r.ready[0].server,'SyntheticPlanet-mt5');
 const unknown=investorArchiveRows(raw.replace('SyntheticPlanet-mt5','Demo'))[0];assert.equal(view([{...unknown,id:'2.0'}]).ready.length,0);
});
