import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  catalog,
  legacyId,
  classifyAudio,
  search,
  topics,
} from "../src/voices/catalog.js";
import { archive, duplicates } from "../src/voices/archive.js";
import { legacyVoice, play, voiceCallback, voiceHome, voiceText } from "../src/voices/library.js";
import { voiceAdvice } from "../src/voices/advice.js";
import { collectPublic } from "../src/voices/ingest.js";
import { EXECUTION } from "../src/broadcast/adapter.js";
import { getUserState } from "../src/db.js";
import { ensureContentSchema, upsertContent } from "../src/content/store.js";
import { OWNER_ID } from "../src/owner.js";
import { setLink, resetLink } from "../src/content/botLinks.js";
import { voiceLabel } from "../src/voices/labels.js";

const publishedCount = archive.filter((x) => !x.review).length;

async function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(new URL("../schema.sql", import.meta.url), "utf8").replace(
      "CREATE TABLE IF NOT EXISTS user_state (",
      "CREATE TABLE IF NOT EXISTS user_state (blocked_at TEXT,",
    ),
  );
  const env = {
    DB: {
      prepare(s) {
        let args = [];
        return {
          bind(...a) {
            args = a;
            return this;
          },
          async first() {
            return db.prepare(s).get(...args);
          },
          async all() {
            return { results: db.prepare(s).all(...args) };
          },
          async run() {
            return { meta: db.prepare(s).run(...args) };
          },
        };
      },
      batch(list) {
        return Promise.all(list.map((q) => q.run()));
      },
    },
  };
  await ensureContentSchema(env);
  for (const x of archive.filter((x) => x.legacy)) {
    await upsertContent(env, {
      contentId: legacyId(x.legacy),
      title: x.original,
      fileId: "voice" + x.legacy,
      fileType: "voice",
    });
  }
  function user(id = 71) {
    const calls = [];
    const log =
      (type) =>
      async (...args) => {
        calls.push([type, ...args]);
      };
    const ctx = {
      env,
      chat: { type: "private", id },
      from: { id },
      calls,
      reply: log("reply"),
      replyWithPhoto: log("photo"),
      editMessageCaption: log("caption"),
      answerCallbackQuery: log("answer"),
      editMessageReplyMarkup: log("edit"),
      editMessageText: log("text"),
      api: {
        sendVoice: log("voice"),
        editMessageCaption: log("result-caption"),
        sendAudio: log("audio"),
        copyMessage: log("copy"),
      },
    };
    ctx.press = async (data, message = { text: "list" }) => {
      ctx.callbackQuery = { data: "V|" + data, message };
      await voiceCallback(ctx);
      return calls.at(-1);
    };
    return ctx;
  }
  return { env, user, db };
}
function post(env, n, caption, uid = "abc") {
  return {
    env,
    update: {
      channel_post: {
        chat: { type: "channel", username: "sobhanforex" },
        message_id: n,
        date: 1700000000,
        voice: { file_id: "ref" + n, file_unique_id: uid, duration: 123 },
        caption,
      },
    },
  };
}
test("archive contains distinct live items; old edits, hiding and removal still win", async () => {
  const { env, db } = await setup();
  const a = await catalog(env);
  assert.equal(a.length, publishedCount);
  assert.equal(new Set(a.map((x) => x.id)).size, publishedCount);
  assert.ok(a.every((x) => topics[x.topic] && !duplicates[x.post]));
  assert.equal(search(a, "نشخوار فكري")[0].legacy, 425);
  db.exec(
    "UPDATE content_library SET hidden=1 WHERE content_id LIKE '%425';UPDATE content_library SET active=0 WHERE content_id LIKE '%446';UPDATE content_library SET title='جدید' WHERE content_id LIKE '%441'",
  );
  const updated = await catalog(env);
  assert.equal(updated.length, publishedCount - 2);
  assert.equal(updated.find((x) => x.legacy === 441).title, "جدید");
  assert.ok(!updated.some((x) => x.post === 1027 || x.post === 455));
});
test("channel collection, edited tags, retries, unrelated posts, hidden audio, unique files", async () => {
  const { env } = await setup();
  const other = post(env, 3000, "#ويس_روانشناسى");
  other.update.channel_post.chat.username = "other";
  assert.equal(await collectPublic(other), false);
  assert.equal(classifyAudio("پادکست صوتی کتاب #ویس_روانشناسی"), "skip");
  assert.equal(classifyAudio("درباره نظم #ويس_روانشناسى"), "live");
  const p = post(env, 3001, "چطور از پلن پیروی کنم؟\n#ويس_روانشناسى");
  await collectPublic(p);
  await collectPublic(p);
  await collectPublic(post(env, 3002, "نظم\n#ویس‌روانشناسی"));
  await collectPublic(post(env, 3003, "حرف دلی", "other"));
  assert.equal((await catalog(env)).length, publishedCount + 1);
  assert.ok((await catalog(env, true)).some((x) => x.post === 3003));
  assert.ok(!(await catalog(env)).some((x) => x.post === 3003));
  await collectPublic({
    env,
    update: {
      edited_channel_post: {
        ...p.update.channel_post,
        edit_date: 1800000000,
        caption: "#حذف",
      },
    },
  });
  await collectPublic(p);
  assert.equal((await catalog(env)).length, publishedCount);
});
test("manager-only review, no direct access to private candidates or group playback", async () => {
  const { user, env } = await setup();
  const u = user(),
    m = user(+OWNER_ID);
  await voiceHome(u);
  assert.ok(!JSON.stringify(u.calls).includes("review"));
  assert.equal((await u.press("publish|p1252"))[0], "answer");
  assert.equal((await u.press("play|p1252"))[0], "reply");
  await m.press("publish|p1252");
  assert.equal((await u.press("play|p1252"))[0], "copy");
  await m.press("hide|p1252");
  assert.ok((await catalog(env, "hidden")).some((r) => r.post === 1252));
  assert.equal((await u.press("play|p1252"))[0], "reply");
  m.chat.type = "group";
  assert.equal((await m.press("publish|p1252"))[0], "answer");
  assert.equal((await m.press("play|p84"))[0], "answer");
});
test("delivery, pagination, isolated favorites, retired feedback, reporting and search", async () => {
  const { env, user, db } = await setup();
  const u = user(),
    v = user(72);
  assert.equal((await u.press("play|p1027"))[0], "voice");
  assert.deepEqual((await u.press("play|p84")).slice(0, 4), [
    "copy",
    71,
    "@sobhanforex",
    84,
  ]);
  await u.press("save|p84");
  await u.press("save|p84");
  db.exec("UPDATE psy_feedback SET score=1");
  await u.press("like|p84");
  await u.press("dislike|p84");
  assert.equal(db.prepare("SELECT score FROM psy_feedback").get().score, 1);
  assert.ok(JSON.stringify(await u.press("list|saved")).includes("play|p84"));
  assert.ok(!JSON.stringify(await v.press("list|saved")).includes("play|p84"));
  assert.ok(JSON.stringify(await u.press("list|all|1")).includes("list|all|2"));
  assert.deepEqual(await u.press("list|top"), await u.press("list|all"));
  assert.match((await user(+OWNER_ID).press("report"))[1], /گزارش/);
  await u.press("search");
  u.message = { text: "کایزن" };
  assert.ok(await voiceText(u, await getUserState(env, 71), null));
  assert.ok(JSON.stringify(u.calls.at(-1)).includes("play|p1099"));
  assert.equal((await getUserState(env, 71)).current_flow, null);
  assert.ok(["voice", "copy"].includes((await u.press("related|p84"))[0]));
});
test("AI uses reviewed landmarks only and leaves account support alone", async () => {
  const { env } = await setup();
  const suggestion = await voiceAdvice(env, "برای جبران ضرر دوباره معامله می‌کنم");
  assert.equal(suggestion.mark, "00:27");
  assert.match(suggestion.row[0].text, /^🎙️ .+ · 00:27$/u);
  assert.equal(
    await voiceAdvice(env, "برای لایسنس دوره معامله گری ضرر کردم"),
    null,
  );
  assert.equal(await voiceAdvice(env, "هوا چطور است؟"), null);
});
test("analysis only sees public audio bytes and fails closed on uncertain outcomes", async (t) => {
  const { env } = await setup();
  env.GEMINI_API_KEY = "fake";
  env.BOT_TOKEN = "fake";
  let task;
  const p = post(env, 3004, "چطور با ترس از معامله روبرو میشوید؟");
  p.update.channel_post.voice.file_size = 3;
  p.api = { getFile: async () => ({ file_size: 3, file_path: "voice.ogg" }) };
  p.update[EXECUTION] = {
    waitUntil(promise) {
      task = promise;
    },
  };
  t.mock.method(globalThis, "fetch", async (url, params) => {
    if (url.startsWith("https://api.telegram.org/")) return new Response("foo");
    assert.ok(!params.body.includes("fake"));
    const text = JSON.stringify({
      title: "ترس از معامله",
      note: "ترس از ورود",
      relevant: true,
      second: 12,
    });
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });
  await collectPublic(p);
  await task;
  assert.equal(
    (await catalog(env)).find((x) => x.post === 3004).title,
    "چطور با ترس از معامله روبرو میشوید؟",
  );
  assert.ok(
    (await catalog(env)).some((x) => x.post === 3004 && x.topic === "fear"),
  );
});
test("simultaneous users: many independent favorites, stale rating callbacks and lists", async () => {
  const { user, db } = await setup();
  const users = Array.from({ length: 100 }, (_, i) => user(10000 + i));
  await Promise.all(
    users.map(async (u, i) => {
      await u.press("list|all");
      await u.press(i % 2 ? "save|p84" : "save|p912");
      await u.press(i % 4 ? "like|p84" : "dislike|p84");
      const saved = JSON.stringify(await u.press("list|saved"));
      assert.equal(saved.includes("play|p84"), Boolean(i % 2));
      assert.equal(saved.includes("play|p912"), !(i % 2));
    }),
  );
  assert.equal(db.prepare("SELECT SUM(score) s FROM psy_feedback").get().s, 0);
  assert.equal(
    db.prepare("SELECT SUM(saved) n FROM psy_feedback").get().n,
    100,
  );
});
test("bad Telegram response, duplicate callbacks and stale media must never leak hidden copies", async () => {
  const { user, env } = await setup();
  const u = user(),
    m = user(+OWNER_ID);
  u.api.copyMessage = async () => {
    throw new Error("timeout");
  };
  assert.ok(!JSON.stringify(await u.press("play|p84")).includes("https://"));
  await m.press("hide|p84");
  assert.equal(
    await voiceAdvice(env, "برای جبران ضرر دوباره معامله می‌کنم"),
    null,
  );
  const a = post(env, 3007, "صوت تازه");
  await collectPublic(a);
  await m.press("publish|p3007");
  assert.ok((await catalog(env)).some((x) => x.post === 3007));
  const edited = post(env, 3007, "صوت دیگری", "changed").update.channel_post;
  await collectPublic({
    env,
    update: { edited_channel_post: { ...edited, edit_date: 1800000000 } },
  });
  assert.ok(!(await catalog(env)).some((x) => x.post === 3007));
  assert.ok((await catalog(env, true)).some((x) => x.post === 3007));
});

