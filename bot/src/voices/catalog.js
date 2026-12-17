import { archive, duplicates } from "./archive.js";
import { defineSchema } from "../schemaGate.js";
import { listContentByPrefix } from "../content/store.js";

export const CHANNEL = "@sobhanforex";
export const topics = {
  fear: "😰 ترس از معامله",
  revenge: "🔄 انتقام و بیش‌معامله‌گری",
  loss: "📉 کنار آمدن با ضرر",
  emotion: "🧠 کنترل احساسات",
  discipline: "🎯 پایبندی و ثبات",
  growth: "🌱 ادامه دادن مسیر",
  confidence: "💪 اعتمادبه‌نفس",
  mindset: "💎 ذهنیت مالی",
  self: "🪞 خودشناسی",
  other: "🎧 سایر ویس‌ها",
};
const rules = [
  [
    "revenge",
    /انتقام|جبران ضرر|اور ?ترید|اوور ?ترید|over ?trad|بیش ?معامله|معاملات زیاد|نشخوار|قمارباز|جاماندن|فومو/,
  ],
  ["fear", /ترس|میترسم|می ترسم|اضطراب/],
  ["loss", /ضرر|زیان|کال مارجین|باخت/],
  ["discipline", /نظم|پلن|عادت|انضباط|ثبات|ثابت قدم|سود مستمر|کایزن/],
  ["confidence", /باور|اعتماد به نفس|اعتمادبنفس|شجاعت/],
  ["emotion", /طمع|هیجان|احساسات|استرس|آشفتگی|عصبان|خشم|سوگیری|صبوری/],
  ["self", /خودشناسی|شناخت خود|شخصیت|سبک زندگی/],
  ["mindset", /ذهنیت|ثروت/],
  ["growth", /ناامید|نا امید|جا زدن|انگیزه|رشد/],
];
export const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u064b-\u065fـ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const infer = (t) =>
  rules.find(([, r]) => r.test(norm(t)))?.[0] || "other";
