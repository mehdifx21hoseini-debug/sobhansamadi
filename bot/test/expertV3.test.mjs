import { EXPERT_BROKER_NOTICE_TEXT } from "../src/content/defaults.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EXPERT_VIDEO_SOURCE, EXPERT_VIDEO_CAPTION } from "../src/content/expertVideo.js";
import { InputFile } from "grammy";
import { expertKeyboard, sendExpert, sendExpertGuide, sendExpertVideos, handleExpertPlatform } from "../src/contentMenus.js";
import { upsertContent, upsertTextContent } from "../src/content/store.js";
import { EXPERT_RELEASE, sendExpertReleaseAsset } from "../src/content/expertRelease.js";

async function context({ video = true } = {}) {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`CREATE TABLE content_requests (telegram_user_id TEXT, username TEXT, content_id TEXT, created_at TEXT)`);
  const DB = { raw, prepare(sql) {
    let args = [];
    return { bind(...a) { args = a; return this; },
      async run() { return raw.prepare(sql).run(...args); },
      async first() { return raw.prepare(sql).get(...args) || null; },
      async all() { return { results: raw.prepare(sql).all(...args) }; },
    };
  }, async batch(items) { return Promise.all(items.map(item => item.run())); } };
  const env = { DB }; const calls = [];
  if (video) await upsertContent(env, { contentId: "EXPERT_MT5_VIDEO", fileId: "existing-mt5-video", fileType: "video" });
  await upsertContent(env, { contentId: "EXPERT_MT4_VIDEO", fileId: "retired-mt4-video", fileType: "video" });
  for (const p of ["MT4", "MT5"]) await upsertContent(env, { contentId: `EXPERT_${p}_FILE`, fileId: `old-${p}-archive`, fileType: "document" });
  for (const p of ["MT4", "MT5"]) await upsertContent(env, { contentId: `EXPERT_V3_${p}_FILE`, fileId: `old-english-${p}`, fileType: "document" });
  await upsertContent(env, { contentId: "EXPERT_V3_MANUAL_PDF", fileId: "old-english-filename", fileType: "document" });
  await upsertContent(env, { contentId: "EXPERT_V3_MANUAL_FA_PDF", fileId: "old-renamed-file", fileType: "document" });
  for (const p of ["MT4", "MT5"]) await upsertContent(env, { contentId: `EXPERT_V3_${p}_FA_FILE`, fileId: `old-persian-${p}`, fileType: "document" });
  await upsertContent(env, { contentId: "EXPERT_V3_MANUAL_ORIGINAL_PDF", fileId: "old-original-guide", fileType: "document" });
  await upsertContent(env, { contentId: "EXPERT_V3_MANUAL_NAMED_PDF", fileId: "old-spaced-version-guide", fileType: "document" });
  for (const p of ["MT4", "MT5"]) await upsertContent(env, { contentId: `EXPERT_V3_${p}_ORIGINAL_FILE`, fileId: `outdated-binary-${p}`, fileType: "document" });
  for (const id of ["EXPERT_V3_MT4_F6CCBE1CAC54", "EXPERT_V3_MT5_6A50ED8C2D0D"]) await upsertContent(env, { contentId: id, fileId: "previous-revision-cached", fileType: "document" });
  const ctx = { env, from: { id: 42, username: "test" }, chat: { id: 42 }, calls,
    reply: async (text, opts) => { calls.push({ type: "text", text, opts }); },
    replyWithPhoto: async (photo, opts) => { calls.push({ type: "photo", photo, opts }); },
    api: {
      copyMessage: async (id, from, messageId, opts) => {
        calls.push({ type: "video", from, messageId, opts }); return { message_id: 100 };
      },
      sendVideo: async (id, file, opts) => { calls.push({ type: "video", file, opts }); return {}; },
      sendDocument: async (id, file, opts) => {
        calls.push({ type: "document", file, opts });
        return { document: { file_id: "cached-" + file.filename } };
      },
    },
  };
  return ctx;
}