test("compact library: five challenges and an archive row, no public access to manager menus", async () => {
  const { user } = await setup();
  const visitor = user(),
    owner = user(+OWNER_ID);
  function buttons(call) {
    const keys = call[2].reply_markup.inline_keyboard.flat();
    assert.ok(keys.every((k) => !("style" in k)));
    return keys.map((k) => k.callback_data);
  }
  for (const u of [visitor, owner]) {
    await voiceHome(u);
    const expected = [
      "V|list|entry",
      "V|list|recover",
      "V|list|exit",
      "V|list|follow",
      "V|list|drive",
      "V|list|saved",
      "V|list|all",
    ];
    if (u === owner) expected.push("V|admin");
    assert.deepEqual(buttons(u.calls.at(-1)), expected);
    const all = buttons(await u.press("list|all"));
    assert.deepEqual(all.slice(-3), ["V|topics", "V|search", "V|home"]);
    assert.ok(!all.some((k) => k.startsWith("V|manage|")));
    for (const legacy of ["explore", "list|picks", "list|top", "list|new"]) {
      assert.deepEqual(buttons(await u.press(legacy)), all);
    }
    assert.deepEqual(buttons(await u.press("home")), expected);
  }
  for (const data of [
    "admin",
    "list|edit",
    "list|hidden",
    "list|review",
    "report",
  ]) {
    assert.equal((await visitor.press(data))[0], "answer");
  }
  assert.ok(buttons(await owner.press("admin")).includes("V|list|edit"));
  assert.ok(
    buttons(await owner.press("list|edit")).some((k) =>
      k.startsWith("V|manage|"),
    ),
  );
  assert.ok(
    buttons(await owner.press("manage|p1252")).includes("V|publish|p1252"),
  );
});
test("grouped topics expose each recording once, including future miscellaneous recordings", async () => {
  const { env, user } = await setup();
  const u = user();
  const menu = async (key) =>
    (await u.press(key))[2].reply_markup.inline_keyboard
      .flat()
      .map((b) => b.callback_data.slice(2));
  assert.ok(!(await menu("topics")).includes("list|more"));
  await collectPublic(post(env, 3008, "یادداشتی کوتاه\n#ویس_روانشناسی"));
  const names = (await menu("topics")).filter((x) => x.startsWith("list|"));
  assert.equal(names.length, 6);
  assert.ok(names.includes("list|more"));
  const ids = [];
  for (const n of names) {
    let page = 0;
    while (true) {
      const actions = await menu(n + "|" + page);
      assert.ok(actions.includes("topics"));
      ids.push(
        ...actions.filter((v) => v.startsWith("play|")).map((v) => v.slice(5)),
      );
      if (!actions.includes(n + "|" + ++page)) break;
    }
  }
  assert.deepEqual(ids.sort(), (await catalog(env)).map((x) => x.id).sort());
  assert.ok((await menu("list|fear")).some((a) => a.startsWith("play|")));
});

