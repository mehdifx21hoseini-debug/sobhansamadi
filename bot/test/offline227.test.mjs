import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {offlineReply} from '../src/support/offline.js';
import {userInputs} from '../src/ai/userInputs.js';
import {appendTurn,buildTurnContext} from '../src/ai/context.js';
import {ensureLogSchema,recordVote} from '../src/ai/log.js';
import {buildSystemPrompt,splitFaqPrompt} from '../src/ai/prompt.js';

test('model outage only short-circuits reviewed self-service intents',()=>{
  for (const q of ['دوره‌های رایگان','آموزش SSProX','قیمت دوره؟','ممنون','سیگنال دارید؟'])
    assert.equal(offlineReply(q)?.needsHuman,false,q);
  for (const q of ['پولم نرسید','جوابمو ندادن','ممنون، ولی هنوز حل نشده','مدارک دوره','مستقیم صحبت کنم',
    'شکایت از منتور','اکسپرت خطا میده','بروکر معتمد پولم را نمی‌دهد','دوره رایگان، پیگیری کنید','مورد نامشخص'])
    assert.equal(offlineReply(q),null,q);
  assert.match(offlineReply('📘 هر دو دوره').answer,/پیشرفته.*روان‌شناسی/);
  assert.match(offlineReply('فیلم آموزشی شو میخام',[{q:'آموزش کار کردن با متاتریدر 4'}]).answer,/متاتریدر ۴/);
  assert.equal(offlineReply('قیمت دوره',[{q:'قیمت دوره'}]),null);
});

test('ten private inputs survive repeated questions, topic switch and menu reset without assistant text',async t=>{
  const raw=new DatabaseSync(':memory:');
  t.after(()=>raw.close());
  const env={DB:{prepare(sql){
    let args=[];
    return {bind(...values){args=values;return this;},
      async run(){return {meta:raw.prepare(sql).run(...args)};},
      async all(){return {results:raw.prepare(sql).all(...args)};}};
  },batch:stmts=>Promise.all(stmts.map(s=>s.run()))}};
  await ensureLogSchema(env);
  const ctx={env,chat:{type:'private',id:10},from:{id:10}};
  const now=Date.now(), q='برگردیم به همون اکسپرت MT5';
  const insert=raw.prepare('INSERT INTO ai_log(telegram_user_id,question,answer,created_at) VALUES(?,?,?,?)');
  let turns=[];
  for(const [i,text] of ['شماره قبل','خطای ۱۰۰۲۶ روی اکسپرت MT5',...Array(9).fill('تقویم اقتصادی')].entries()){
    const at=now-20+i;
    turns=appendTurn(turns,{q:text,a:'private bot answer',at});
    insert.run('10',text,'private bot answer',new Date(at).toISOString());
  }
  insert.run('20','اکسپرت MT5 حساب شخص دیگر','x',new Date(now).toISOString());
  for(const state of [turns,[]]){
    const inputs=await userInputs(ctx,state,q,now);
    assert.equal(inputs.length,10);
    assert.doesNotMatch(JSON.stringify(inputs),/private bot|دیگر|شماره قبل/);
    const turn=buildTurnContext(q,inputs,now);
    assert.match(turn.retrievalQuery,/10026/);
    const {systemPrompt}=buildSystemPrompt({upd:{question:q,history:turn.history},rows:[]});
    const {history}=splitFaqPrompt(systemPrompt);
    assert.match(history,/اکسپرت/);
    assert.doesNotMatch(history,/تقویم|private bot|"a":/);
  }
  const later=now+3600000;
  assert.equal(buildTurnContext(q,await userInputs(ctx,[],q,later),later).followUp,true);
  assert.deepEqual(await userInputs(ctx,[],'کدوم قسمت؟',later),[]);
  assert.equal(await recordVote(env,1,20,true),false);
  assert.equal(await recordVote(env,1,10,false),true);
  assert.equal(await recordVote(env,1,10,true),false);
  assert.equal(raw.prepare('SELECT vote FROM ai_log WHERE id=1').get().vote,-1);
});
