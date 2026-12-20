import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {OWNER_ID} from '../src/owner.js';
import {ensureLogSchema} from '../src/ai/log.js';
import {firstReport,qualitySlot,qualityCounts,sendQualityReport} from '../src/support/quality.js';
const day=86400000;
function fixture(t) {
  const raw=new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT); CREATE TABLE support_tickets(ticket_id TEXT PRIMARY KEY,message TEXT,created_at TEXT)');
  const DB={prepare(sql){
    let args=[];
    const st={bind(...a){args=a;return st},async run(){return raw.prepare(sql).run(...args)},
      async first(){return raw.prepare(sql).get(...args)||null}};
    return st;
  },async batch(st){return Promise.all(st.map(s=>s.run()))}};
  const env={DB,BOT_TOKEN:'synthetic',supportTiming:{intervalMs:0}};
  const sends=[],control={},original=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    if(url.endsWith('/getChatMember')) return Response.json({ok:true,result:{status:'member'}});
    assert.ok(url.endsWith('/sendMessage'));
    sends.push(JSON.parse(init.body));
    if(control.timeout)throw Error('uncertain');
    if(control.reject)return Response.json({ok:false,parameters:{retry_after:90}});
    return Response.json({ok:true,result:{message_id:sends.length}});
  };
  t.after(()=>{globalThis.fetch=original;raw.close()});
  return {env,raw,sends,control};
}
test('Tehran 15:00 half-open window, votes, unique tickets, clarification and confidence',async t=>{
  const {env,raw,sends}=fixture(t);
  await ensureLogSchema(env);
  const slot=qualitySlot(firstReport),iso=ms=>new Date(ms).toISOString();
  assert.equal(iso(slot.start),'2026-12-20T11:30:00.000Z');
  const log=(time,reason='',confidence=null,vote=null,human=0,q='private text')=>
    raw.prepare("INSERT INTO ai_log(telegram_user_id,question,answer,needs_human,reason,vote,confidence,created_at) VALUES('987654321',?,'secret',?,?,?,?,?)").run(q,human,reason,vote,confidence,iso(time));
  log(slot.start-1);log(slot.end);
  log(slot.start,'approved',null,1);log(slot.start,'',0.7,-1);log(slot.start,'spotplayer');
  log(slot.start,'clarify');log(slot.start,'reviewed_context');log(slot.start,'',0.69);
  log(slot.end-1,'off_topic');log(slot.start,'personal_case',0.2,null,1);
  log(slot.start,'',null,null,0,'/support');
  const ticket=raw.prepare("INSERT INTO support_tickets VALUES(?,'private',?)");
  ticket.run('TCK-SUP-11-1',iso(slot.start));ticket.run('TCK-SUP-11-2',iso(slot.end-1));
  ticket.run('TCK-SUP-11-3',iso(slot.end));ticket.run('TCK-preview',iso(slot.start));
  const stats=await qualityCounts(env,slot);
  assert.deepEqual({...stats},{total:8,users:1,human:1,direct:3,approved:1,uncertain:1,context:2,outside:1,up:1,down:1,tickets:2});
  await sendQualityReport(env,firstReport);
  assert.doesNotMatch(sends[0].text,/987654321|private|secret/);
});
test('exactly ten reports to primary owner only, no duplicate ticks or cold restarts',async t=>{
  const {env,sends}=fixture(t);
  await sendQualityReport(env,firstReport-1);
  assert.equal(sends.length,0);
  for(let i=0;i<11;i++){
    const now=firstReport+i*day;
    await Promise.all(Array.from({length:10},()=>sendQualityReport(env,now)));
    await sendQualityReport({...env,DB:{...env.DB}},now+120000);
  }
  assert.equal(sends.length,10);
  assert.ok(sends.every(s=>s.chat_id===OWNER_ID && s.protect_content));
  assert.match(sends[9].text,/2026-12-30/);
  assert.equal(qualitySlot(firstReport+2*3600000),null);
});
test('retry a rejected report, never resend an ambiguous Telegram response',async t=>{
  const {env,sends,control}=fixture(t);
  control.reject=true;
  assert.equal(await sendQualityReport(env,firstReport),'retry');
  control.reject=false;
  await sendQualityReport(env,firstReport+60000);
  assert.equal(sends.length,1);
  assert.equal(await sendQualityReport(env,firstReport+120000),'sent');
  control.timeout=true;
  assert.equal(await sendQualityReport(env,firstReport+day),'unknown');
  control.timeout=false;
  await sendQualityReport(env,firstReport+day+600000);
  assert.equal(sends.length,3);
});
