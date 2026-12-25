import test from 'node:test';
import assert from 'node:assert/strict';
import { sendPendingSection, handleSectionListPage } from '../src/menuActions.js';

for (const count of [0, 12]) test('Live Instagram link on archive of size ' + count, async () => {
  const items = Array.from({length:count}, (_,i)=>({content_id:'LIVE_'+i,title:'درس '+i,file_id:'id'+i}));
  const messages = [];
  const receive = async (text,opts)=>messages.push([text,opts.reply_markup.inline_keyboard]);
  const ctx = {from:{id:123},reply:receive,editMessageText:receive,
    env:{DB:{prepare(sql){return {
      bind(){return this},async run(){},async first(){return null},
      async all(){return {results:sql.includes('FROM content_library')?items:[]}}
    }}}}};
  await sendPendingSection(ctx,'LIVE_TRADE');
  if (count) await handleSectionListPage(ctx,'LIVE_TRADE',1);
  assert.equal(messages.length,count?2:1);
  for (const [text,rows] of messages) {
    assert.doesNotMatch(text,/sobhansamaddi/i);
    assert.deepEqual(rows[0],[{text:'برای دیدن لایو تریدها در اینستاگرام کلیک کنید',url:'https://www.instagram.com/sobhansamaddi/'}]);
    assert.equal(rows.flat().filter(x=>x.url).length,1);
    if(count) assert.ok(rows[1][0].callback_data.startsWith('CONTENT|'));
  }
});
