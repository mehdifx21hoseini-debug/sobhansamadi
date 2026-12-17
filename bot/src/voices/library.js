import { chatRestriction, conditionalGuide, sourceGuide, voiceGuide } from "./restrictions.js";
import { getLinks } from "../content/botLinks.js";
import { recordingLabel } from "./labels.js";
import { deliverContent } from "../content/deliver.js";
import {
  catalog,
  CHANNEL,
  contentId,
  interest,
  infer,
  norm,
  query,
  rows,
  search,
  topics,
} from "./catalog.js";
import {
  getUserState,
  setUserState,
  clearUserState,
  logContentRequest,
} from "../db.js";
import { isOwner } from "../owner.js";
import {
  editWithText,
  resolveSection,
  sendSection,
} from "../content/sectionText.js";

const pageSize = 6;
const fa = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
const time = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
const privateChat = (ctx) =>
  ctx.chat?.type === "private" && ctx.chat.id === ctx.from?.id;
const admin = (ctx) => privateChat(ctx) && isOwner(ctx);
const button = (text, action) => ({
  text,
  callback_data: "V|" + action,
});
const home = [button("↩️ فهرست ویس‌ها", "home")];
const markup = (inline_keyboard) => ({ inline_keyboard });
const viewNames = {
  all: "همه ویس‌ها",
  saved: "علاقه‌مندی‌ها",
  find: "نتیجه جست‌وجو",
  review: "نیاز به بررسی",
  hidden: "پنهان‌شده‌ها",
};
// Group the existing topics for browsing without rewriting saved categories or old keyboards.
const groups = {
  feelings: ["ترس و کنترل احساسات", ["fear", "emotion"]],
  losses: ["ضرر و معاملات انتقامی", ["loss", "revenge"]],
  plan: ["پلن و ثبات در معامله", ["discipline"]],
  motivation: ["انگیزه و اعتمادبه‌نفس", ["growth", "confidence"]],
  identity: ["خودشناسی و ذهنیت مالی", ["self", "mindset"]],
  more: ["سایر ویس‌ها", ["other"]],
};
// Curated, ordered recommendations. Resolve IDs only against the current public
// catalog so that hidden, removed and review-only audio cannot leak into a list.
const challenges = {
  entry: ["از ورود به معامله می‌ترسم", [58, 318, 1013, 971, 954, 1180]],
  recover: ["می‌خوام ضررم رو جبران کنم", [84, 1027, 889, 684, 242, 540]],
  exit: ["زود از معامله خارج می‌شم", [935, 1232, 879, 1281, 1260, 318]],
  follow: ["به پلنم پایبند نیستم", [1672, 1664, 1650, 1280, 486, 912]],
  drive: ["انگیزه‌ام رو از دست دادم", [771, 1186, 1099, 1180, 638, 1219]],
};
const names = {
  ...Object.fromEntries(
    Object.entries(challenges).map(([id, [label]]) => [id, label]),
  ),
  ...viewNames,
  ...topics,
  edit: "ویرایش ویس‌ها",
  ...Object.fromEntries(
    Object.entries(groups).map(([id, [label]]) => [id, label]),
  ),
};
const staffLists = ["review", "hidden", "edit"];
const back = (action) => [button("↩️ بازگشت", action)];
const staffBack = back("admin");
async function showTopics(ctx) {
  const available = new Set((await catalog(ctx.env)).map((x) => x.topic));
  const buttons = Object.entries(groups)
    .filter(([, [, keys]]) => keys.some((k) => available.has(k)))
    .map(([k, [label]]) => [button(label, "list|" + k)]);
  return screen(
    ctx,
    buttons.length
      ? "کدام موضوع برایت مهم‌تر است؟"
      : "هنوز ویسی در دسترس نیست.",
    [...buttons, home],
  );
}
function management(ctx) {
  return screen(ctx, "⚙️ مدیریت ویس‌ها", [
    [button("📥 صف بررسی", "list|review"), button("📊 گزارش", "report")],
    [
      button("✏️ ویرایش ویس‌ها", "list|edit"),
      button("👁 پنهان‌شده‌ها", "list|hidden"),
    ],
    [button("مدیریت فایل‌های قبلی", "legacy")],
    home,
  ]);
}
const blocked = "این گزینه در دسترس نیست.";
const homeQuestion = "امروز درگیر کدوم چالشی؟";
// Keep the section intro identical on every page. After a search or rename
// the incoming update is a text message, so use the saved menu message ID.
async function screen(ctx, detail, keyboard, menuId) {
  const keys = markup(keyboard);
  const msg = ctx.callbackQuery?.message;
  if (menuId || msg?.text || msg?.photo) {
    const { text } = await resolveSection(ctx.env, "PSY_VOICES");
    const caption = text + "\n\n" + detail;
    if (msg?.text || caption.length <= 1024) {
      try {
        if (menuId) {
          return await ctx.api.editMessageCaption(ctx.chat.id, menuId, {
            caption,
            reply_markup: keys,
          });
        }
        return await editWithText(ctx, caption, keys);
      } catch (e) {
        if (String(e?.description).includes("not modified")) return;
      }
    }
  }
  return sendSection(ctx, "PSY_VOICES", keys, { textSuffix: detail });
}
export async function voiceHome(ctx, edit = false) {
  const keyboard = Object.entries(challenges).map(([id, [label]]) => [
    button(label, "list|" + id),
  ]);
  keyboard.push([
    button("❤️ علاقه‌مندی‌ها", "list|saved"),
    button("🎧 همه ویس‌ها", "list|all"),
  ]);
  if (admin(ctx)) keyboard.push([button("⚙️ مدیریت ویس‌ها", "admin")]);
  if (!edit) {
    await logContentRequest(
      ctx.env,
      ctx.from.id,
      ctx.from.username,
      "PSY_VOICES",
    ).catch(() => {});
  } else if (ctx.callbackQuery?.message?.photo) {
    return screen(ctx, homeQuestion, keyboard);
  }
  return sendSection(ctx, "PSY_VOICES", markup(keyboard), {
    textSuffix: homeQuestion,
  });
}
async function popular(env) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const data = await rows(
    env,
    `SELECT content_id, COUNT(DISTINCT telegram_user_id) AS people,
    COUNT(*) AS hits FROM content_requests WHERE created_at>=? AND
    (content_id GLOB 'PSY_VOICE_*' OR content_id GLOB 'PSY_CHANNEL_*') GROUP BY content_id`,
    since,
  );
  return new Map(data.map((r) => [r.content_id, r]));
}
async function list(ctx, view, page, menuId) {
  if (!Object.hasOwn(names, view) || (staffLists.includes(view) && !admin(ctx)))
    return ctx.reply(blocked);
  let items = await catalog(
    ctx.env,
    view === "review" ? true : view === "hidden" ? "hidden" : false,
  );
  if (Object.hasOwn(challenges, view)) {
    const byPost = new Map(items.map((x) => [x.post, x]));
    items = challenges[view][1].map((id) => byPost.get(id)).filter(Boolean);
  }
  if (Object.hasOwn(groups, view))
    items = items.filter((x) => groups[view][1].includes(x.topic));
  if (Object.hasOwn(topics, view))
    items = items.filter((x) => x.topic === view);
  if (view === "saved") {
    const ids = new Set(
      (
        await rows(
          ctx.env,
          "SELECT id FROM psy_feedback WHERE user=? AND saved=1",
          String(ctx.from.id),
        )
      ).map((r) => r.id),
    );
    items = items.filter((x) => ids.has(x.id));
  }
  if (view === "find") {
    const state = await getUserState(ctx.env, ctx.from.id);
    const q = state?.temp_data?.psyQuery;
    const allowed = new Map(items.map((x) => [x.id, x]));
    items =
      q?.until > Date.now()
        ? q.ids.map((id) => allowed.get(id)).filter(Boolean)
        : [];
  }
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(0, parseInt(page, 10) || 0), pages - 1);
  const start = current * pageSize;
  const buttons = items.slice(start, start + pageSize).map((x) => {
    const row = [
      button(
        recordingLabel(x),
        (staffLists.includes(view) ? "manage|" : "play|") + x.id,
      ),
    ];
    return row;
  });
  const nav = [];
  if (current > 0)
    nav.push(button("قبلی", "list|" + view + "|" + (current - 1)));
  if (current + 1 < pages)
    nav.push(button("بعدی", "list|" + view + "|" + (current + 1)));
  if (nav.length) buttons.push(nav);
  if (view === "all") {
    buttons.push([
      button("🗂 موضوعات", "topics"),
      button("🔍 جست‌وجو", "search"),
    ]);
  } else if (Object.hasOwn(challenges, view)) {
    buttons.push([button("🎧 همه ویس‌ها", "list|all")]);
  }
  if (view === "find") buttons.push([button("🔍 جست‌وجوی دوباره", "search")]);
  if (staffLists.includes(view)) buttons.push(staffBack);
  else if (Object.hasOwn(groups, view) || Object.hasOwn(topics, view))
    buttons.push(back("topics"));
  else buttons.push(home);
  const empty = {
    saved: "زیر ویس دلخواهت «افزودن به علاقه‌مندی‌ها» رو بزن.",
    find: "نتیجه‌ای پیدا نشد. یک عبارت دیگر را امتحان کن.",
    review: "موردی در انتظار بررسی نیست.",
  };
  return screen(
    ctx,
    names[view] +
      "\n" +
      (items.length
        ? fa(items.length) +
          " ویس · صفحه " +
          fa(current + 1) +
          " از " +
          fa(pages)
        : empty[view] || "فعلاً ویسی در این بخش نیست."),
    buttons,
    menuId,
  );
}
async function controls(ctx, x) {
  const s = await query(
    ctx.env,
    "SELECT saved FROM psy_feedback WHERE user=? AND id=?",
    String(ctx.from.id),
    x.id,
  ).first();
  return markup([
    [
      button(
        s?.saved ? "❤️ حذف از علاقه‌مندی‌ها" : "🤍 افزودن به علاقه‌مندی‌ها",
        (s?.saved ? "unsave|" : "save|") + x.id,
      ),
    ],
    [
      button("🎧 ویس مرتبط", "related|" + x.id),
      button("⏭ ویس بعدی", "next|" + x.id),
    ],
    home,
  ]);
}
export async function legacyVoice(ctx, content) {
  await ctx.answerCallbackQuery().catch(() => {});
  return play(
    ctx,
    (await catalog(ctx.env)).find((x) => x.content_id === content),
  );
}
const recordingMethods = {
  voice: "sendVoice",
  audio: "sendAudio",
  document: "sendDocument",
};

