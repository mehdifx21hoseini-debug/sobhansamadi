import { scopedTurn, topicReply, allowedSource, protectProduct } from './topicSafety.js';
import {buildTurnContext} from './context.js';
import {maskFaqText} from './prompt.js';
import { tradingHelp } from "./tradingHelp.js";
import { approvedReply } from "./approvedMatch.js";
// دستیار پشتیبانی: از سوال کاربر تا پاسخ.
//
// این همان زنجیره‌ی WF-07 است، فقط بدون n8n در مسیر:
//   پایگاه دانش (D1) → بردار سوال (Gemini) → رتبه‌بندی معنایی →
//   ساخت پرامپت → پاسخ ساختاریافته (Gemini) → تصمیمِ «انسان لازم است؟»
//
// هیچ مرحله‌ای اجازه ندارد کل مسیر را بخواباند: اگر پایگاه دانش خالی باشد
// یا Gemini جواب ندهد، تابع null برمی‌گرداند و صداکننده به همان مسیر
// تیکت انسانی برمی‌گردد - یعنی بدترین حالتِ ممکن، رفتار قبلی ربات است.

import { expertHelp, formatExpertAnswer } from "./expertHelp.js";
import { loadKb } from "./kb.js";
import { rank } from "./retrieval.js";
import { embedQuestion, generateAnswer } from "./gemini.js";
import { buildSystemPrompt } from "./prompt.js";
import { getLabels } from "../content/buttonLabels.js";

// همان عددی که WF-07 داشت: دو نوبت آخر گفتگو به‌عنوان زمینه می‌رود، نه
// بیشتر - وگرنه پرامپت باد می‌کند و مدل روی سوال قدیمی قفل می‌شود.
const MAX_HISTORY_TURNS = 2;

const OFF_TOPIC_ANSWER =
  "من فقط می‌تونم درباره دوره‌ها، خدمات و اطلاعات مرتبط با آکادمی راهنمایی‌تون کنم. 😊";

export const HUMAN_FALLBACK_ANSWER =
  "سلام بزرگوار، وقتتون بخیر 🌹\nبرای راهنمایی لطفاً به پشتیبانی آکادمی پیام بدید.\n@sobhansforex";

