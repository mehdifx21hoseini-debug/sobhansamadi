import test from 'node:test';
import assert from 'node:assert/strict';
import {currentKnowledgeRows} from '../src/ai/kb.js';
import {SSPROX} from '../src/ai/ssproxKb.js';
import {buildSystemPrompt} from '../src/ai/prompt.js';
test('stale D1 answers cannot override current V3 manual, general FAQ and current IDs are retained',()=>{
 const current={...SSPROX[0],id:876,embedding:'[1,2]'};
 const rows=currentKnowledgeRows([{id:1,category:'SSProX',question:'نسخه جاری',answer:'نسخه ۲.۱ آخرین نسخه است'},
 {id:2,category:'دوره‌ها',question:'دوره مقدماتی',answer:'رایگان است'},current]);
 assert.equal(rows.filter(r=>r.category==='SSProX').length,SSPROX.length);
 assert.ok(!rows.some(r=>r.id===1));assert.ok(rows.some(r=>r.id===2));assert.ok(rows.some(r=>r.id===876));
 const all=SSPROX.map(r=>r.answer).join('\n');
 for(const old of ['InpPanelTheme','InpSessionGmt','HotKeyEnable','InpJournalEnable','2026.12.24'])assert.ok(!all.includes(old));
 assert.match(all,/Short Cut/);assert.match(all,/دایره دورنگ/);assert.match(all,/مجوز DLL لازم نیست/);
});
test('old assistant version and technical settings are removed from conversational evidence',()=>{
 const {systemPrompt,recentHistory}=buildSystemPrompt({upd:{history:JSON.stringify({ai_history:[{q:'من نسخه ۲.۱ دارم',a:'آخرین نسخه V2.1 است. HotKeyEnable را روشن کنید.'}]})},rows:currentKnowledgeRows([])});
 assert.ok(!recentHistory[0].a.includes('HotKeyEnable'));assert.ok(!recentHistory[0].a.includes('V2.1'));
 assert.match(systemPrompt,/نسخه رسمی منتشرشده V3/);assert.match(systemPrompt,/من نسخه ۲.۱ دارم/);
});
