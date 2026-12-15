import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { RELEASE_MESSAGES, RELEASE_BUTTON, releasePreviewStatus, sendReleaseOwnerPreview } from "../src/content/ssproxReleasePreview.js";
function env() {
  const raw = new DatabaseSync(":memory:");
  const DB = { raw, prepare(sql) {
    let args = []; return { bind(...a) { args = a; return this; },
      async run() { const result = raw.prepare(sql).run(...args); return { meta: { changes: Number(result.changes) } }; },
      async first() { return raw.prepare(sql).get(...args) || null; },
      async all() { return { results: raw.prepare(sql).all(...args) }; },
    };
  } };
  return { DB, BOT_TOKEN: "123456:synthetic" };
}
function transport(t, failure) {
  const calls = []; const previous = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const method = String(url).split('/').pop(); const body = JSON.parse(opts.body);
    if (method === 'getChatMember') return Response.json({ ok: true, result: { status: 'member' } });
    assert.equal(method, 'sendMessage'); calls.push(body);
    if (failure === 'network') throw Error('unavailable');
    if (failure === 'reject') return Response.json({ ok: false }, { status: 400 });
    return Response.json({ ok: true, result: { message_id: 100 + calls.length } });
  };
  t.after(() => { globalThis.fetch = previous; }); return calls;
}
test('two notices are previewed in order for exactly one owner; only second has Expert button', async t => {
  const e = env(); const calls = transport(t);
  const before = await releasePreviewStatus(e); assert.equal(before.state, 'not_sent'); assert.equal(calls.length, 0);
  const result = await sendReleaseOwnerPreview(e);
  assert.equal(result.state, 'complete'); assert.equal(result.broadcast_enabled, false);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(x => x.chat_id), ['6923823275', '6923823275']);
  assert.deepEqual(calls.map(x => x.text), RELEASE_MESSAGES);
  assert.match(calls[0].text, /US30\.Z26/); assert.match(calls[0].text, /US30\.H27/);
  assert.equal(calls[0].reply_markup, undefined);
  assert.deepEqual(calls[1].reply_markup.inline_keyboard, [[RELEASE_BUTTON]]);
  assert.equal(RELEASE_BUTTON.callback_data, 'SEC_EXPERT');
  assert.equal((await sendReleaseOwnerPreview(e)).state, 'complete'); assert.equal(calls.length, 2);
  const stored = JSON.stringify(e.DB.raw.prepare('SELECT * FROM bot_config').all());
  assert.ok(!stored.includes(RELEASE_MESSAGES[0])); assert.ok(!stored.includes('synthetic'));
});
test('concurrent preview calls cannot duplicate messages', async t => {
  const e = env(); const calls = transport(t);
  await Promise.all([sendReleaseOwnerPreview(e), sendReleaseOwnerPreview(e)]);
  assert.equal(calls.length, 2);
});
for (const failure of ['network', 'reject']) test(`${failure} stops after first attempt and never retries unknown delivery`, async t => {
  const e = env(); const calls = transport(t, failure);
  const result = await sendReleaseOwnerPreview(e);
  assert.equal(result.state, failure === 'network' ? 'unknown' : 'failed');
  assert.equal(calls.length, 1);
  await sendReleaseOwnerPreview(e); assert.equal(calls.length, 1);
});