export function classifyAudio(s) {
  const clean = norm(s);
  if (
    /کتاب صوتی|صوتی کتاب|کتاب ترجمه|موسیقی|موزیک|تبلیغات|لایسنس|واریز و برداشت|ثبت نام دوره|صحبت دانشجو/.test(
      clean,
    )
  )
    return "skip";
  if (/#(موقت|حذف|delete)/i.test(s)) return "hidden";
  if (
    /(?:ویس|صوت|پادکست) ?(?:روان ?شناسی|رواشناسی)|روان ?شناسی معامله/.test(
      clean,
    )
  )
    return "live";
  return "review";
}
const ddl = [
  `CREATE TABLE IF NOT EXISTS psy_source (
    post INTEGER PRIMARY KEY, uid TEXT NOT NULL, file TEXT, kind TEXT, title TEXT,
    topic TEXT, seconds INTEGER, date TEXT, revision INTEGER, status TEXT, note TEXT)`,
  "CREATE INDEX IF NOT EXISTS psy_uid ON psy_source(uid)",
  `CREATE TABLE IF NOT EXISTS psy_choice (
    id TEXT PRIMARY KEY, visible INTEGER, pin INTEGER DEFAULT 0, title TEXT, topic TEXT)`,
  `CREATE TABLE IF NOT EXISTS psy_feedback (
    user TEXT NOT NULL, id TEXT NOT NULL, saved INTEGER DEFAULT 0,
    score INTEGER DEFAULT 0, PRIMARY KEY(user,id))`,
  "CREATE INDEX IF NOT EXISTS psy_feedback_item ON psy_feedback(id)",
  `CREATE TABLE IF NOT EXISTS psy_interest (day TEXT,topic TEXT,source TEXT,hits INTEGER,
     PRIMARY KEY(day,topic,source))`,
];
export const ensure = defineSchema("psy182", ddl, async (env) => {
  await env.DB.batch(ddl.map((s) => env.DB.prepare(s)));
});
export const query = (env, s, ...a) => env.DB.prepare(s).bind(...a);
export async function rows(env, s, ...a) {
  return (await query(env, s, ...a).all()).results || [];
}
const known = new Map(archive.map((x) => [x.post, x]));
export const legacyId = (n) => "PSY_VOICE_" + String(n).padStart(9, "0");
export const contentId = (x) => x.content_id || "PSY_CHANNEL_" + x.post;
const titleOf = (t) => (t || "").split("\n")[0].trim();
export function combine(library, incoming, changes, review = false) {
  const originals = new Map(library.map((x) => [x.content_id, x]));
  const settings = new Map(changes.map((x) => [x.id, x]));
  const live = new Map(incoming.map((x) => [x.post, x]));
  const result = [];
  function add(x) {
    const choice = settings.get(x.id);
    if (x.status === "hidden") return;
    if (review === "hidden") {
      if (choice?.visible !== 0) return;
    } else if (choice?.visible === 0) return;
    if (
      review !== "hidden" &&
      Boolean(x.review && choice?.visible !== 1) !== review
    )
      return;
    result.push({
      ...x,
      title: choice?.title || x.title,
      buttonTitle: choice?.title ? undefined : x.buttonTitle,
      topic: choice?.topic || x.topic,
      pin: choice?.pin ?? +[1664, 912, 1027, 486, 540, 1099].includes(x.post),
    });
  }
  for (const entry of archive) {
    const x = { ...entry, id: "p" + entry.post };
    if (entry.legacy) {
      const key = legacyId(entry.legacy);
      const old = originals.get(key);
      // A removed or hidden recording must never reappear via its public mirror.
      originals.delete(key);
      if (!old?.file_id || old.hidden) continue;
      Object.assign(x, old);
      if (titleOf(old.title) && titleOf(old.title) !== entry.original)
        delete x.buttonTitle;
      x.title =
        titleOf(old.title) === entry.original
          ? entry.title
          : titleOf(old.title) || entry.title;
    } else if (live.has(x.post)) continue;
    add(x);
  }
  for (const old of originals.values()) {
    if (!old.file_id || old.hidden || !/^PSY_VOICE_\d+$/.test(old.content_id))
      continue;
    const title = titleOf(old.title) || "ویس روانشناسی";
    add({
      ...old,
      id: "b" + old.content_id.slice(10),
      title,
      topic: infer(title),
      date: old.updated_at || "",
    });
  }
  const seen = new Set();
  const files = new Set(library.map((x) => x.file_id));
  for (const r of incoming) {
    if (
      known.get(r.post)?.legacy ||
      duplicates[r.post] ||
      seen.has(r.uid) ||
      files.has(r.file)
    )
      continue;
    seen.add(r.uid);
    add({
      ...r,
      id: "p" + r.post,
      file_id: r.file,
      file_type: r.kind,
      review: r.status === "review",
    });
  }
  return result.sort(
    (a, b) =>
      String(b.date).localeCompare(String(a.date)) ||
      (b.post || 0) - (a.post || 0),
  );
}
export async function catalog(env, review = false) {
  await ensure(env);
  const [library, incoming, changes] = await Promise.all([
    listContentByPrefix(env, "PSY_VOICE_"),
    rows(env, "SELECT * FROM psy_source ORDER BY post"),
    rows(env, "SELECT * FROM psy_choice"),
  ]);
  return combine(library, incoming, changes, review);
}
// Aggregate topics only. No account IDs, raw questions or searches.
export async function interest(env, topic, source) {
  return query(
    env,
    `INSERT INTO psy_interest(day,topic,source,hits) VALUES(date('now','+210 minutes'),?,?,1)
    ON CONFLICT(day,topic,source) DO UPDATE SET hits=hits+1`,
    topic,
    source,
  ).run();
}
export function search(list, text) {
  const s = norm(text),
    topic = infer(s);
  if (!s) return [];
  return list
    .map((x) => {
      const t = norm(
        [
          x.title,
          x.buttonTitle,
          x.previousTitle,
          x.alias,
          x.original,
          x.note,
          topics[x.topic],
        ].join(" "),
      );
      const score =
        (t.includes(s) ? 10 : 0) +
        s.split(" ").filter((w) => w.length > 2 && t.includes(w)).length +
        (topic !== "other" && x.topic === topic ? 1 : 0);
      return { x, score };
    })
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.x);
}