function rejectedFile(error) {
  return (
    error?.error_code === 400 &&
    !/protect|restrict|forbidden|privacy/i.test(error.description || "") &&
    /wrong (?:remote )?file (?:identifier|id)|invalid file (?:identifier|id)|file_id_invalid|file_reference_(?:expired|invalid)|file reference (?:expired|invalid)|wrong type of (?:the )?file/i.test(
      error.description || "",
    )
  );
}

async function sendRecording(ctx, x, opts) {
  if (!x.file_id) {
    await ctx.api.copyMessage(ctx.chat.id, CHANNEL, x.post, opts);
    return true;
  }
  try {
    if (x.content_id) {
      // Use the original library delivery path, including a fresh visibility check.
      const sent = await deliverContent(ctx, x.content_id, {
        exactTypes: Object.keys(recordingMethods),
        extra: opts,
      });
      return sent > 0;
    }
    if (!Object.hasOwn(recordingMethods, x.file_type)) return false;
    await ctx.api[recordingMethods[x.file_type]](ctx.chat.id, x.file_id, opts);
    return true;
  } catch (error) {
    if (!x.post || !rejectedFile(error)) throw error;
    const current = (await catalog(ctx.env)).find((item) => item.id === x.id);
    if (!current || current.post !== x.post || current.file_id !== x.file_id)
      return false;
    console.warn("Voice file rejected", x.id, error.error_code);
    await ctx.api.copyMessage(ctx.chat.id, CHANNEL, x.post, opts);
    return true;
  }
}