test("every distinct tagged recording is reachable from a short single-column button", async () => {
  const { env, user } = await setup();
  const visitor = user();
  const items = await catalog(env);
  // Public #ویس_روانشناسی posts through channel post 1858, including two reposts.
  const posts = [
    455, 540, 576, 625, 647, 661, 674, 676, 712, 729, 757, 771, 783, 816, 832,
    859, 879, 889, 911, 1027, 1040, 1048, 1057, 1099, 1180, 1186, 1232, 1260,
    1390, 1391, 1444, 1522, 1571, 1618, 1631, 1664, 1672, 1679, 1716,
  ];
  const distinct = new Set(posts.map((id) => duplicates[id] || id));
  assert.equal(distinct.size, 37);
  for (const id of [58, 489, 684, 943, 971, 1280, 1527, 1640, 1650, 1676, 1856])
    assert.ok(
      items.some((x) => x.post === id),
      String(id),
    );
  for (const id of distinct)
    assert.ok(
      items.some((x) => x.post === id),
      String(id),
    );
  assert.ok(items.every((x) => ![1234, 1252, 515, 55, 1803].includes(x.post)));
  const seen = [];
  let action = "list|all";
  while (action) {
    const rows = (await visitor.press(action))[2].reply_markup.inline_keyboard;
    for (const row of rows.filter((r) =>
      r[0].callback_data.startsWith("V|play|"),
    )) {
      assert.equal(row.length, 1);
      const [b] = row;
      assert.equal(b.style, undefined);
      const x = items[seen.length];
      assert.equal(b.callback_data, "V|play|" + x.id);
      assert.equal(b.text, "🎙️ " + (x.buttonTitle || x.title));
      assert.ok(Array.from(b.text.slice("🎙️ ".length)).length <= 22 && !b.text.includes("…"));
      seen.push(b.text);
      const sent = await visitor.press(b.callback_data.slice(2));
      if (x.legacy) {
        assert.equal(sent[0], "voice");
        assert.equal(sent[2], "voice" + x.legacy);
      } else {
        assert.deepEqual(sent.slice(0, 4), [
          "copy",
          71,
          "@sobhanforex",
          x.post,
        ]);
      }
      checkRecordingLinks(sent.at(-1));
      assert.ok(sent.at(-1).caption.includes(x.title));
      if (x.seconds) assert.ok(sent.at(-1).caption.includes("⏱"));
    }
    action = rows
      .flat()
      .find((b) => b.text === "بعدی")
      ?.callback_data.slice(2);
  }
  assert.equal(new Set(seen).size, items.length);
  assert.equal(
    search(items, "چرا ذهنم بعد از معامله آرام نمی‌شود؟")[0].post,
    1027,
  );
  assert.equal(
    search(items, "پژوهش جوجه معامله گر").filter((x) =>
      [1679, 1716].includes(x.post),
    ).length,
    2,
  );
});
test("long incoming or custom titles stay short on buttons without losing the full title", async () => {
  const { env, user } = await setup();
  const title = "چطور بعد از یک ضرر سنگین دوباره به پلن معاملاتی خودم برگردم؟";
  await collectPublic(post(env, 3200, title + "\n#ویس_روانشناسی"));
  const item = (await catalog(env)).find((x) => x.post === 3200);
  assert.ok(item.title.length > 22);
  assert.equal(voiceLabel(item.title), "چطور بعد از یک ضرر…");
  assert.ok(Array.from(voiceLabel("🎧".repeat(50))).length <= 22);
  assert.ok(
    (await user().press("play|p3200")).at(-1).caption.includes(item.title),
  );
});