// عیناً منطق نود Parse AI Response. مهم‌ترین قسمتش این است که «مدل گفت
// انسان لازم است» و «مدل اصلاً جوابی نداد» هر دو به ارجاع ختم می‌شوند -
// یک پاسخ خالی هرگز نباید به‌عنوان پاسخ به کاربر برود.
function decide(parsed) {
  const isOffTopic = !!parsed.is_off_topic;
  const confidence = typeof parsed.confidence === "number" ? parsed.confidence : 0;
  const aiFlaggedSensitive = !!parsed.needs_human;
  const hasAnswer = !!(parsed.answer && String(parsed.answer).trim());
  const needsHuman = aiFlaggedSensitive || (!isOffTopic && !hasAnswer);

  let reason = "";
  if (isOffTopic) reason = "off_topic";
  else if (aiFlaggedSensitive) reason = "ai_flagged_sensitive";
  else if (!hasAnswer) reason = "no_answer";

  let answer;
  if (isOffTopic) answer = OFF_TOPIC_ANSWER;
  else if (hasAnswer) answer = parsed.answer;
  else answer = HUMAN_FALLBACK_ANSWER;

  return {
    intent: parsed.intent || "unknown",
    confidence,
    isOffTopic,
    needsHuman,
    reason,
    answer,
    matchedKbIds: Array.isArray(parsed.matched_kb_ids)
      ? [...new Set(parsed.matched_kb_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [],
  };
}

// Cite only rows both retrieved for this turn and reported as used by the model.
// Read times from trusted row metadata, never from chat history or model text.
export function videoSources(result, selected) {
  if (result.needsHuman || result.isOffTopic) return "";
  const sources = new Map();
  for (const row of selected) {
    if (!result.matchedKbIds.includes(row.id)) continue;
    const match = /\[(SS|PAY)-K[0-9]{3} \| (\d\d:[0-5]\d)–\d\d:[0-5]\d\]$/.exec(row.answer);
    if (!match) continue;
    const name = match[1] === "SS" ? "SSProX V3" : "واریز و برداشت";
    if (row.category !== "ویدیو · " + name) continue;
    if (!sources.has(name)) sources.set(name, new Set());
    const times = sources.get(name);
    if (times.size < 3) times.add(match[2]);
  }
  return Array.from(sources, ([name,times]) =>
    "🎬 آموزش " + name + " · " + Array.from(times).sort().join("، ")
  ).join("\n");
}

/**
 * @returns {Promise<null|{answer, needsHuman, reason, matchedKbIds, history}>}
 *   null یعنی «دستیار در دسترس نیست» - نه اینکه سوال بی‌جواب است. صداکننده
 *   باید در آن حالت تیکت بسازد.
 */
export async function askFaq(env, { question, user, history, currentFlow, currentStep, voiceNote }) {
  const specific = topicReply(question, history);
  if (specific) return specific;
  const reviewed = tradingHelp(question,history,approvedReply(question,history) || expertHelp(question));
  if (reviewed) return reviewed;
  // Resolve simple menu requests against the current labels, even if the model is down.
  const q = String(question || "").replace(/[\s‌]+/g," ").trim();
  if (q.length < 105 && !/نرسید|پیگیری|مشکل|شکایت|خطا|ارور|نشد|نمی|دیدم|مبلغ|تراکنش|لایسنس|پشتیبانی|ندارم|ناراضی/.test(q)) {
    const route = {needsHuman:false, reason:"navigation", matchedKbIds:[], isOffTopic:false};
    if (/تقویم اقتصادی/.test(q) && /کجا|کدوم قسمت|کدام بخش|دسترسی|پیدا کنم/.test(q)) {
      const labels = await getLabels(env);
      return {...route, intent:"calendar", answer:"از منوی اصلی ربات روی «" + labels.ECON_CALENDAR + "» بزنید."};
    }
    if (/(?:وید[یئ]و|فیلم|آموزش)/.test(q) && /واریز و برداشت/.test(q) && /کجا|کدوم قسمت|کدام بخش|بفرست|پیدا کنم/.test(q))
      return {...route, intent:"deposit", answer:"برای دیدن ویدیو روی دکمهٔ «🎬 آموزش واریز و برداشت» زیر همین پیام بزنید."};
  }
  if (!env.GEMINI_API_KEY) return null;

  const kb = await loadKb(env);
  // بدون پایگاه دانش، مدل چیزی برای استناد ندارد و قانون ۲ پرامپت
  // می‌گوید حدس نزند. پس اصلاً صدایش نمی‌زنیم.
  if (kb.rows.length === 0) return null;

  // بردار سوال اختیاری است: اگر نیامد، رتبه‌بندی فقط با کلیدواژه انجام
  // می‌شود. پاسخ کمی خام‌تر است ولی پشتیبانی سرِ پا می‌ماند - و برخلاف
  // نسخه‌ی قبلی، دیگر کل پایگاه دانش به پرامپت ریخته نمی‌شود.
  const turn = scopedTurn(question,history,buildTurnContext(question,history,Date.now()));
  const query = maskFaqText(turn.retrievalQuery);
  let queryVec = null;
  try {
    queryVec = await embedQuestion(env, query);
  } catch (err) {
    console.error("بردار سوال ساخته نشد، رتبه‌بندی فقط کلیدواژه‌ای است:", err && err.message);
  }

  const selected = rank(kb, queryVec, query).filter(row => allowedSource(query,row));

  const { systemPrompt, recentHistory } = buildSystemPrompt({
    upd: {
      question,
      telegram_user_id: user.id,
      username: user.username,
      first_name: user.first_name,
      last_name: user.last_name,
      history: turn.history,
      current_flow: currentFlow,
      current_step: currentStep,
    },
    rows: selected,
    // نامِ زنده‌ی دکمه‌ها، نه پیش‌فرضِ کد: اگر مدیر دکمه‌ای را
    // عوض کرده باشد، دستیار باید همان را به کاربر بگوید.
    labels: await getLabels(env).catch(() => null),
  });

  const guidance = voiceNote ? "\nنکته تأییدشده از ویس آکادمی برای این سؤال، در صورت ارتباط استفاده کن و زمان یا لینک نساز.\n"+voiceNote : "";
  const parsed = await generateAnswer(env, systemPrompt + (turn.subjectHint ? '\nموضوع محتمل پیام قبلی کاربر ' + turn.subjectHint + ' است. در صورت ابهام سؤال کوتاه بپرس.' : '') + guidance, question);
  const result = protectProduct(query,decide(parsed));
  result.answer = formatExpertAnswer(question, result.answer);

  const updatedHistory = recentHistory
    .concat([{ q: question, a: result.answer }])
    .slice(-MAX_HISTORY_TURNS);

  const allowed = new Set(selected.map(r=>r.id));
  result.matchedKbIds=result.matchedKbIds.filter(id=>allowed.has(id));
  const sources = videoSources(result, selected.filter(row =>
    row.category === "ویدیو · SSProX V3" ? /اکسپرت|متا ?تریدر|ss ?pro|ژورنال|ریسک لاین/i.test(query)
    : /واریز|برداشت|تتر|صرافی|کیف پول/.test(query) && !/دوره|شهریه/.test(query)));
  if (sources && result.answer.length + sources.length + 2 <= 4096) {
    result.answer += "\n\n" + sources;
  }
  return { ...result, history: { ai_history: updatedHistory } };
}