function recordingCaption(x, links) {
  // Custom emoji used beside these links in the academy channel.
  const footer = [
    ["📸", "5231051793210810793", "اینستاگرام", links.INSTAGRAM],
    ["✈️", "5895665559558689321", "کانال تلگرام", links.TG_CHANNEL],
    ["🌐", "5364078230426890290", "وب‌سایت", "https://sobhansamadi.com/"],
  ];
  let caption = [
    "🎙 " + Array.from(x.title).slice(0, 300).join(""),
    topics[x.topic] + (x.seconds ? "  ·  ⏱ " + fa(time(x.seconds)) : ""),
    "سبحان صمدی",
    "",
  ].join("\n");
  // Telegram counts entity offsets in UTF-16 units, as does JS string.length.
  const caption_entities = [];
  for (const [icon, custom_emoji_id, label, url] of footer) {
    caption += caption_entities.length ? " | " : "\n";
    // A custom emoji and a text link must not overlap.
    caption_entities.push({
      type: "custom_emoji",
      offset: caption.length,
      length: icon.length,
      custom_emoji_id,
    });
    caption += icon + " ";
    caption_entities.push({
      type: "text_link",
      offset: caption.length,
      length: label.length,
      url,
    });
    caption += label;
  }
  return { caption, caption_entities };
}