test("photo menu stays attached through all challenges and back, excludes hidden items", async () => {
  const { user, env } = await setup();
  const visitor = user();
  await voiceHome(visitor);
  const [kind, photo, options] = visitor.calls.at(-1);
  assert.equal(kind, "photo");
  assert.ok(photo.endsWith("/assets/voices/headphones-187.png"));
  const intro = options.caption.split("\n\nامروز درگیر")[0];
  assert.ok(intro.startsWith("🎧 روانشناسی معامله‌گری"));
  assert.match(intro, /ترس، طمع و فشار بعد از ضرر/);
  assert.ok(options.caption.endsWith("امروز درگیر کدوم چالشی؟"));
  assert.deepEqual(
    options.reply_markup.inline_keyboard.map((row) => row.map((b) => b.text)),
    [
      ["از ورود به معامله می‌ترسم"],
      ["می‌خوام ضررم رو جبران کنم"],
      ["زود از معامله خارج می‌شم"],
      ["به پلنم پایبند نیستم"],
      ["انگیزه‌ام رو از دست دادم"],
      ["❤️ علاقه‌مندی‌ها", "🎧 همه ویس‌ها"],
    ],
  );
  const msg = { photo: [{ file_id: "cover" }] };
  const checklist = async (action) => {
    const [kind, opts] = await visitor.press(action, msg);
    assert.equal(kind, "caption");
    assert.ok(opts.caption.startsWith(intro + "\n\n"));
    assert.equal(opts.caption.split(intro).length, 2);
    assert.ok(!opts.caption.includes("امروز درگیر"));
    return opts.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  };
  for (const [view, first] of Object.entries({
    entry: 58,
    recover: 84,
    exit: 935,
    follow: 1672,
    drive: 771,
  })) {
    const buttons = await checklist("list|" + view);
    assert.equal(buttons[0], "V|play|p" + first);
    assert.equal(buttons.filter((b) => b.startsWith("V|play|")).length, 6);
    assert.ok(buttons.includes("V|home"));
  }
  const all = await checklist("list|all");
  assert.deepEqual(all.slice(-3), ["V|topics", "V|search", "V|home"]);
  for (const action of [
    "list|all|1",
    "topics",
    "list|feelings",
    "list|saved",
    "search",
  ])
    await checklist(action);
  await visitor.press("home", msg);
  assert.deepEqual(visitor.calls.at(-1)[1], options);
  assert.equal(visitor.calls.filter(([kind]) => kind === "photo").length, 1);
  await user(+OWNER_ID).press("hide|p84");
  assert.ok(!(await checklist("list|recover")).includes("V|play|p84"));
  assert.ok(!(await catalog(env)).some((x) => x.post === 84));
});
test("channel captions, short labels, historical search, manager titles and upload fallback", async () => {
  const { user, env, db } = await setup();
  const items = await catalog(env);
  assert.equal(items.find((x) => x.post === 889).title, "مغالطه قمارباز");
  assert.equal(items.find((x) => x.post === 1099).title, "قانون کایزن");
  assert.equal(search(items, "دام ذهنی قمارباز")[0].post, 889);
  assert.equal(
    items.find((x) => x.post === 1664).buttonTitle,
    "سود خارج از پلن",
  );
  db.exec("INSERT INTO psy_choice(id,title) VALUES ('p1664','عنوان مدیر')");
  const renamed = (await catalog(env)).find((x) => x.post === 1664);
  assert.equal(renamed.title, "عنوان مدیر");
  assert.equal(renamed.buttonTitle, undefined);
  await collectPublic(
    post(env, 3201, "🔖 از پلن تخطی کردی؟ 🔖\nمتن دیگر\n#ویس_روانشناسی"),
  );
  assert.equal(
    (await catalog(env)).find((x) => x.post === 3201).title,
    "از پلن تخطی کردی؟",
  );
  const u = user();
  u.replyWithPhoto = async () => {
    throw new Error("cover unavailable");
  };
  await voiceHome(u);
  assert.equal(u.calls.at(-1)[0], "reply");
  assert.equal(u.calls.at(-1)[2].reply_markup.inline_keyboard.length, 6);
});

