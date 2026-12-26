import { followupManagers } from "../support/followup.js";
import { memberFetch } from "../channelMembership.js";
import { BOOK_AUDIO_PARTS } from "../contentMenus.js";
import { readConfig, writeConfig } from "./channel.js";
import { resolveSection } from "./sectionText.js";
import { deliverContent } from "./deliver.js";
import { getContentParts } from "./store.js";

const KEY = "private_book_preview_231";
const HANDLE = "sbhnsmdd";

// Use the verified manager record, never a request-supplied chat or a username alone.
async function previewRecipient(env) {
  const manager = (await followupManagers(env)).find(m => m.username === HANDLE);
  return manager ? String(manager.id) : null;
}

async function matchesTelegram(env, id) {
  try {
    const response = await memberFetch(env, "https://api.telegram.org/bot"+env.BOT_TOKEN+"/getChat", {
      method:"POST", headers:{"Content-Type":"application/json"},
      signal:AbortSignal.timeout(10000), body:JSON.stringify({chat_id:id})
    });
    const {ok,result} = await response.json();
    return ok && result?.type === "private" && String(result.id) === id &&
      !result.is_bot && result.username?.toLowerCase() === HANDLE;
  } catch { return false; }
}

const intro = `<b>قبل از شروع سال ۲۰۲۷، یک سؤال از شما دارم...</b>

سلام به همه عزیزانم 🌹
سبحان صمدی هستم.

بعد از نزدیک به ۹ سال معامله‌گری، معتقدم مهم‌ترین سرمایه یک معامله‌گر، خودِ اوست.

📚 قبلاً چند کتاب رو با ترجمه اختصاصی آکادمی بهتون هدیه دادم. امروز می‌خوام از بین همون کتاب‌ها، یکی رو متناسب با چالش این روزهاتون پیشنهاد کنم.

<b>اگر قرار باشه در سال جدید فقط روی یک مهارت کار کنید، کدوم رو انتخاب می‌کنید؟</b> 👇`;

const books = {
  "02": ["🧠 کنترل احساسات در معاملات", "تسلط بر بازی روانی معامله‌گری",
`دوست عزیزم،

گاهی ضرر یک معامله کوچیکه، اما عجله برای جبرانش می‌تونه نتیجه چند هفته تلاش رو از بین ببره.

کنترل ترس، طمع و میل به جبران ضرر، از مهارت‌های مهم یک معامله‌گر حرفه‌ایه.

به همین دلیل، پیشنهاد من برای شما مطالعه این کتابه.

<b>تسلط بر بازی روانی معامله‌گری</b>

موقع خوندن یا شنیدن کتاب، آخرین معامله‌ای رو به یاد بیارید که بعد از ضرر باز کردید. اون معامله طبق پلنتون بود یا برای جبران ضرر؟

با آرزوی رشد و موفقیت شما ❤️
<b>سبحان صمدی</b>`],
  "03": ["🎯 نظم و پایبندی به پلن", "انضباط شخصی برای ذهن‌های مضطرب",
`دوست عزیزم،

وقتی بازار جلوی چشمتون حرکت می‌کنه و هنوز شرایط ورود طبق پلنتون کامل نشده، صبر کردن چقدر براتون سخته؟

برای تمرین پایبندی به تصمیم‌هایی که قبل از شروع بازار گرفتید، پیشنهاد من این کتابه.

<b>انضباط شخصی برای ذهن‌های مضطرب</b>

موقع مطالعه، یکی از قوانین پلنتون رو که رعایتش براتون سخته در نظر بگیرید. معمولاً چه زمانی از اون قانون فاصله می‌گیرید؟

امیدوارم این کتاب شروع یک تغییر ارزشمند در مسیر معامله‌گری‌تون باشه. ❤️

<b>سبحان صمدی</b>`],
  "04": ["⏳ غلبه بر اهمال‌کاری", "پایان اهمال‌کاری",
`دوست عزیزم،

از شنبه شروع می‌کنم...

از ماه بعد بک‌تست می‌گیرم...

از سال جدید ژورنال می‌نویسم...

چقدر این جملات براتون آشناست؟

گاهی کاری که می‌تونه مسیر زندگی ما رو تغییر بده، همون کاریه که مدت‌هاست به فردا موکولش کردیم.

برای شما کتاب <b>پایان اهمال‌کاری</b> رو انتخاب کردم.

بیاید همین امروز با چند صفحه یا چند دقیقه از نسخه صوتی شروع کنیم. خوندن این یکی رو به فردا موکول نکنیم. ❤️

<b>سبحان صمدی</b>`],
  "01": ["📈 رسیدن به ثبات در معامله‌گری", "موفقیت در معامله‌گری",
`دوست عزیزم،

شاید بارها تجربه کرده باشید که چند روز یا چند هفته عملکرد خوبی داشتید، اما با چند تصمیم اشتباه، بخش زیادی از نتیجه تلاش‌هاتون رو از دست دادید.

ثبات در معامله‌گری از تکرار تصمیمات درست، مدیریت ریسک و پایبندی به یک مسیر مشخص شکل می‌گیره.

پیشنهاد من برای شما مطالعه کتاب <b>موفقیت در معامله‌گری</b> است.

موقع مطالعه به دو روز معاملاتی‌تون فکر کنید. یک روز که به پلنتون پایبند بودید و یک روز که ازش فاصله گرفتید. چه چیزی توی تصمیم‌هاتون فرق داشت؟ ❤️

<b>سبحان صمدی</b>`],
};

