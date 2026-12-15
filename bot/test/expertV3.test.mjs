import { EXPERT_BROKER_NOTICE_TEXT } from "../src/content/defaults.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EXPERT_VIDEO_SOURCE, EXPERT_VIDEO_CAPTION } from "../src/content/expertVideo.js";
import { InputFile } from "grammy";
import { expertKeyboard, sendExpert, sendExpertGuide, sendExpertVideos, handleExpertPlatform } from "../src/contentMenus.js";
import { upsertContent, upsertTextContent } from "../src/content/store.js";
import { sendExpertReleaseAsset } from "../src/content/expertRelease.js";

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

test("V3 has full-width broker signup above blue download buttons and FAQ", () => {
  const rows = expertKeyboard().inline_keyboard;
  assert.deepEqual(rows.map(r => r.length), [1, 2, 1]);
  assert.equal(rows[0][0].text, "🏦 ثبت‌نام در بروکر معتمد");
  assert.equal(rows[0][0].url, "https://km.mywmportal.com/?pt=41263");
  assert.equal(rows[0][0].style, "success");
  assert.deepEqual(rows[1].map(b => b.text), ["📥 فایل متاتریدر ۴", "📥 فایل متاتریدر ۵"]);
  assert.deepEqual(rows[1].map(b => b.style), ["primary", "primary"]);
  assert.equal(rows[2][0].text, "❓ سوالات پرتکرار");
  assert.ok(new URL(rows[2][0].url).pathname.endsWith("ssprox/"));
  assert.ok(!rows.flat().some(button => button.callback_data === "MENU_MAIN"));
});
test("V3 introduction uses authentic V3 cover and ignores old V2 text/photo", async () => {
  const ctx = await context();
  await upsertTextContent(ctx.env, { contentId: "EXPERT_INTRO_TEXT", body: "Old version 2", photoFileId: "old-cover" });
  await sendExpert(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].type, "photo");
  assert.ok(ctx.calls[0].photo.endsWith("/ssprox/v3/cover.png"));
  assert.match(ctx.calls[0].opts.caption, /نسخه ۳/);
  assert.ok(ctx.calls[0].opts.caption.endsWith(EXPERT_BROKER_NOTICE_TEXT));
  assert.equal(ctx.calls[0].opts.textSuffix, undefined);
  assert.deepEqual(ctx.calls[0].opts.reply_markup, expertKeyboard());
});
test("long custom Expert intro keeps the complete notice above buttons after the photo", async () => {
  const ctx = await context(); const intro = "توضیح اکسپرت ".repeat(100);
  await upsertTextContent(ctx.env, { contentId: "EXPERT_V3_INTRO_TEXT", body: intro.trim() });
  await sendExpert(ctx);
  assert.deepEqual(ctx.calls.map(call => call.type), ["photo", "text"]);
  assert.equal(ctx.calls[0].opts, undefined);
  assert.equal(ctx.calls[1].text, intro.trim() + "\n\n" + EXPERT_BROKER_NOTICE_TEXT);
  assert.deepEqual(ctx.calls[1].opts.reply_markup, expertKeyboard());
  assert.equal(ctx.calls[1].opts.textSuffix, undefined);
});
for (const [platform, extension] of [["MT4", "ex4"], ["MT5", "ex5"]]) {
  const filename = `SSProX v3.${extension}`;
  test(`${platform} sends official video, common guide, then correct V3 binary in order`, async () => {
    const ctx = await context();
    await handleExpertPlatform(ctx, platform);
    assert.deepEqual(ctx.calls.map(c => c.type), ["video", "document", "document"]);
    assert.equal(ctx.calls[0].from, "-1003927858965");
    assert.equal(ctx.calls[0].messageId, 628);
    assert.equal(ctx.calls[0].opts.caption, "🎬 آموزش کامل SSProX | نسخه 3\n\nدر این ویدیو، نحوه نصب و راه‌اندازی SSProX را از صفر تا صد به‌صورت کامل آموزش داده‌ایم.\n\nهمراه با معرفی قابلیت‌ها و امکانات اکسپرت.\n\n📌 پیشنهاد می‌کنیم قبل از استفاده، حتماً این آموزش را مشاهده کنید.\n\n👇 فایل‌های موردنیاز در ادامه:");
    assert.equal(ctx.calls[1].file.filename, "کتابچه راهنمای SS Pro X ورژن سه.pdf");
    assert.equal(ctx.calls[1].opts.caption, "دفترچه راهنما");
    assert.ok(ctx.calls[2].file instanceof InputFile);
    assert.equal(ctx.calls[2].file.filename, filename);
    assert.equal(ctx.calls[2].opts.caption, "فايل نصبى SSProX");
    ctx.calls.length = 0;
    await handleExpertPlatform(ctx, platform);
    assert.deepEqual(ctx.calls.map(c => c.type), ["video", "document", "document"]);
    assert.equal(ctx.calls[1].file, "cached-کتابچه راهنمای SS Pro X ورژن سه.pdf");
    assert.equal(ctx.calls[1].opts.caption, "دفترچه راهنما");
    assert.equal(ctx.calls[2].file, `cached-${filename}`);
    assert.equal(ctx.calls[2].opts.caption, "فايل نصبى SSProX");
  });
}
test("guide sends only one PDF", async () => {
  const ctx = await context(); await sendExpertGuide(ctx);
  assert.deepEqual(ctx.calls.map(c => c.type), ["document"]);
  assert.equal(ctx.calls[0].file.filename, "کتابچه راهنمای SS Pro X ورژن سه.pdf");
  assert.equal(ctx.calls[0].opts.caption, "دفترچه راهنما");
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
  assert.deepEqual(ctx.calls.map(c => c.type), ["text", "document", "document"]);
  assert.equal(ctx.calls[1].file.filename, "کتابچه راهنمای SS Pro X ورژن سه.pdf");
  assert.equal(ctx.calls[2].file.filename, "SSProX v3.ex5");
});
test("new channel upload overrides bundled asset, hidden asset stays hidden, invalid platform sends nothing", async () => {
  const ctx = await context();
  await upsertContent(ctx.env, { contentId: "EXPERT_V3_MT4_ORIGINAL_FILE", fileId: "replacement", fileType: "document" });
  await sendExpertReleaseAsset(ctx, "MT4"); assert.equal(ctx.calls[0].file, "replacement");
  ctx.env.DB.raw.exec("UPDATE content_library SET hidden=1 WHERE content_id='EXPERT_V3_MT4_ORIGINAL_FILE'");
  await assert.rejects(sendExpertReleaseAsset(ctx, "MT4")); assert.equal(ctx.calls.length, 1);
  await handleExpertPlatform(ctx, "MT6"); assert.equal(ctx.calls.length, 1);
});
