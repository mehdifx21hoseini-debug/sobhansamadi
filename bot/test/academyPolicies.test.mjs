import test from 'node:test';
import assert from 'node:assert/strict';
import {triage} from '../src/support/triage.js';
import {policies,policyRows,missingVideo} from '../src/ai/academyPolicies.js';
import {currentKnowledgeRows} from '../src/ai/kb.js';
import {guidance,guideRows} from '../src/support/guidance.js';

test('approved overlay survives a mirror refresh, once per id',()=>{
 const rows=currentKnowledgeRows([...policyRows,{question:'آیا آکادمی تخفیف دارد؟',answer:'قدیمی'}]);
 assert.equal(rows.filter(x=>x.id<=-225001 && x.id>-226001).length,28);
 assert.equal(rows.some(x=>x.answer==='قدیمی'),false);
});
for (const [i,row] of policyRows.entries())test('academy policy '+(i+1),()=>{
 const hit=i===27?missingVideo(row.question,[],{reason:'no_answer'}):triage(row.question);
 assert.ok(hit?.matchedKbIds.includes(row.id),row.question);
 assert.ok(hit.answer.includes(policies[i+1]));
 assert.equal(hit.needsHuman,[15,25].includes(i+1));
});
test('failed payments, blocked accounts and complaints bypass educational replies',()=>{
 for(const q of ['شهریه دوره رو واریز کردم','بک تست اصلا کار نمیکنه مشکل دارم','برداشت غیرمجاز از بروکر به صرافی','منتورم جواب نمیده','پولم از بروکر نرسید','شکایت دارم، تخفیف نگرفتم'])assert.notEqual(triage(q)?.needsHuman,false,q);
 assert.equal(triage('من دو متاتریدر دارم اکسپرت میشه؟').needsHuman,false);
 assert.equal(triage('نه کار نکرد',[{q:'دو متاتریدر',a:policies[19]}]).needsHuman,true);
});
test('missing video eligibility stays in the same conversation',()=>{
 const q='فیلم آموزشی این مهارت رو بفرست', none={reason:'no_answer'};
 const reply=missingVideo(q,[],none);
 assert.match(reply.answer,/دانشجوی/);
 assert.match(triage('بله',[{q,a:reply.answer}]).answer,/منتور/);
 assert.doesNotMatch(triage('نه',[{q,a:reply.answer}]).answer,/منتور/);
 assert.equal(missingVideo(q,[],null),null);
 assert.equal(missingVideo(q,[],{reason:'ai_flagged_sensitive',needsHuman:true}),null);
 assert.equal(missingVideo('فیلم آموزشی باز نشد',[],none),null);
});
test('broker policy reuses the actual funding video and protects address and network questions',async()=>{
 for(const i of [13,14,16]){
   const q=policyRows[i-1].question;
   const reply=await guidance({},triage(q),q);
   assert.equal(guideRows(reply)[0][0].callback_data,'BROKER_VID|DEPOSIT');
 }
 assert.equal(triage('برای برداشت مستقیم از بروکر به صرافی کدوم شبکه؟'),null);
});
test('capital, duration and technical questions do not imply authorization',()=>{
 assert.match(triage('حداقل سرمایه برای شروع حساب ریل چقدره').answer,/۵۰۰ تا ۱۰۰۰/);
 assert.match(triage('دانشجوی دوره نیستم تاییدیه حساب ریل میگیرم؟').answer,/فقط برای دانشجو/);
 assert.match(triage('برای فوروارد تست چند هفته لازمه؟').answer,/۶ هفته/);
 assert.equal(triage('خطای نصب Soft4FX برای بک تست').reason,'soft4fx');
 assert.equal(triage('تخفیف برای دوره روانشناسی دارید؟').answer,policies[24]);
});