const button = (text, action, style) => ({text, callback_data:"BK29|" + action, style});
const options = rows => ({protect_content:true, reply_markup:{inline_keyboard:rows}});
const choices = titles => Object.entries(books).map(([id, book]) =>
  [button(book[titles ? 1 : 0], id, "primary")]);
const back = button("📚 مشاهده سایر کتاب‌ها", "list");

const audioButton = id => button("🎧 دریافت نسخه صوتی کامل", id+"|audio", "success");
const pdfButton = id => button("📄 دریافت نسخه PDF", id+"|pdf", "primary");
const audioTypes = ["audio","voice","document"];

async function sendFullAudio(ctx, id, start) {
  const parts = BOOK_AUDIO_PARTS[id];
  if (!parts[start]) return;
  const title = books[id][1];
  let next = start;
  try {
    const files = await getContentParts(ctx.env, "BOOK_"+id);
    const byId = new Map(files.map(row => [row.content_id, row]));
    // Follow the editorial order. In particular, INTRO must precede CH01.
    const tracks = parts.slice(start).map(([label,key]) => {
      const row = byId.get(key);
      if (!row?.file_id || !audioTypes.includes(row.file_type)) throw new Error("Missing book track");
      return {type:row.file_type, media:row.file_id, caption:title+" · "+label};
    });
    // Telegram accepts 2–10 audios or documents of one type per album.
    if (tracks.length >= 2 && tracks.length <= 10 && tracks[0].type !== "voice" &&
        tracks.every(t => t.type === tracks[0].type)) {
      try {
        await ctx.api.sendMediaGroup(ctx.chat.id, tracks, {protect_content:true});
        return;
      } catch (err) {
        // Only a definitive album rejection is safe to retry as separate files.
        if (err?.error_code !== 400) throw err;
      }
    }
    for (; next < parts.length; next++) {
      const last = next === parts.length - 1;
      const sent = await deliverContent(ctx, parts[next][1], {
        exactTypes:audioTypes,
        extra:{
          ...(last ? options([[pdfButton(id)], [back]]) : {protect_content:true}),
          disable_notification:next > start, caption:tracks[next-start].caption
        }
      });
      if (!sent) throw new Error("Track unavailable");
    }
    return;
  } catch {
    const text = next === 0 ? "ارسال نسخه صوتی کامل نشد." : "ارسال کتاب متوقف شد. می‌تونید از "+parts[next][0]+" ادامه بدید.";
    return ctx.reply(text, options([[button(next ? "ادامه ارسال" : "تلاش دوباره", id+"|resume"+next)], [back]]));
  }
}

