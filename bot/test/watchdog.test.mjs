import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { morningWatchdog, readMorningStatus } from '../src/econ/watchdog.js';
import { writeConfig } from '../src/content/channel.js';

const date = '2026-12-02';
const at = time => new Date(`${date}T${time}:00+03:30`);
async function setup() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE bot_config(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)');
  let queries = 0;
  const env = { DB: { prepare(sql) { let args=[]; return {
    bind(...a) { args=a; return this; },
    async first() { queries++; return raw.prepare(sql).get(...args) || null; },
    async run() { queries++; return {meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}; },
  }; } } };
  await writeConfig(env, 'econ_worker_sender', 'on');
  const calls = {prepare:0, progress:0, dispatch:[], notify:[]};
  const hooks = {
    async prepare() { calls.prepare++; return {text:'PRIVATE DIGEST',token:'SECRET'}; },
    async progress() { calls.progress++; return {remaining:null}; },
    async dispatch(...args) { calls.dispatch.push(args.slice(1)); return {ok:true}; },
    async notify(_env,text) { calls.notify.push(text); return true; },
  };
  return {env,raw,hooks,calls,queries:()=>queries};
}

test('disabled sender is inert even during delivery window', async()=>{
  const {env,hooks,calls}=await setup();
  await writeConfig(env,'econ_worker_sender','off');
  assert.equal((await morningWatchdog(env,at('08:00'),hooks)).disabled,true);
  assert.deepEqual(calls,{prepare:0,progress:0,dispatch:[],notify:[]});
});
test('prepare once including 07:25, optional calendar gets no date inputs, safe journal',async()=>{
  const {env,hooks,calls,raw}=await setup(); hooks.dispatchCalendar=true;
  assert.equal((await morningWatchdog(env,at('07:15'),hooks)).stopped,true);
  assert.equal(calls.prepare,0);
  await morningWatchdog(env,at('07:20'),hooks);
  assert.equal(calls.prepare,0);
  await morningWatchdog(env,at('07:25'),hooks);
  await morningWatchdog(env,at('07:25'),hooks);
  assert.equal(calls.prepare,1); assert.deepEqual(calls.dispatch,[['ff-calendar.yml']]);
  const stored=raw.prepare('SELECT value FROM bot_config WHERE key=?').get('econ_morning_'+date).value;
  assert.ok(!stored.includes('PRIVATE')); assert.ok(!stored.includes('SECRET'));
  assert.equal((await readMorningStatus(env,date)).status,'prepared');
});
test('preparation failure retries without storing exception',async()=>{
  const {env,hooks}=await setup(); hooks.prepare=async()=>{throw Error('SECRET');};
  await morningWatchdog(env,at('07:25'),hooks);
  assert.equal((await readMorningStatus(env,date)).prepared_at,null);
  hooks.prepare=async()=>({});
  await morningWatchdog(env,at('07:27'),hooks);
  assert.ok((await readMorningStatus(env,date)).prepared_at);
});
test('outside preparation/delivery windows does nothing',async()=>{
  const {env,hooks,calls}=await setup();
  for(const time of ['07:14']) assert.equal((await morningWatchdog(env,at(time),hooks)).handled,false);
  assert.equal(calls.progress,0); assert.equal(calls.prepare,0);
});
test('null is not completion; dispatch attempts limited to once each ten minutes',async()=>{
  const {env,hooks,calls}=await setup();
  hooks.dispatch=async(...args)=>{calls.dispatch.push(args.slice(1));throw Error('private');};
  for(const time of ['07:30','07:35','07:39','07:40']) await morningWatchdog(env,at(time),hooks);
  assert.deepEqual(calls.dispatch,[['econ-digest.yml',{date}],['econ-digest.yml',{date}]]);
  const state=await readMorningStatus(env,date);
  assert.equal(state.completed_at,null); assert.equal(state.last_pending,null);
  assert.equal(calls.notify.length,1);
});
test('numeric zero completes; strings, null and unknown cannot complete',async()=>{
  for(const pending of [null,'0',NaN,undefined,-1,0]) {
    const {env,hooks}=await setup(); hooks.progress=async()=>({remaining:pending});
    await morningWatchdog(env,at('07:30'),hooks);
    assert.equal((await readMorningStatus(env,date)).status,pending===0?'complete':'running');
  }
});
test('observed delivery records first progress and avoids redispatch while advancing',async()=>{
  const {env,hooks,calls}=await setup(); let remaining=100;
  hooks.progress=async()=>({remaining,first_snapshot:100,sent:100-remaining});
  await morningWatchdog(env,at('07:30'),hooks);
  remaining=80; await morningWatchdog(env,at('07:40'),hooks);
  assert.equal(calls.dispatch.length,1);
  assert.equal((await readMorningStatus(env,date)).first_progress_at,at('07:40').toISOString());
  await morningWatchdog(env,at('07:45'),hooks);
  assert.equal(calls.dispatch.length,2);
});
test('notify rejection or exception stays retryable; accepted warning only once',async()=>{
  const {env,hooks,calls}=await setup();
  hooks.notify=async()=>{throw Error('SECRET');};
  await morningWatchdog(env,at('07:35'),hooks);
  assert.equal((await readMorningStatus(env,date)).notified_late_start,false);
  hooks.notify=async()=>false;
  await morningWatchdog(env,at('07:40'),hooks);
  assert.equal((await readMorningStatus(env,date)).notified_late_start,false);
  hooks.notify=async(_env,text)=>{calls.notify.push(text);return true;};
  await morningWatchdog(env,at('07:45'),hooks);
  await morningWatchdog(env,at('07:50'),hooks);
  assert.equal(calls.notify.length,1);
});
test('08:00 pending warning once; expiry never prepares or dispatches',async()=>{
  const {env,hooks,calls}=await setup(); hooks.progress=async()=>({remaining:5,sent:2});
  await morningWatchdog(env,at('08:00'),hooks);
  await morningWatchdog(env,at('08:05'),hooks);
  assert.equal(calls.notify.length,1);
  const dispatches=calls.dispatch.length;
  await morningWatchdog(env,at('10:00'),hooks);
  assert.equal((await readMorningStatus(env,date)).status,'expired');
  assert.equal(calls.dispatch.length,dispatches); assert.equal(calls.prepare,0);
  assert.equal(calls.notify.length,1);
});
test('first check after expiry warns once, retries failed notification, never dispatches',async()=>{
  const {env,hooks,calls}=await setup(); hooks.notify=async()=>false;
  await morningWatchdog(env,at('10:00'),hooks);
  assert.equal((await readMorningStatus(env,date)).notified_late_finish,false);
  hooks.notify=async(_env,text)=>{calls.notify.push(text);return true;};
  await morningWatchdog(env,at('10:05'),hooks);
  await morningWatchdog(env,at('10:10'),hooks);
  assert.equal(calls.notify.length,1); assert.equal(calls.dispatch.length,0);
});
test('concurrent checks claim atomically; bounded queries with one progress read',async()=>{
  const {env,hooks,calls,queries}=await setup();
  const before=queries();
  await Promise.all([morningWatchdog(env,at('07:30'),hooks),morningWatchdog(env,at('07:30'),hooks)]);
  assert.equal(calls.dispatch.length,1); assert.equal(calls.progress,1);
  assert.ok(queries()-before<20);
});
test('Tehran day is used at UTC date boundary and safe reader strips foreign fields',async()=>{
  const {env,hooks,raw}=await setup();
  await morningWatchdog(env,new Date('2026-12-01T22:00:00Z'),hooks);
  assert.equal(raw.prepare("SELECT count(*) n FROM bot_config WHERE key LIKE 'econ_morning_%'").get().n,0);
  await writeConfig(env,'econ_morning_'+date,JSON.stringify({date,status:'running',text:'SECRET',last_pending:3}));
  const state=await readMorningStatus(env,date);
  assert.equal(state.last_pending,3); assert.ok(!('text' in state));
  await assert.rejects(readMorningStatus(env,'invalid'));
});
test('progress failure remains unknown and expired journal contains no hook errors',async()=>{
  const {env,hooks,raw,calls}=await setup();
  hooks.progress=async()=>{throw Error('SECRET private content');};
  await morningWatchdog(env,at('10:00'),hooks);
  const state=await readMorningStatus(env,date);
  assert.equal(state.status,'expired'); assert.equal(state.last_pending,null);
  assert.equal(calls.dispatch.length,0);
  assert.ok(!raw.prepare('SELECT value FROM bot_config WHERE key=?').get('econ_morning_'+date).value.includes('SECRET'));
});
test('one progress hook consuming eight D1 reads stays under budget; complete is terminal',async()=>{
  const {env,hooks,calls,queries}=await setup();
  hooks.progress=async()=>{
    calls.progress++;
    for(let i=0;i<8;i++) await env.DB.prepare('SELECT value FROM bot_config WHERE key=?').bind('ledger_'+i).first();
    return {remaining:0};
  };
  const before=queries();
  const result=await morningWatchdog(env,at('07:30'),hooks);
  assert.deepEqual([result.handled,result.stopped,result.status],[true,true,'complete']);
  assert.ok(queries()-before<25);
  await morningWatchdog(env,at('08:00'),hooks);
  assert.equal(calls.progress,1); assert.equal(calls.dispatch.length,0); assert.equal(calls.notify.length,0);
});
test('false dispatch is never accepted; retry and late-start warning remain active',async()=>{
  const {env,hooks,calls}=await setup();
  hooks.dispatch=async(...args)=>{calls.dispatch.push(args.slice(1));return {ok:false};};
  const first=await morningWatchdog(env,at('07:30'),hooks);
  assert.equal(first.dispatch_ok,false); assert.equal(first.status,'pending');
  assert.equal((await readMorningStatus(env,date)).last_dispatch_ok,false);
  await morningWatchdog(env,at('07:35'),hooks);
  assert.equal(calls.notify.length,1); assert.equal(calls.dispatch.length,1);
  hooks.dispatch=async(...args)=>{calls.dispatch.push(args.slice(1));return {ok:true};};
  const retry=await morningWatchdog(env,at('07:40'),hooks);
  assert.equal(retry.dispatch_ok,true); assert.equal(calls.dispatch.length,2);
});
test('calendar rejection is retryable; never prepare in the same call as refresh',async()=>{
  const {env,hooks,calls}=await setup(); hooks.dispatchCalendar=true;
  hooks.dispatch=async(...args)=>{calls.dispatch.push(args.slice(1));return false;};
  await morningWatchdog(env,at('07:15'),hooks);
  assert.equal((await readMorningStatus(env,date)).calendar_requested_at,null);
  hooks.dispatch=async(...args)=>{calls.dispatch.push(args.slice(1));return true;};
  await morningWatchdog(env,at('07:20'),hooks);
  assert.equal(calls.prepare,0);
  await morningWatchdog(env,at('07:25'),hooks);
  assert.equal(calls.prepare,1); assert.equal(calls.dispatch.length,2);
});
test('late calendar refresh at 07:25 cannot freeze its previous feed',async()=>{
  const {env,hooks,calls}=await setup(); hooks.dispatchCalendar=true;
  await morningWatchdog(env,at('07:25'),hooks);
  await morningWatchdog(env,at('07:27'),hooks);
  assert.equal(calls.prepare,0);
  assert.equal((await readMorningStatus(env,date)).prepared_at,null);
});
test('cold watchdog bookkeeping leaves room for prepare and progress under fifty queries',async()=>{
  for(const time of ['07:25','07:35']) {
    const {env,hooks,queries}=await setup();
    env.DB={...env.DB}; // Fresh D1 identity: cold schema/flag memoization.
    const consume=async n=>{for(let i=0;i<n;i++) await env.DB.prepare('SELECT value FROM bot_config WHERE key=?').bind('budget_'+i).first();};
    hooks.prepare=async()=>consume(35);
    hooks.progress=async()=>{await consume(8);return {remaining:10};};
    hooks.notify=async()=>{await consume(4);return true;};
    const before=queries();
    const result=await morningWatchdog(env,at(time),hooks);
    assert.equal(result.stopped,true);
    assert.ok(queries()-before<=50,`${time}: ${queries()-before} queries`);
  }
});

