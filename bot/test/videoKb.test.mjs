import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { importVideoRows, videoImport } from '../src/admin/videoKb.js';
import { syncAndRebuild } from '../src/ai/source.js';
import { loadKb } from '../src/ai/kb.js';
import { rank } from '../src/ai/retrieval.js';
import { buildSystemPrompt } from '../src/ai/prompt.js';
function d1() {
  const db = new DatabaseSync(":memory:");
  return {
    raw: db,
    prepare(sql) {
      const st = { _a: [] };
      st.bind = (...a) => { st._a = a; return st; };
      st.run = async () => { const r = db.prepare(sql).run(...st._a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; };
      st.first = async () => db.prepare(sql).get(...st._a) || null;
      st.all = async () => ({ results: db.prepare(sql).all(...st._a) });
      return st;
    },
    async batch(stmts) {
      db.exec("BEGIN");
      try { for (const s of stmts) await s.run(); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
const rows=[
  ['SS-K001','01:02–01:16','ژورنال','Journal Files','گزارش نمونهٔ اکسپرت'],
  ['PAY-K001','23:54–24:10','انتقال','کارمزد TRX','نمونهٔ آموزش']
];

test('video import survives sync and preserves official, pinned and unrelated knowledge',async()=>{
  const env = {DB:d1()};
  await syncAndRebuild(env);
  const old = (await loadKb(env)).rows.length;
  await importVideoRows(env,rows);
  await importVideoRows(env,rows);
  await syncAndRebuild(env);
  const kb = await loadKb(env);
  assert.equal(kb.rows.length,old+2);
  assert.ok(kb.rows.some(r=>r.category==='SSProX'));
  for(const [id,range,,q] of rows){
    const hits=rank(kb,null,q);
    assert.ok(hits.some(r=>r.answer.includes(id+' | '+range)));
    assert.match(buildSystemPrompt({upd:{},rows:hits,labels:{}}).systemPrompt,/زمان ضبط/);
  }
  env.DB.raw.exec("UPDATE kb_source SET pinned=1,answer='ویرایش' WHERE origin='video:SS-K001'");
  await importVideoRows(env,rows);
  assert.equal(env.DB.raw.prepare("SELECT answer FROM kb_source WHERE origin='video:SS-K001'").get().answer,'ویرایش');
  await assert.rejects(importVideoRows(env,[...rows,rows[0]]));
  await assert.rejects(importVideoRows(env,[['bad',...rows[0].slice(1)]]));
});

test('encrypted transfer rejects tampered, closed and expired batches and does not echo content',async()=>{
  const env={DB:d1()};
  const call = args=>videoImport(env,new URLSearchParams(args));
  const alg={name:'RSA-OAEP',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])};
  const pair=await crypto.subtle.generateKey(alg,true,['encrypt','decrypt']);
  const public_key=Buffer.from(await crypto.subtle.exportKey('spki',pair.publicKey)).toString('base64url');
  const {id,wrapped}=await call({op:'start',public_key});
  const secret=await crypto.subtle.decrypt({name:'RSA-OAEP'},pair.privateKey,Buffer.from(wrapped,'base64'));
  const aes=await crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const enc=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(id)},aes,gzipSync(JSON.stringify(rows)));
  const chunk=Buffer.concat([iv,Buffer.from(enc)]).toString('base64url');
  await assert.rejects(call({op:'write',id,chunk:chunk.slice(0,-5)}));
  assert.deepEqual(await call({op:'write',id,chunk}),{ok:true,processed:2});
  await syncAndRebuild(env);
  const status=await call({op:'status'});
  assert.equal(status.counts.length,2);
  assert.ok(status.hits[0].includes('SS-K001'));
  env.DB.raw.exec('UPDATE kb_transfer SET expires=0');
  await assert.rejects(call({op:'write',id,chunk}));
  await call({op:'finish',id});
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM kb_transfer').get().n,0);
  await assert.rejects(call({op:'write',id,chunk}));
});

import { videoSources } from "../src/ai/faq.js";
test("video timestamps only come from matched, retrieved rows and skip escalations",()=>{
  const selected=[
    {id:5,category:"ویدیو · SSProX V3",answer:"مثال [SS-K005 | 21:54–22:01]"},
    {id:8,category:"ویدیو · واریز و برداشت",answer:"مثال [PAY-K003 | 47:04–47:05]"},
    {id:9,category:"متفرقه",answer:"[SS-K007 | 08:02–08:04]"},
    {id:12,category:"ویدیو · SSProX V3",answer:"مثال [SS-K008 | 21:54–21:55]"}
  ];
  const result={matchedKbIds:[5,9,12,9000]};
  assert.equal(videoSources(result,selected),"🎬 آموزش SSProX V3 · 21:54");
  assert.equal(videoSources({...result,needsHuman:true},selected),"");
  assert.equal(videoSources({...result,isOffTopic:true},selected),"");
  assert.equal(videoSources({matchedKbIds:[8]},selected),"🎬 آموزش واریز و برداشت · 47:04");
});

import { importTechnical, technicalStatus } from '../src/admin/ssproxImport.js';
test('technical references survive sync, keep private metadata out of prompts and respect platform-specific codes',async()=>{
  const env={DB:d1()};
  const sample=platform=>({
    id:'SX3-TEST-00'+platform.at(-1),category:'تشخیص خطا',question:'نمونه '+platform,
    answer:'راهنما',version:'SSProX v3.00',platforms:[platform],retrieval_enabled:true,
    technical_reason:'علت',diagnosis:'بررسی',steps:['گام اول'],keywords:['alias-only'],
    alternative_phrases:['مثال'],source_refs:[{file:'internal.mq4'}],
    codes:[{platform,code:'10010',origin:'sample',constant:'CODE',meaning_fa:'معنی'}],
    message_patterns:[{platform,en:'Sample warning',fa:'اخطار'}]
  });
  const a=sample("MT4"), b=sample("MT5");
  await assert.rejects(importTechnical(env,[a,a]));
  await assert.rejects(importTechnical(env,[a,{...b,retrieval_enabled:false}]));
  await assert.rejects(importTechnical(env,[{...a,codes:b.codes}]));
  await importTechnical(env,[a,b]);
  await importTechnical(env,[a,b]);
  await syncAndRebuild(env);
  const stats=await technicalStatus(env);
  assert.equal(stats.active,2);
  assert.equal(stats.mirrored,2);
  assert.deepEqual(stats.checks,[true,true]);
  const kb=await loadKb(env);
  for (const [q,p] of [['خطای ۱۰۰۱۰ متاتریدر چهار','MT4'],['MT 5 code 10010','MT5']]) {
    const hits=rank(kb,null,q);
    assert.ok(hits[0].answer.includes('['+p+' #10010]'));
    assert.equal(hits.filter(h=>h.category.startsWith('SSProX V3 · ')).length,1);
    const {systemPrompt}=buildSystemPrompt({upd:{},rows:hits,labels:{}});
    assert.match(systemPrompt,/Sample warning/);
    assert.doesNotMatch(systemPrompt,/alias-only|internal\.mq4/);
  }
  assert.equal(rank(kb,null,"10010").filter(h=>h.answer.includes('#10010]')).length,2);
  env.DB.raw.exec("UPDATE kb_source SET pinned=1,answer='custom' WHERE origin='ssprox-v3:SX3-TEST-004'");
  await importTechnical(env,[a]);
  assert.equal(env.DB.raw.prepare("SELECT answer FROM kb_source WHERE origin='ssprox-v3:SX3-TEST-004'").get().answer,'custom');
});

test('pasted pending alert with point values takes priority over a generic market warning',async()=>{
  const { buildIndex }=await import('../src/ai/retrieval.js');
  const rows=["Stop too close: distance=… points.","Pending: stop too close: distance=… points."].map((m,id)=>({
    id,category:"SSProX V3 · MT5 · تست",question:"test",answer:"[MT5] "+m+" — مثال"
  }));
  const kb={rows,vectors:new Map([[0,[1,0]]]),index:buildIndex(rows)};
  assert.equal(rank(kb,[1,0],"MT5 Pending: stop too close: distance=۲.۵ points.")[0].id,1);
});