test("favorites replace ratings on new audio and legacy keyboards without changing old votes", async () => {
  const { env, user, db } = await setup();
  const u = user();
  const buttons = (x) =>
    x.reply_markup.inline_keyboard.map((row) => row.map((b) => b.text));
  for (const post of [84, 1027]) {
    const sent = await u.press("play|p" + post);
    assert.deepEqual(buttons(sent.at(-1)), [
      ["🤍 افزودن به علاقه‌مندی‌ها"],
      ["🎧 ویس مرتبط", "⏭ ویس بعدی"],
      ["↩️ فهرست ویس‌ها"],
    ]);
  }
  for (const action of ["like", "dislike"]) {
    const edit = await u.press(action + "|p84");
    assert.equal(edit[0], "edit");
    assert.equal(buttons(edit[1])[0][0], "🤍 افزودن به علاقه‌مندی‌ها");
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM psy_feedback").get().n, 0);
  assert.equal(
    buttons((await u.press("save|p84"))[1])[0][0],
    "❤️ حذف از علاقه‌مندی‌ها",
  );
  assert.equal(
    buttons((await u.press("unsave|p84"))[1])[0][0],
    "🤍 افزودن به علاقه‌مندی‌ها",
  );
  assert.ok(!JSON.stringify(await u.press("list|saved")).includes("ذخیره"));
  const m = user(+OWNER_ID);
  await m.press("pin|p84");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM psy_choice").get().n, 0);
  assert.ok(!JSON.stringify(await m.press("manage|p84")).includes("pin|"));
});
test("typing a search edits the same photo and leaves the intro and navigation intact", async () => {
  const { env, user } = await setup();
  const u = user();
  const msg = { message_id: 1234, photo: [{ file_id: "pic" }] };
  const [, prompt] = await u.press("search", msg);
  const intro = prompt.caption.split("موضوع یا نام ویس")[0];
  delete u.callbackQuery;
  u.message = { text: "کایزن" };
  await voiceText(u, await getUserState(env, 71), null);
  const [type, chat, message, opts] = u.calls.at(-1);
  assert.deepEqual([type, chat, message], ["result-caption", 71, 1234]);
  assert.ok(opts.caption.startsWith(intro + "نتیجه جست‌وجو"));
  assert.ok(JSON.stringify(opts).includes("V|play|p1099"));
  assert.ok(JSON.stringify(opts).includes("🎙️ قانون کایزن"));
  assert.equal(
    u.calls.filter((c) => c[0] === "photo" || c[0] === "reply").length,
    0,
  );
});

test("legacy recording 405 reloads the library file and never substitutes hidden or deleted content", async () => {
  const { db, env, user } = await setup();
  const u = user();
  const id = legacyId(405);
  const old = (await catalog(env)).find((x) => x.post === 1730);
  assert.equal(old.content_id, id);
  db.prepare("UPDATE content_library SET file_type='audio', file_id='replacement' WHERE content_id=?").run(id);
  await play(u, old);
  assert.deepEqual(u.calls.at(-1).slice(0, 3), ["audio", 71, "replacement"]);
  await legacyVoice(u, id);
  assert.equal(u.calls.at(-1)[0], "audio");
  for (const change of ["file_type='photo'", "hidden=1", "active=0, hidden=0"]) {
    db.prepare("UPDATE content_library SET " + change + " WHERE content_id=?").run(id);
    await play(u, old);
    assert.equal(u.calls.at(-1)[0], "reply");
  }
  assert.equal(u.calls.some(([m]) => m === "copy"), false);
});

test("rejected library file falls back once to its matching channel recording", async () => {
  const { db, user } = await setup();
  const u = user();
  let attempts = 0;
  u.api.sendVoice = async (_, file) => {
    attempts++;
    assert.equal(file, "voice405");
    throw { error_code: 400, description: "Bad Request: wrong file identifier/HTTP URL specified" };
  };
  const sent = await u.press("play|p1730");
  assert.deepEqual(sent.slice(0, 4), ["copy", 71, "@sobhanforex", 1730]);
  checkRecordingLinks(sent[4]);
  assert.match(sent[4].caption, /عیار یک/);
  assert.ok(JSON.stringify(sent[4].reply_markup).includes("V|save|p1730"));
  assert.equal(attempts, 1);
  assert.equal(u.calls.filter(([m]) => m === "copy").length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM content_requests WHERE content_id=?").get(legacyId(405)).n, 1);
});

test("no mirror for a hidden, restricted or ambiguously failed voice", async () => {
  const { db, user } = await setup();
  const u = user();
  for (const error of [
    new Error("timeout"),
    { error_code: 429, description: "Too many requests" },
    { error_code: 400, description: "Chat_write_forbidden" },
    { error_code: 400, description: "protected content" },
    { error_code: 403, description: "Forbidden" },
  ]) {
    u.api.sendVoice = async () => { throw error; };
    const result = await u.press("play|p1730");
    assert.equal(result[0], "reply");
    assert.ok(!JSON.stringify(result).includes("https://"));
  }
  u.api.sendVoice = async () => {
    db.exec("INSERT INTO psy_choice(id,visible) VALUES('p1730',0)");
    throw { error_code: 400, description: "FILE_REFERENCE_EXPIRED" };
  };
  const last = await u.press("play|p1730");
  assert.equal(last[0], "reply");
  assert.ok(!JSON.stringify(last).includes("https://"));
  assert.equal(u.calls.some(([m]) => m === "copy"), false);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM content_requests").get().n, 0);
});

function checkRecordingLinks({ caption, caption_entities }) {
  assert.ok(caption.length <= 1024);
  assert.equal(caption.split("\n").at(-1), "📸 اینستاگرام | ✈️ کانال تلگرام | 🌐 وب‌سایت");
  assert.deepEqual(
    caption_entities.filter(e => e.type === "custom_emoji").map(e =>
      [caption.slice(e.offset, e.offset + e.length), e.custom_emoji_id]),
    [
      ["📸", "5231051793210810793"],
      ["✈️", "5895665559558689321"],
      ["🌐", "5364078230426890290"],
    ],
  );
  assert.deepEqual(
    caption_entities.filter(e => e.type === "text_link").map(({ type, offset, length, url }) => {
      assert.equal(type, "text_link");
      return [caption.slice(offset, offset + length), url];
    }),
    [
      ["اینستاگرام", "https://instagram.com/sobhansamaddi"],
      ["کانال تلگرام", "https://t.me/sobhanforex"],
      ["وب‌سایت", "https://sobhansamadi.com/"],
    ],
  );
  assert.equal(caption.trimEnd().length, caption_entities.at(-1).offset + caption_entities.at(-1).length);
}

test("recording links stay clickable after emoji, raw title text and account changes", async () => {
  const { env, user } = await setup();
  const u = user();
  const x = (await catalog(env)).find((item) => item.post === 1856);
  await play(u, { ...x, title: "🎧 <آموزش> & " + "🎧".repeat(900) });
  const opts = u.calls.at(-1).at(-1);
  assert.ok(opts.caption.includes("🎧 <آموزش> &"));
  checkRecordingLinks(opts);
  try {
    await setLink(env, "INSTAGRAM", "https://www.instagram.com/test.academy/");
    await setLink(env, "TG_CHANNEL", "https://t.me/test_academy");
    const updated = (await u.press("play|p1730")).at(-1);
    assert.equal(updated.caption.split("\n").at(-1), "📸 اینستاگرام | ✈️ کانال تلگرام | 🌐 وب‌سایت");
    assert.equal(updated.caption_entities[1].url, "https://www.instagram.com/test.academy/");
    assert.equal(updated.caption_entities[3].url, "https://t.me/test_academy");
  } finally {
    await resetLink(env, "INSTAGRAM");
    await resetLink(env, "TG_CHANNEL");
  }
});

test("owner and member see voice privacy guidance and a public link, without media retries", async () => {
  const { user, db } = await setup();
  for (const id of [71, Number(OWNER_ID)]) {
    const u = user(id);
    u.api.sendVoice = async () => {
      throw { error_code: 400, description: "Bad Request: VOICE_MESSAGES_FORBIDDEN" };
    };
    const [type, message, keyboard] = await u.press("play|p1730");
    assert.equal(type, "reply");
    assert.match(message, /حریم خصوصی/);
    const rows = keyboard.reply_markup.inline_keyboard;
    assert.equal(rows[0][0].url, "https://t.me/sobhanforex/1730");
    assert.equal(rows[1][0].callback_data, "V|play|p1730");
    assert.ok(!u.calls.some(([m]) => m === "copy"));
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM content_requests").get().n, 0);
});

test("verify ambiguous restrictions on a private channel copy and keep hidden posts private", async () => {
  const { user, db } = await setup();
  const u = user();
  let restricted = false;
  u.api.copyMessage = async () => {
    throw { error_code: 400, description: "Bad Request: privacy restricted" };
  };
  u.api.getChat = async (id) => {
    assert.equal(id, 71);
    return { type: "private", has_restricted_voice_and_video_messages: restricted };
  };
  const failed = await u.press("play|p1679");
  assert.doesNotMatch(failed[1], /حریم خصوصی/);
  restricted = true;
  const r = await u.press("play|p1679");
  assert.match(r[1], /حریم خصوصی/);
  assert.equal(r[2].reply_markup.inline_keyboard[0][0].url, "https://t.me/sobhanforex/1679");
  u.api.copyMessage = async () => {
    db.exec("INSERT INTO psy_choice(id,visible) VALUES('p1679',0)");
    throw { error_code: 400, description: "Voice_messages_forbidden" };
  };
  assert.ok(!JSON.stringify(await u.press("play|p1679")).includes("https://"));
  u.api.copyMessage = async () => {
    throw { error_code: 429, parameters: { retry_after: 11 } };
  };
  assert.match((await u.press("play|p84"))[1], /۱۱ ثانیه/);
});

test("voice diagnostics only inspect fixed owner accounts and return aggregate counts", async (t) => {
  const { default: worker } = await import("../src/worker.js");
  const { OWNER_IDS } = await import("../src/owner.js");
  const env = { ADMIN_KEY: "test-key", BOT_TOKEN: "fake" };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(String(url).endsWith("/getChat"));
    calls.push(JSON.parse(opts.body).chat_id);
    return Response.json({ ok: true, result: {type:"private",has_restricted_voice_and_video_messages:calls.length===1} });
  });
  const check = (key, method="GET") => worker.fetch(new Request("https://test/admin/voice-status?user_id=12", {method,headers:{"x-admin-key":key}}),env);
  assert.equal((await check("bad")).status,401);
  assert.equal((await check("test-key","POST")).status,405);
  assert.equal(calls.length,0);
  assert.deepEqual(await (await check("test-key")).json(),{checked:OWNER_IDS.length,restricted:1,unavailable:0});
  assert.deepEqual(calls,OWNER_IDS);
});

test("channel post 1755 keeps the caption wording on buttons and playback while older names still work", async () => {
  const { env, user } = await setup();
  const items = await catalog(env);
  const x = items.find(item => item.post === 1755);
  assert.equal(x.title, x.original.replaceAll("🔖", "").trim());
  assert.equal(x.buttonTitle || x.title, "خودت گول نزن");
  assert.equal((await user().press("play|p1755")).at(-1).caption.split("\n")[0], "🎙 خودت گول نزن");
  for (const q of ["خودت رو گول نزن", "خودت را گول نزن", "دام خودفریبی"])
    assert.equal(search(items, q)[0].post, 1755);
});

test("forward and copy refusals show recipient steps, never suggest changing settings for protected posts", async () => {
  const { user } = await setup();
  const u = user();
  let lookups = 0;
  u.api.getChat = async () => {
    lookups++;
    return { type:"private", has_restricted_voice_and_video_messages:true };
  };
  for (const description of ["Bad Request: message can't be forwarded", "message can't be copied"]) {
    u.api.copyMessage = async () => { throw {error_code:400,description}; };
    const [,text,options] = await u.press("play|p1679");
    assert.match(text, /Always Allow/);
    assert.match(text, /پیام‌های فورواردشده/);
    assert.match(text, /SobhanSamadiAcademy_bot/);
    assert.equal(options.reply_markup.inline_keyboard[1][0].callback_data, "V|play|p1679");
  }
  u.api.copyMessage = async () => { throw {error_code:400,description:"CHAT_FORWARDS_RESTRICTED"}; };
  const failed = await u.press("play|p1679");
  assert.match(failed[1], /اجازه کپی یا فوروارد/);
  assert.doesNotMatch(JSON.stringify(failed), /Always Allow|https:/);
  assert.equal(lookups, 2);
});

test("emoji rejection keeps the three caption links without retrying a successful send", async () => {
  const { user, db } = await setup();
  const u = user();
  for (const [method, post] of [["sendVoice", 1730], ["copyMessage", 1679]]) {
    const attempts = [];
    u.api[method] = async (...args) => {
      const opts = args.at(-1);
      attempts.push(opts);
      if (opts.caption_entities.some(e => e.type === "custom_emoji"))
        throw { error_code: 400, description: "CUSTOM_EMOJI_NOT_ALLOWED" };
    };
    await u.press("play|p" + post);
    assert.equal(attempts.length, 2);
    checkRecordingLinks(attempts[0]);
    assert.deepEqual(attempts[1], {
      ...attempts[0],
      caption_entities: attempts[0].caption_entities.filter(e => e.type === "text_link"),
    });
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM content_requests").get().n, 2);
});

test("saved titles have one microphone even after a manual rename", async () => {
  const { user, db } = await setup();
  const u = user();
  await u.press("save|p1755");
  db.exec("INSERT INTO psy_choice(id,title) VALUES ('p1755','🎙 خودت گول نزن')");
  const saved = await u.press("list|saved");
  assert.ok(JSON.stringify(saved).includes('"text":"🎙️ خودت گول نزن"'));
});
