import { followupManagers } from "../support/followup.js";
import { memberFetch } from "../channelMembership.js";
import { BOOK_AUDIO_PARTS } from "../contentMenus.js";
import { readConfig, writeConfig } from "./channel.js";
import { resolveSection } from "./sectionText.js";
import { deliverContent } from "./deliver.js";

const KEY = "private_book_preview_230";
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

اگر قرار بود در سال جدید فقط روی یکی از ویژگی‌های خودتون کار کنید، کدوم رو انتخاب می‌کردید؟

چند لحظه فکر کنید و گزینه‌ای رو انتخاب کنید که بیشتر از همه به رشد شما کمک می‌کنه.

🎁 برای هر انتخاب، یک هدیه اختصاصی براتون آماده کردم.`;

const books = {
  "02": ["🧠 کنترل احساسات در معاملات", "تسلط بر بازی روانی معامله‌گری",
`دوست عزیزم،

گاهی یک معامله ضررده، تنها بخش کوچکی از سرمایه ما رو تحت تأثیر قرار می‌ده، اما تصمیماتی که بعد از اون و تحت فشار احساسات می‌گیریم، می‌تونن نتیجه هفته‌ها تلاش ما رو از بین ببرن.

کنترل ترس، طمع و میل به جبران ضرر، از مهارت‌های مهم یک معامله‌گر حرفه‌ایه.

به همین دلیل، پیشنهاد من برای شما مطالعه این کتابه.

<b>تسلط بر بازی روانی معامله‌گری</b>

این کتاب با ترجمه اختصاصی آکادمی و در دو نسخه متنی و صوتی برای شما آماده شده.

هزینه تهیه و ترجمه این کتاب با من؛ سرمایه‌گذاری زمان برای مطالعه اون با شما.

با آرزوی رشد و موفقیت شما ❤️
<b>سبحان صمدی</b>`],
  "03": ["🎯 نظم و پایبندی به پلن", "انضباط شخصی برای ذهن‌های مضطرب",
`دوست عزیزم،

یکی از سخت‌ترین بخش‌های معامله‌گری، انجام دادن کاریه که می‌دونیم درسته؛ به‌خصوص زمانی که احساساتمون چیز دیگه‌ای از ما می‌خوان.

اینکه بتونیم در روزهای سخت بازار هم به قوانین خودمون پایبند بمونیم، مهارتیه که به تمرین و انضباط شخصی نیاز داره.

برای تقویت این مهارت، پیشنهاد می‌کنم مطالعه این کتاب رو شروع کنید.

<b>انضباط شخصی برای ذهن‌های مضطرب</b>

برای ترجمه و آماده‌سازی نسخه صوتی این کتاب، زمان و هزینه زیادی صرف شده و خوشحالم که می‌تونم اون رو به شما هدیه بدم.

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

این کتاب با ترجمه اختصاصی آکادمی، به‌صورت متنی و صوتی هدیه من به شماست.

فقط یک خواهش ازتون دارم؛ شروع مطالعه همین کتاب رو به فردا موکول نکنید. ❤️

<b>سبحان صمدی</b>`],
  "01": ["📈 رسیدن به ثبات در معامله‌گری", "موفقیت در معامله‌گری",
`دوست عزیزم،

شاید بارها تجربه کرده باشید که چند روز یا چند هفته عملکرد خوبی داشتید، اما با چند تصمیم اشتباه، بخش زیادی از نتیجه تلاش‌هاتون رو از دست دادید.

ثبات در معامله‌گری از تکرار تصمیمات درست، مدیریت ریسک و پایبندی به یک مسیر مشخص شکل می‌گیره.

پیشنهاد من برای شما مطالعه کتاب <b>موفقیت در معامله‌گری</b> است.

این کتاب یکی از محبوب‌ترین کتاب‌های کتابخانه آکادمیه که با ترجمه اختصاصی، به‌صورت متنی و صوتی در اختیارتون قرار گرفته.

امیدوارم وقتی مطالعه این کتاب رو به پایان رسوندید، نگاه متفاوتی به مسیر معامله‌گری خودتون داشته باشید. ❤️

<b>سبحان صمدی</b>`],
};

const button = (text, action, style) => ({text, callback_data:"BK29|" + action, style});
const options = rows => ({protect_content:true, reply_markup:{inline_keyboard:rows}});
const choices = titles => Object.entries(books).map(([id, book]) =>
  [button(book[titles ? 1 : 0], id, "primary")]);
const back = button("📚 مشاهده سایر کتاب‌ها", "list");

export async function handleBookPreview(ctx, data) {
  await ctx.answerCallbackQuery().catch(()=>{});
  const msg = ctx.callbackQuery.message;
  const recipient = await previewRecipient(ctx.env);
  if (!recipient) return;
  if (String(ctx.from?.id) !== recipient || ctx.chat?.type !== "private" ||
      String(ctx.chat.id) !== recipient || String(msg?.chat?.id) !== recipient ||
      msg.business_connection_id || msg.chat.type !== "private") return;
  if (data === "BK29|list") return ctx.reply("کدوم کتاب رو دوست دارید بخونید یا بشنوید؟", options(choices(true)));
  const match = /^BK29\|(0[1-4])(?:\|(pdf|parts|[0-9]))?$/.exec(data);
  if (!match) return;
  const [, id, action] = match;
  const [, title, body] = books[id];
  const parts = BOOK_AUDIO_PARTS[id];
  if (!action) {
    const opts = {...options([
      [button("🎧 شروع شنیدن کتاب", id+"|0", "success")],
      [button("📄 دریافت نسخه PDF", id+"|pdf", "primary")], [back]
    ]), parse_mode:"HTML"};
    const {photo} = await resolveSection(ctx.env, "BOOK_"+id);
    if (photo) {
      try { return await ctx.replyWithPhoto(photo, {...opts, caption:body}); }
      catch { /* Keep the text and navigation available without the cover. */ }
    }
    return ctx.reply(body, opts);
  }
  if (action === "parts") return ctx.reply(title, options([
    ...parts.map(([label], i) => [button(label, id+"|"+i)]), [back]
  ]));
  const pdf = action === "pdf";
  const i = Number(action);
  if (!pdf && !parts[i]) return;
  const rows = [];
  if (pdf) rows.push([button("🎧 شروع شنیدن کتاب", id+"|0", "success")]);
  else {
    if (parts[i+1]) rows.push([button("▶️ بخش بعدی", id+"|"+(i+1), "success")]);
    if (parts.length > 1) rows.push([button("🎧 فهرست بخش‌ها", id+"|parts")]);
    rows.push([button("📄 دریافت نسخه PDF", id+"|pdf")]);
  }
  rows.push([back]);
  try {
    const sent = await deliverContent(ctx, pdf ? "BOOK_"+id+"_PDF" : parts[i][1], {
      exactTypes:pdf ? ["document"] : ["audio","voice","document"],
      extra:{...options(rows), caption:pdf ? title : title+" · "+parts[i][0]}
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
    audio:ids.flatMap(id=>BOOK_AUDIO_PARTS[id]).filter(([,key])=>["audio","voice","document"].includes(available.get(key))).length,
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
