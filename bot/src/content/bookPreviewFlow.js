import { books, prompts } from "./bookCampaignCopy.js";
import { followupManagers } from "../support/followup.js";
import { memberFetch } from "../channelMembership.js";
import { readConfig, writeConfig } from "./channel.js";

const HANDLE = "sbhnsmdd";

// Use the verified manager record, never a request-supplied chat or a username alone.
export async function previewRecipient(env) {
  const manager = (await followupManagers(env)).find(m => m.username === HANDLE);
  return manager ? String(manager.id) : null;
}

export async function matchesTelegram(env, id) {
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

export const button = (text, action, style) => ({text, callback_data:"BK29|" + action, style});
export const options = rows => ({protect_content:true, reply_markup:{inline_keyboard:rows}});

// Bounded to one tester and four books. No public audience, content counters,
// support tickets or outbound campaign queue are involved.
const prefix = "book_test_232:";
const reminderKey = id => prefix + "due:" + id;
const eventKey = (id, event) => prefix + id + ":" + event;
const delay = 48 * 60 * 60 * 1000;
const ids = Object.keys(books);

export async function recordPreview(env,id,event) {
  try {
    await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES (?,'1',?)
      ON CONFLICT(key) DO UPDATE SET value=CAST(bot_config.value AS INTEGER)+1,
      updated_at=excluded.updated_at`).bind(eventKey(id,event),new Date().toISOString()).run();
  } catch { /* A counter failure should never cause another file delivery. */ }
}

export function previewActions(id) {
  return [
    [button("🔔 دو روز دیگه یادآوری کن",id+"|remind")],
    [button("🧪 تست فوری پیگیری",id+"|demo"), button("📊 آمار تست","stats")]
  ];
}

export const responses = [
  ["great","😍 شروع کردم، خیلی خوب بود"],
  ["reading","📖 هنوز دارم مطالعه می‌کنم"],
  ["later","⏳ هنوز فرصت نکردم"],
  ["other","🤔 مناسب من نبود"]
];
const otherBooks = [button("📚 انتخاب کتاب دیگه","list")];
const again = id => [button("📖 برگشت به کتاب",id)];
export function survey(id) {
  return {
    text:`سلام دوست عزیزم 🌹

دو روز پیش کتاب «${books[id][1]}» رو انتخاب کردید.
فرصت کردید خوندن یا شنیدنش رو شروع کنید؟`,
    ...options(responses.map(([code,label])=>[button(label,id+"|"+code)]))
  };
}

async function subscribe(ctx,id) {
  const now=Date.now();
  const job=JSON.stringify({to:String(ctx.from.id),due:now+delay});
  const result=await ctx.env.DB.prepare(`INSERT OR IGNORE INTO bot_config(key,value,updated_at)
    VALUES (?,?,?)`).bind(reminderKey(id),job,new Date(now).toISOString()).run();
  const text=result.meta.changes ?
    `برای «${books[id][1]}» دو روز دیگه همین‌جا بهتون پیام می‌دم. 🌹` :
    "یادآوری این کتاب قبلاً ثبت شده. زمانش تغییر نکرد.";
  return ctx.reply(text,options([[button("لغو یادآوری",id+"|cancel")],
    [button("🧪 تست فوری پیگیری",id+"|demo")]]));
}

// Called by the existing five-minute timer. Claim with compare-and-delete
// before sending, so cancellation, concurrent workers and stale data fail closed.
export async function sendBookReminders(env,now=Date.now()) {
  const {results}=await env.DB.prepare("SELECT key,value FROM bot_config WHERE key IN (?,?,?,?)")
    .bind(...ids.map(reminderKey)).all();
  for (const row of results || []) {
    const id=ids.find(i=>reminderKey(i)===row.key);
    if (!id) continue;
    let job;
    try {job=JSON.parse(row.value);} catch {continue;}
    if (!Number.isSafeInteger(job?.due) || job.due>now) continue;
    const recipient=await previewRecipient(env);
    if (!recipient || recipient!==job.to || !await matchesTelegram(env,recipient)) continue;
    const claim=await env.DB.prepare("DELETE FROM bot_config WHERE key=? AND value=?")
      .bind(row.key,row.value).run();
    if (claim.meta.changes!==1) continue;
    let sent=false;
    try {
      const response=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage",{
        method:"POST",headers:{"Content-Type":"application/json"},
        signal:AbortSignal.timeout(10000),
        body:JSON.stringify({chat_id:recipient,...survey(id)})
      });
      const {ok,result}=await response.json();
      sent=ok && result?.message_id && result.chat?.type==="private" && String(result.chat.id)===recipient;
    } catch { /* An ambiguous Telegram receipt is never blindly retried. */ }
    await recordPreview(env,id,sent?"reminded":"unconfirmed");
  }
}

export const question = id => `📖 یک نکته از «${books[id][1]}»

اگر بخواید فقط یک نکته از این کتاب رو در معاملاتتون اجرا کنید، اون نکته چیه؟

${prompts[id]}

خوشحال می‌شم همین‌جا در پاسخ به این پیام برام بنویسید. ❤️`;

export async function handlePreviewAction(ctx,id,action) {
  const env=ctx.env;
  if (action==="remind") return subscribe(ctx,id);
  if (action==="cancel") {
    const result=await env.DB.prepare("DELETE FROM bot_config WHERE key=?").bind(reminderKey(id)).run();
    return ctx.reply(result.meta.changes?"یادآوری این کتاب لغو شد.":"یادآوری فعالی برای این کتاب ندارید.",options([again(id)]));
  }
  if (action==="demo") {
    const {text,...opts}=survey(id);
    await recordPreview(env,id,"demo");
    return ctx.reply("🧪 پیش‌نمایش پیام ۴۸ ساعت بعد\n\n"+text,opts);
  }
  if (action==="note") {
    return ctx.reply(question(id),{protect_content:true,
      reply_markup:{force_reply:true,input_field_placeholder:"یک نکته از کتاب بنویسید…"}});
  }
  if (!responses.some(([code])=>code===action)) return;
  await recordPreview(env,id,action);
  const text=feedbackText(id,action);
  if (action==="other") return ctx.reply(text,options([[button("انتخاب دوباره بر اساس چالش","again")],otherBooks]));
  if (action==="later") return ctx.reply(text,options([[button("🎧 دریافت نسخه صوتی کامل",id+"|audio","success")],again(id)]));
  return ctx.reply(text,options([[button("✍️ نوشتن یک نکته",id+"|note","primary")],again(id)]));
}

export function feedbackText(id,action) {
  if (action==="other") return "ممنونم که صادقانه گفتید. 🌹 این بار از بین چهار چالش، موردی رو انتخاب کنید که بیشتر درگیرش هستید.";
  if (action==="later") return "اشکالی نداره، گاهی شروع کردن سخت‌ترین بخش کاره. چند دقیقه اول «"+books[id][1]+"» رو امروز گوش بدید و ببینید به دلتون می‌شینه یا نه.";
  const text=action==="great" ? "چقدر خوشحالم که شروع کردید! ❤️" :
    "چه خوب که دارید ادامه می‌دید. هر جا نکته‌ای به کارتون اومد، همون‌جا یادداشتش کنید. 🌱";
  return text+"\n\nدوست دارم بدونم کدوم نکته رو می‌خواید در معاملاتتون اجرا کنید.";
}

// Only a direct reply to our exact prompt is feedback. Do not capture the
// user's next unrelated message or send a takeaway to support/AI.
export async function bookNote(ctx,next) {
  const msg=ctx.message;
  const parent=msg?.reply_to_message;
  if (!parent?.text?.startsWith("📖 یک نکته از «") || parent.from?.id!==ctx.me.id ||
      ctx.chat?.type!=="private" || msg.business_connection_id) return next();
  const id=ids.find(i=>parent.text===question(i));
  if (!id) return next();
  const recipient=await previewRecipient(ctx.env);
  if (!recipient || String(ctx.from?.id)!==recipient || String(ctx.chat.id)!==recipient) return;
  if (!msg.text?.trim()) return ctx.reply("لطفاً نکته‌تون رو به‌صورت متن بنویسید.",options([[button("✍️ نوشتن یک نکته",id+"|note")]]));
  await writeConfig(ctx.env,eventKey(id,"takeaway"),msg.text.trim());
  await recordPreview(ctx.env,id,"notes");
  return ctx.reply("ممنونم که تجربه‌تون رو نوشتید. امیدوارم این نکته موقع معامله به کارتون بیاد. ❤️",
    options([otherBooks,[button("📊 آمار تست","stats")]]));
}

export async function previewReport(ctx) {
  const {results}=await ctx.env.DB.prepare("SELECT key,value FROM bot_config WHERE key GLOB ?")
    .bind(prefix+"*").all();
  const values=new Map(results.map(r=>[r.key,r.value]));
  const n=(id,event)=>Number(values.get(eventKey(id,event)) || 0);
  const total=event=>ids.reduce((a,id)=>a+n(id,event),0);
  const lines=ids.map(id=>`📚 ${books[id][1]}
انتخاب ${n(id,"open")} · صوت کامل ${n(id,"audio")} · PDF ${n(id,"pdf")}`);
  const text=`📊 آمار تست خصوصی شما
این اعداد تعداد دفعات رو نشون می‌دن. میزان مطالعه یا تعداد مخاطب نیستن.

آماده‌ام ${n("opening","ready")} · مطمئن نیستم ${n("opening","unsure")} · ادامه بعد از تردید ${n("opening","continue")}

${lines.join("\n\n")}

درخواست صوت / PDF  ${total("audioTap")} / ${total("pdfTap")}
دفعات برگشت به فهرست  ${n("menu","list")}
یادآوری فعال  ${ids.filter(id=>values.has(reminderKey(id))).length}
پیگیری ارسال‌شده / تأییدنشده  ${total("reminded")} / ${total("unconfirmed")}
تست فوری  ${total("demo")}
${responses.map(([code,label])=>label+"  "+total(code)).join("\n")}
نکته‌های ثبت‌شده  ${total("notes")}`;
  return ctx.reply(text.replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]),options([
    [button("🔄 شروع از اول","start")],
    [button("متن قبلی","prior"),button("متن جدید","again")],otherBooks]));
}
