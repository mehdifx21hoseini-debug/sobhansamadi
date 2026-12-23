// Run only in a disposable local process. No Telegram API, model key, file DB or transcript output.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { memory, message } from './memory.mjs';

const [rootArg,input,output]=process.argv.slice(2);
if(!output) throw Error('Expected bot root, anonymised input JSON and a new private ledger path');
const root=resolve(rootArg);
const load=name=>import(pathToFileURL(root+'/src/'+name+'.js').href);
globalThis.fetch=async()=>{ throw Error('offline'); };
const print=console.log;
let warnings=0;
console.error=console.warn=console.log=()=>{warnings++};
const {answerQuestion}=await load('support');
const {SEED}=await load('ai/seed');
const {generalAnswers,answers}=await load('ai/approvedAnswers');
const {currentKnowledgeRows}=await load('ai/kb');
const {buildIndex,rank,normalize}=await load('ai/retrieval');
const {ensureLogSchema}=await load('ai/log');
const {buildTurnContext}=existsSync(root+'/src/ai/context.js')?await load('ai/context'):{};
const rows=currentKnowledgeRows([
  ...SEED.filter(x=>!['اکسپرت','SSProX'].includes(x.category)),
  ...generalAnswers.map(x=>({...x,category:'تأیید آکادمی · '+x.category}))
].map((x,i)=>({...x,id:i+1})));
const kb={rows,vectors:new Map(),index:buildIndex(rows)};
const canonical=s=>normalize(s).replace(/[^\p{L}\p{N}]+/gu,'');
const topics=[
  ['license',/اسپات|لایسنس|لاینسس|spotplayer/],['money',/تتر|واریز|برداشت|تراکنش/],
  ['expert',/اکسپرت|متا ?تریدر|ss ?pro|mt ?[45]|ریسک/],['broker',/بروکر|احراز|پنل/],
  ['lessons',/دوره|آموزش|ثبت ?نام|شهریه|دانشجو|منتور/],['psychology',/روان|ویس|پادکست|کتاب/],
  ['calendar',/تقویم|خبر|اخبار|سشن/],['support',/پشتیبان|مدیر|ادمین|تماس/],
  ['social',/^(سلام|ممنون|سپاس|مرسی|درود)[!. ؟]*$/]
];
const {db,env}=memory(root);
await ensureLogSchema(env);
const ledger=[],threads=new Map();
let excluded=0;
const dataset=JSON.parse(readFileSync(input,'utf8'));
for(const x of dataset.sort((a,b)=>Date.parse(a.t)-Date.parse(b.t))) {
  if(!x.q?.trim() || /^\/support(?:@\w+)?$/i.test(x.q.trim())){excluded++;continue}
  const n=ledger.length+1,now=Date.parse(x.t);
  if(!x.u||!Number.isFinite(now)||typeof x.human!=='boolean')throw Error('Invalid row '+n);
  Date.now=()=>now;
  if(!threads.has(x.u))threads.set(x.u,{id:100001+threads.size,ai_history:[]});
  const thread=threads.get(x.u);
  const history=thread.ai_history.filter(h=>now-h.at<1800000).slice(-6);
  const prior={ai_history:history};
  const turn=buildTurnContext?.(x.q,prior,now);
  const ref=answers.find(r=>r.id===x.ref);
  const hit=ref?.route==='kb_candidate' ? rank(kb,null,turn?.retrievalQuery||x.q)
    .some(r=>r.question===ref.question&&r.answer===ref.answer):null;
  const ctx=message(env,thread.id,n,x.q);
  let failed=false;
  try { await answerQuestion(ctx,{telegram_user_id:String(thread.id),temp_data:prior},true); }
  catch { failed=true; }
  const log=db.prepare('SELECT * FROM ai_log WHERE telegram_user_id=? ORDER BY id DESC LIMIT 1').get(String(thread.id));
  const result=log?.id>(thread.logId||0)?log:null;
  thread.logId=log?.id||0;
  thread.ai_history=[...history,{q:x.q,a:x.a||'',at:now}].slice(-6);
  const match=value=>ref?canonical(value).includes(canonical(ref.answer)):null;
  const stage=(human,reason)=>human?'human':/clarify|policy_guard|reviewed_context/.test(reason)?'context':'auto';
  const need=ref?.route==='human_followup';
  const human=result?!!result.needs_human:null;
  const route=ref&&human!==null?need===human:null;
  const known=ref?ref.route:'unverified';
  const intentMatch=ref&&result?result.intent===ref.category:null;
  const loggedIntent=ref&&x.intent&&x.intent!=='[حذف]'?x.intent===ref.category:null;
  const exact=match(ctx.sent[0]);
  const loggedMatch=match(x.a);
  const topic=topics.find(([,p])=>p.test(normalize(x.q)))?.[0]||'unknown';
  const review=x.vote===-1?'negative':x.vote===1?'positive':'none';
  const action=failed||!ctx.sent.length?'delivery':need?'specialist':ref&&!route?'routing':
    ref&&!exact?'check-answer':review==='negative'?'review-negative':x.reason==='unavailable'?'availability':
    !ref?'label-intent-and-answer':'keep-reference';
  ledger.push({n,topic,review,prior:history.length,followup:!!turn?.followUp,ref:ref?.id||null,known,
    logged:stage(x.human,x.reason),loggedIntent,intentMatch,blank:!x.a?.trim(),unavailable:x.reason==='unavailable',loggedMatch,
    loggedRoute:ref?need===x.human:null,hit,route,exact,action,failed,replies:ctx.sent.length,
    replay:result?stage(human,result.reason):ctx.sent.length?'intro':'missing',offlineFallback:result?.reason==='unavailable',
    resolved:null,policyViolation:null,observedRetrieval:null,observedCorrect:null,observedComplete:null,
    knownSource:ref?true:null,unnecessaryReview:ref?(!need&&x.human):null,
    directReferenceCoverage:known==='kb_candidate'?exact:null});
}
db.close();
writeFileSync(output,JSON.stringify(ledger),{mode:0o600,flag:'wx'});
const count=f=>ledger.filter(f).length;
const tally=k=>Object.fromEntries([...new Set(ledger.map(x=>x[k]))].map(v=>[v,count(x=>x[k]===v)]));
print(JSON.stringify({excluded,cases:ledger.length,history:count(x=>x.prior),warnings,
  ...Object.fromEntries(['logged','known','loggedIntent','intentMatch','directReferenceCoverage','hit','route','loggedRoute','exact','loggedMatch','replay','review','topic','replies','failed','offlineFallback'].map(k=>[k,tally(k)])),
  autoReference:count(x=>x.route&&x.exact&&x.replay!=='human'),missingLog:count(x=>x.blank),error:count(x=>x.unavailable)}));