export async function handleBookPreview(ctx, data) {
  await ctx.answerCallbackQuery().catch(()=>{});
  const msg = ctx.callbackQuery.message;
  const recipient = await previewRecipient(ctx.env);
  if (!recipient) return;
  if (String(ctx.from?.id) !== recipient || ctx.chat?.type !== "private" ||
      String(ctx.chat.id) !== recipient || String(msg?.chat?.id) !== recipient ||
      msg.business_connection_id || msg.chat.type !== "private") return;
  if (data === "BK29|list") return ctx.reply("کدوم کتاب رو دوست دارید بخونید یا بشنوید؟", options(choices(true)));
  const match = /^BK29\|(0[1-4])(?:\|(pdf|audio|resume[0-9]|track[0-9]|parts|[0-9]))?$/.exec(data);
  if (!match) return;
  const [, id, action] = match;
  const [, title, body] = books[id];
  if (!action) {
    const opts = {...options([
      [audioButton(id)], [pdfButton(id)], [back]
    ]), parse_mode:"HTML"};
    const {photo} = await resolveSection(ctx.env, "BOOK_"+id);
    if (photo) {
      try { return await ctx.replyWithPhoto(photo, {...opts, caption:body}); }
      catch { /* Keep the text and navigation available without the cover. */ }
    }
    return ctx.reply(body, opts);
  }
  // Keep previously delivered chapter menus usable. Only the old start
  // button (|0) and the new full-audio button start an entire book.
  if (action === "parts") {
    return ctx.reply(title, options([
      ...BOOK_AUDIO_PARTS[id].map(([label],i)=>[button(label,id+"|track"+i)]), [back]
    ]));
  }
  if (action === "audio" || action === "0") return sendFullAudio(ctx,id,0);
  if (action.startsWith("resume")) return sendFullAudio(ctx,id,Number(action.slice(6)));
  const pdf = action === "pdf";
  const track = pdf ? null : BOOK_AUDIO_PARTS[id][Number(action.replace("track",""))];
  if (!pdf && !track) return;
  try {
    const sent = await deliverContent(ctx, pdf ? "BOOK_"+id+"_PDF" : track[1], {
      exactTypes:pdf ? ["document"] : audioTypes,
      extra:{...options([[audioButton(id)], [back]]), caption:pdf ? title : title+" · "+track[0]}
    });
    if (sent) return;
  } catch { /* Retry only on a new tap. */ }
  return ctx.reply("فایل ارسال نشد. لطفاً دوباره امتحان کنید.", options([[button("تلاش دوباره", id+"|"+action)], [back]]));
}

export async function bookPreview(env, send) {
  const rows = (await env.DB.prepare("SELECT content_id, file_type FROM content_library WHERE active=1 AND COALESCE(hidden,0)=0 AND file_id <> '' AND content_id LIKE 'BOOK_%'").all()).results;
  const available = new Map(rows.map(r=>[r.content_id,r.file_type]));
  const ids = Object.keys(books);
  const covers = await Promise.all(ids.map(id=>resolveSection(env, "BOOK_"+id)));
  const status = {
    covers:covers.filter(s=>s.photo).length,
    pdf:ids.filter(id=>available.get("BOOK_"+id+"_PDF")==="document").length,
    audio:ids.flatMap(id=>BOOK_AUDIO_PARTS[id]).filter(([,key])=>audioTypes.includes(available.get(key))).length,
    state:await readConfig(env,KEY) || "new"
  };
  if (!send || status.state !== "new" || status.pdf !== 4 || status.audio !== 24 || !env.BOT_TOKEN) return status;
  const recipient = await previewRecipient(env);
  if (!recipient || !await matchesTelegram(env,recipient)) return {...status,state:"unverified"};
  const lock = await env.DB.prepare("INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES (?, 'pending', ?)").bind(KEY,new Date().toISOString()).run();
  if (lock.meta.changes !== 1) return {...status,state:"locked"};
  let state = "uncertain";
  try {
    const response = await memberFetch(env, "https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({chat_id:recipient, text:intro, parse_mode:"HTML", ...options(choices(false))})
    });
    const {ok,result} = await response.json();
    if (ok && result?.message_id && String(result.chat.id) === recipient && result.chat.type === "private") state = "sent";
    else if (ok === false) state = "rejected";
  } catch { /* Avoid duplicate delivery after an uncertain network response. */ }
  await writeConfig(env,KEY,state);
  return {...status,state};
}