test("Expert landing shows only blue platform files and FAQ, no broker button", () => {
  const rows = expertKeyboard().inline_keyboard;
  assert.deepEqual(rows.map(r => r.length), [2, 1]);
  assert.deepEqual(rows[0].map(b => b.text), ["📥 MT4", "📥 MT5"]);
  assert.deepEqual(rows[0].map(b => b.style), ["primary", "primary"]);
  assert.equal(rows[1][0].text, "❓ سوالات پرتکرار");
  assert.ok(new URL(rows[1][0].url).pathname.endsWith("ssprox/"));
  assert.ok(!rows.flat().some(button => button.callback_data === "MENU_MAIN" || /بروکر/.test(button.text)));
});
test("V3 introduction uses authentic V3 cover and ignores old V2 text/photo", async () => {
  const ctx = await context();
  await upsertTextContent(ctx.env, { contentId: "EXPERT_INTRO_TEXT", body: "Old version 2", photoFileId: "old-cover" });
  await sendExpert(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].type, "photo");
  assert.ok(ctx.calls[0].photo.endsWith("/ssprox/v3/cover.png"));
  assert.match(ctx.calls[0].opts.caption, /نسخه ۳/);
  assert.ok(!ctx.calls[0].opts.caption.includes(EXPERT_BROKER_NOTICE_TEXT));
  assert.equal(ctx.calls[0].opts.textSuffix, undefined);
  assert.deepEqual(ctx.calls[0].opts.reply_markup, expertKeyboard());
});
test("long custom Expert intro has no broker notice before platform selection", async () => {
  const ctx = await context(); const intro = "توضیح اکسپرت ".repeat(100);
  await upsertTextContent(ctx.env, { contentId: "EXPERT_V3_INTRO_TEXT", body: intro.trim() });
  await sendExpert(ctx);
  assert.deepEqual(ctx.calls.map(call => call.type), ["photo", "text"]);
  assert.equal(ctx.calls[0].opts, undefined);
  assert.equal(ctx.calls[1].text, intro.trim());
  assert.deepEqual(ctx.calls[1].opts.reply_markup, expertKeyboard());
  assert.equal(ctx.calls[1].opts.textSuffix, undefined);
});
for (const [platform, extension] of [["MT4", "ex4"], ["MT5", "ex5"]]) {
  const filename = `SSProX v3.${extension}`;
  test(`${platform} sends video, correct binary, named PDF without caption, then notice with green signup`, async () => {
    const ctx = await context();
    for (const cached of [false, true]) {
      ctx.calls.length = 0;
      await handleExpertPlatform(ctx, platform);
      assert.deepEqual(ctx.calls.map(c => c.type), ["video", "document", "document", "text"]);
      assert.equal(ctx.calls[0].from, "-1003927858965");
      assert.equal(ctx.calls[0].messageId, 628);
      assert.equal(ctx.calls[0].opts.caption, EXPERT_VIDEO_CAPTION);
      if (cached) {
        assert.equal(ctx.calls[1].file, `cached-${filename}`);
        assert.equal(ctx.calls[2].file, "cached-دفترچه راهنما ssprox-v3.pdf");
      } else {
        assert.ok(ctx.calls[1].file instanceof InputFile);
        assert.equal(ctx.calls[1].file.filename, filename);
        assert.equal(ctx.calls[2].file.filename, "دفترچه راهنما ssprox-v3.pdf");
      }
      assert.equal(ctx.calls[1].opts.caption, "فايل نصبى SSProX");
      assert.equal(ctx.calls[2].opts?.caption, undefined);
      assert.equal(ctx.calls[3].text, EXPERT_BROKER_NOTICE_TEXT);
      assert.deepEqual(ctx.calls[3].opts.reply_markup.inline_keyboard, [[{
        text: "🏦 ثبت‌نام در بروکر معتمد", url: "https://km.mywmportal.com/?pt=41263", style: "success",
      }]]);
    }
  });
}
test("guide sends only one PDF", async () => {
  const ctx = await context(); await sendExpertGuide(ctx);
  assert.deepEqual(ctx.calls.map(c => c.type), ["document"]);
  assert.equal(ctx.calls[0].file.filename, "دفترچه راهنما ssprox-v3.pdf");
  assert.equal(ctx.calls[0].opts?.caption, undefined);
});
test("old cached callback copies the official V3 post, never temporary video", async () => {
  const ctx = await context(); await sendExpertVideos(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].from, EXPERT_VIDEO_SOURCE.chatId);
  assert.equal(ctx.calls[0].messageId, EXPERT_VIDEO_SOURCE.messageId);
  assert.equal(ctx.calls[0].opts.caption, EXPERT_VIDEO_CAPTION);
});
test("unavailable official video reports failure and still delivers platform file", async () => {
  const ctx = await context();
  ctx.api.copyMessage = async () => { throw Error("unavailable"); };
  await handleExpertPlatform(ctx, "MT5");
  assert.deepEqual(ctx.calls.map(c => c.type), ["text", "document", "document", "text"]);
  assert.equal(ctx.calls[1].file.filename, "SSProX v3.ex5");
  assert.equal(ctx.calls[2].file.filename, "دفترچه راهنما ssprox-v3.pdf");
});
test("new channel upload overrides bundled asset, hidden asset stays hidden, invalid platform sends nothing", async () => {
  const ctx = await context();
  await upsertContent(ctx.env, { contentId: EXPERT_RELEASE.MT4.id, fileId: "replacement", fileType: "document" });
  await sendExpertReleaseAsset(ctx, "MT4"); assert.equal(ctx.calls[0].file, "replacement");
  ctx.env.DB.raw.prepare("UPDATE content_library SET hidden=1 WHERE content_id=?").run(EXPERT_RELEASE.MT4.id);
  await assert.rejects(sendExpertReleaseAsset(ctx, "MT4")); assert.equal(ctx.calls.length, 1);
  await handleExpertPlatform(ctx, "MT6"); assert.equal(ctx.calls.length, 1);
});

test("failed expert file delivery does not append broker promotion", async () => {
  const ctx = await context(); const original = ctx.api.sendDocument;
  ctx.api.sendDocument = async (...args) => {
    if (args[1]?.filename?.endsWith(".ex4")) throw Error("file unavailable");
    return original(...args);
  };
  await handleExpertPlatform(ctx, "MT4");
  assert.deepEqual(ctx.calls.map(call => call.type), ["video", "text"]);
  assert.ok(!ctx.calls.some(call => call.text?.includes(EXPERT_BROKER_NOTICE_TEXT)));
});