async function voiceFailure(ctx, x, error) {
  const rule = await chatRestriction(ctx, error);
  const privacy = rule === "voice";
  const restricted = rule === "source" || /protect|restrict|forbidden|privacy/i.test(error?.description || "");
  const reason = privacy ? "voice-privacy" : restricted ? "restricted" :
    rejectedFile(error) ? "file" : "other";
  console.warn("Voice delivery failed", x.id, error?.error_code || "unknown", reason);
  const rows = [];
  if (x.post && (privacy || (error?.error_code === 400 && !restricted))) {
    // Re-check visibility before exposing a public link after an API call.
    const current = await catalog(ctx.env).catch(() => []);
    if (current.some(item => item.id === x.id && item.post === x.post && item.file_id === x.file_id))
      rows.push([{ text: "مشاهده در کانال", url: CHANNEL_URL + x.post }]);
  }
  const wait = Number(error?.parameters?.retry_after);
  let text = "ارسال ویس انجام نشد. کمی بعد دوباره امتحان کن.";
  if (rule === "source") {
    text = sourceGuide;
  } else if (privacy || rule === "transfer" || rule === "unverified") {
    text = privacy ? voiceGuide : conditionalGuide;
    if (rows.length) text += "\nمی‌تونی بدون تغییر تنظیمات، همین ویس رو در کانال گوش بدی.";
    rows.push([button("🔄 تلاش دوباره", "play|" + x.id)]);
  } else if (error?.error_code === 429 && Number.isSafeInteger(wait) && wait > 0) {
    text = "محدودیت موقت تلگرام. لطفاً " + fa(wait) + " ثانیه دیگه دوباره امتحان کن.";
  }
  return ctx.reply(text, { reply_markup: markup([...rows, home]) });
}