test('late warning is followed by one verified completion report with aggregate counts',async()=>{
  const {env,hooks,calls}=await setup();let remaining=247;
  hooks.progress=async()=>({remaining,sent:19000,blocked:18,membership_skipped:1204,failed:0});
  await morningWatchdog(env,at('08:00'),hooks);assert.equal(calls.notify.length,1); // pending warning
  remaining=0;await morningWatchdog(env,at('08:10'),hooks);
  assert.equal(calls.notify.length,2);assert.ok(calls.notify[1].includes('باقی‌مانده: 0'));assert.ok(calls.notify[1].includes('19000'));assert.ok(calls.notify[1].includes('08:10'));
  await morningWatchdog(env,at('08:15'),hooks);assert.equal(calls.notify.length,2);
  const state=await readMorningStatus(env,date);assert.equal(state.notified_complete,true);assert.equal(state.completion_counts.membership_skipped,1204);
});
test('old complete journal closes its earlier warning; failed notice remains retryable without sends',async()=>{
  const {env,hooks,calls}=await setup();
  await writeConfig(env,'econ_morning_'+date,JSON.stringify({date,status:'complete',completed_at:at('08:10').toISOString(),notified_late_finish:true,last_pending:0}));
  hooks.notify=async()=>false;hooks.progress=async()=>({remaining:0,sent:19520,failed:0});
  await morningWatchdog(env,at('08:30'),hooks);assert.equal((await readMorningStatus(env,date)).notified_complete,false);
  hooks.notify=async(_env,text)=>{calls.notify.push(text);return true;};await morningWatchdog(env,at('08:35'),hooks);
  assert.equal(calls.notify.length,1);assert.equal(calls.dispatch.length,0);assert.equal((await readMorningStatus(env,date)).notified_complete,true);
});
test('a closed queue with delivery failures is reported as needing review, never all delivered',async()=>{
  const {env,hooks,calls}=await setup();hooks.progress=async()=>({remaining:0,sent:4,failed:1});
  await morningWatchdog(env,at('07:40'),hooks);assert.equal(calls.notify.length,1);assert.ok(calls.notify[0].includes('ارسال ناموفق دارد'));assert.ok(calls.notify[0].includes('ناموفق نیازمند بررسی: 1'));
});