export async function play(ctx, x) {
  if (!x || !privateChat(ctx)) return ctx.reply(blocked);
  const [links, reply_markup] = await Promise.all([
    getLinks(ctx.env),
    controls(ctx, x),
  ]);
  const opts = { ...recordingCaption(x, links), reply_markup };
  try {
    const sent = await sendRecording(ctx, x, opts).catch((error) => {
      // Only a definitive emoji rejection is safe to retry. The underlying
      // Unicode icons and the three link offsets stay unchanged.
      if (![400, 403].includes(error?.error_code) ||
          !/custom[_ ]?emoji|premium[_ ]required|entity_custom_emoji_invalid/i.test(error.description || ""))
        throw error;
      return sendRecording(ctx, x, {
        ...opts,
        caption_entities: opts.caption_entities.filter(e => e.type === "text_link"),
      });
    });
    if (!sent) return ctx.reply(blocked);
  } catch (e) {
    if (e?.name === "ChannelMembershipError") throw e;
    return voiceFailure(ctx, x, e);
  }
  await logContentRequest(
    ctx.env,
    ctx.from.id,
    ctx.from.username,
    contentId(x),
  ).catch(() => {});
}
async function report(ctx) {
  const items = await catalog(ctx.env);
  const counts = await popular(ctx.env);
  const favorites = new Map(
    (
      await rows(
        ctx.env,
        "SELECT id,COUNT(*) AS saves FROM psy_feedback WHERE saved=1 GROUP BY id",
      )
    ).map((r) => [r.id, r.saves]),
  );
  const score = (x) => counts.get(contentId(x))?.people || 0;
  const ranked = items
    .filter((x) => score(x) || favorites.has(x.id))
    .sort((a, b) => score(b) - score(a));
  const groups = {};
  for (const x of ranked)
    groups[x.topic] =
      (groups[x.topic] || 0) + (counts.get(contentId(x))?.hits || 0);
  const lines = ranked.slice(0, 10).map((x) => {
    const a = counts.get(contentId(x));
    return (
      x.title +
      "\n" +
      fa(score(x)) +
      " نفر · " +
      fa(a?.hits || 0) +
      " درخواست · ❤️ " +
      fa(favorites.get(x.id) || 0)
    );
  });
  const topicsLine = Object.entries(groups)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, n]) => topics[k] + " " + fa(n))
    .join(" · ");
  const issues = await rows(
    ctx.env,
    `SELECT topic, SUM(hits) AS hits, SUM(CASE WHEN source='missing' THEN hits ELSE 0 END) AS misses FROM psy_interest
    WHERE day>=date('now','+210 minutes','-6 days') GROUP BY topic ORDER BY hits DESC`,
  );
  const requests = issues
    .slice(0, 3)
    .map((r) => topics[r.topic] + " " + fa(r.hits))
    .join(" · ");
  const missing = issues.reduce((n, r) => n + r.misses, 0);
  return screen(
    ctx,
    [
      "📊 گزارش ویس‌ها",
      requests && "سؤال و جست‌وجو در ۷ روز اخیر\n" + requests,
      missing ? "جست‌وجوی بدون نتیجه " + fa(missing) : "",
      fa(items.length) +
        " فعال · " +
        fa((await catalog(ctx.env, true)).length) +
        " منتظر بررسی",
      "درخواست‌های ۷ روز اخیر · تعداد علاقه‌مندی‌های فعلی",
      topicsLine,
      ...lines,
    ]
      .filter(Boolean)
      .join("\n\n"),
    [staffBack],
  );
}
async function lookup(ctx, id) {
  for (const scope of [false, true, "hidden"]) {
    const row = (await catalog(ctx.env, scope)).find((x) => x.id === id);
    if (row) return { ...row, scope };
  }
}
async function manage(ctx, action, id, topic, menuId) {
  if (!admin(ctx)) return ctx.reply(blocked);
  const x = await lookup(ctx, id);
  if (!x) return ctx.reply(blocked);
  if (action === "rename") return ask(ctx, "rename", id);
  if (action === "category") {
    if (!Object.hasOwn(topics, topic)) {
      return screen(ctx, "موضوع این ویس را انتخاب کنید.", [
        ...Object.entries(topics).map(([k, label]) => [
          button(label, "category|" + id + "|" + k),
        ]),
        home,
      ]);
    }
    await query(
      ctx.env,
      `INSERT INTO psy_choice(id,topic) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET topic=excluded.topic`,
      id,
      topic,
    ).run();
    x.topic = topic;
  }
  if (action === "publish" || action === "hide") {
    const show = action === "publish";
    if (show && /^بررسی صوت شماره/.test(x.title)) return ask(ctx, "rename", id);
    await query(
      ctx.env,
      `INSERT INTO psy_choice(id,visible) VALUES (?,?)
      ON CONFLICT(id) DO UPDATE SET visible=excluded.visible`,
      id,
      +show,
    ).run();
    return screen(
      ctx,
      show ? "✅ ویس به فهرست عمومی اضافه شد." : "ویس پنهان شد.",
      [
        [
          button("بررسی بعدی", "list|review"),
          button("پنهان‌شده‌ها", "list|hidden"),
        ],
        home,
      ],
    );
  }
  const keyboard = [];
  if (x.post)
    keyboard.push([{ text: "🎧 شنیدن پست اصلی", url: CHANNEL_URL + x.post }]);
  keyboard.push([
    button("✏️ عنوان", "rename|" + id),
    button("موضوع", "category|" + id),
  ]);
  if (x.scope) keyboard.push([button("✅ انتشار", "publish|" + id)]);
  if (x.scope !== "hidden") keyboard.push([button("پنهان کن", "hide|" + id)]);
  keyboard.push(
    back(
      x.scope === "hidden"
        ? "list|hidden"
        : x.scope
          ? "list|review"
          : "list|edit",
    ),
  );
  const summary = x.note ? JSON.parse(x.note) : null;
  const detail = summary
    ? "پیشنهاد خودکار · " + fa(time(summary[0])) + "\n" + summary[1]
    : "";
  return screen(
    ctx,
    [
      x.title,
      topics[x.topic],
      detail,
      x.scope === "hidden" ? "پنهان" : x.scope ? "منتظر بررسی" : "فعال",
    ].join("\n"),
    keyboard,
    menuId,
  );
}
const CHANNEL_URL = "https://t.me/sobhanforex/";
async function ask(ctx, step, id = "") {
  await setUserState(ctx.env, ctx.from.id, {
    current_flow: "voice",
    current_step: step,
    temp_data: {
      id,
      until: Date.now() + 10 * 60000,
      menuId: ctx.callbackQuery?.message?.photo
        ? ctx.callbackQuery.message.message_id
        : undefined,
    },
  });
  return screen(
    ctx,
    step === "rename"
      ? "عنوان جدید را در یک خط بنویسید."
      : "موضوع یا نام ویس را بنویس. مثلاً «ترس» یا «سود خارج از پلن».",
    [home],
  );
}
export async function voiceText(ctx, state, action) {
  if (state?.current_flow !== "voice" || !privateChat(ctx)) return false;
  await clearUserState(ctx.env, ctx.from.id);
  if (
    action ||
    state.temp_data?.until < Date.now() ||
    ctx.message.text.startsWith("/")
  )
    return false;
  const text = ctx.message.text.trim().replace(/\s+/g, " ").slice(0, 55);
  if (!text) return false;
  if (state.current_step === "rename") {
    const id = state.temp_data?.id;
    if (!admin(ctx) || !(await lookup(ctx, id))) return true;
    await query(
      ctx.env,
      `INSERT INTO psy_choice(id,title) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title`,
      id,
      text,
    ).run();
    await manage(ctx, "manage", id, undefined, state.temp_data?.menuId);
  } else {
    const ids = search(await catalog(ctx.env), text).map((x) => x.id);
    await interest(
      ctx.env,
      infer(text),
      ids.length ? "search" : "missing",
    ).catch(() => {});
    await setUserState(ctx.env, ctx.from.id, {
      temp_data: { psyQuery: { ids, until: Date.now() + 900000 } },
    });
    await list(ctx, "find", 0, state.temp_data?.menuId);
  }
  return true;
}
export async function voiceCallback(ctx) {
  const [, action, id, param] = ctx.callbackQuery.data.split("|");
  if (!privateChat(ctx)) return ctx.answerCallbackQuery({ text: blocked });
  const staff = [
    "admin",
    "manage",
    "hide",
    "publish",
    "category",
    "rename",
    "pin",
    "unpin",
    "report",
    "legacy",
  ];
  if ((staff.includes(action) || staffLists.includes(id)) && !admin(ctx))
    return ctx.answerCallbackQuery({ text: blocked });
  await ctx.answerCallbackQuery().catch(() => {});
  if (action === "home") {
    const state = await getUserState(ctx.env, ctx.from.id);
    if (state?.current_flow === "voice")
      await clearUserState(ctx.env, ctx.from.id);
    return voiceHome(ctx, true);
  }
  if (action === "topics") return showTopics(ctx);
  // Redirect stale keyboards without reactivating retired lists or pins.
  if (
    action === "explore" ||
    (action === "list" && ["picks", "top", "new"].includes(id))
  )
    return list(ctx, "all", 0);
  if (action === "pin" || action === "unpin") return manage(ctx, "manage", id);
  if (action === "admin") return management(ctx);
  if (action === "list") return list(ctx, id, param);
  if (action === "search") return ask(ctx, "search");
  if (action === "report") return report(ctx);
  if (staff.includes(action)) return manage(ctx, action, id, param);
  const items = await catalog(ctx.env);
  const x = items.find((a) => a.id === id);
  if (!x) return ctx.reply(blocked, { reply_markup: markup([home]) });
  if (action === "play") return play(ctx, x);
  if (action === "related" || action === "next") {
    const pool =
      action === "related" ? items.filter((r) => r.topic === x.topic) : items;
    if (pool.length < 2)
      return ctx.reply("در این موضوع فعلاً ویس دیگری نداریم.", {
        reply_markup: markup([home]),
      });
    return play(ctx, pool[(pool.indexOf(x) + 1) % pool.length]);
  }
  if (!["save", "unsave", "like", "dislike"].includes(action)) return;
  // Refresh controls on older voice messages without recording a rating.
  if (action === "save" || action === "unsave") {
    await query(
      ctx.env,
      `INSERT INTO psy_feedback(user,id,saved) VALUES (?,?,?)
      ON CONFLICT(user,id) DO UPDATE SET saved=excluded.saved`,
      String(ctx.from.id),
      id,
      +(action === "save"),
    ).run();
  }
  await ctx
    .editMessageReplyMarkup({ reply_markup: await controls(ctx, x) })
    .catch(() => {});
}
