import { intro } from "./bookCampaignCopy.js";
import { readConfig } from "./channel.js";
import { previewRecipient, matchesTelegram } from "./bookPreviewFlow.js";

// Listen once during Sobhan's requested upload window. Outside that window,
// a deliberate reply to one's own recording can still select or replace it.
const start = Date.parse("2026-12-28T07:14:00Z");
const end = start + 2*60*60*1000;
const key = "private_book_recording_238";

async function recording(env) {
  const raw = await readConfig(env,key);
  if (!raw) return null;
  return JSON.parse(raw);
}

export async function recordingStatus(env) {
  const row=await recording(env);
  return row?.state || (Date.now()>=start && Date.now()<end ? "waiting" : "reply_required");
}

const sendMethods = {voice:"sendVoice",audio:"sendAudio",document:"sendDocument"};

// An admin replay may only use the already delivered recording of the verified recipient.
export async function privateReplayMedia(env,recipient) {
  const row=await recording(env);
  if (row?.state!=="sent" || row.owner!==recipient || !row.file || !Object.hasOwn(sendMethods,row.type)) return null;
  return {method:sendMethods[row.type], payload:{[row.type]:row.file,caption:intro}};
}

async function sendRecording(ctx,row,markup) {
  const opts = {caption:intro,parse_mode:"HTML",protect_content:true,reply_markup:markup};
  const method = sendMethods[row.type];
  return ctx.api[method](ctx.chat.id,row.file,opts);
}

export async function replayRecording(ctx,markup) {
  const row = await recording(ctx.env);
  if (!row || String(ctx.chat.id)!==row.owner || String(ctx.from.id)!==row.owner ||
      ctx.chat.type!=="private" || !row.file) return false;
  await sendRecording(ctx,row,markup);
  return true;
}

export async function collectRecording(ctx,next,markup,now=Date.now()) {
  const msg=ctx.message;
  if (!msg || ctx.chat?.type!=="private" || msg.business_connection_id ||
      ctx.from?.is_bot || ctx.from?.username?.toLowerCase()!=="sbhnsmdd" ||
      ctx.chat.id!==ctx.from.id) return next();
  const explicit=/^(?:پادکست|\/podcast)$/u.test((msg.text||msg.caption||"").trim());
  const source=explicit && msg.text ? msg.reply_to_message : msg;
  if (!source || source.from?.id!==ctx.from.id || source.chat?.id!==ctx.chat.id ||
      source.business_connection_id || !source.message_id) return next();
  const type=source.voice ? "voice" : source.audio ? "audio" :
    source.document?.mime_type?.startsWith("audio/") ? "document" : null;
  if (!type || !source[type].file_id) return next();
  if (!explicit && (now<start || now>=end || msg.date*1000<start ||
      (msg.reply_to_message && msg.reply_to_message.text!==intro.replace(/<\/?b>/g,"")))) return next();
  const owner=String(ctx.from.id);
  if (owner!==await previewRecipient(ctx.env)) return next();
  const old=await recording(ctx.env);
  if (old && (old.owner!==owner || old.trigger>=msg.message_id || old.state==="sending")) return;
  if (old && !explicit) return next();
  if (!await matchesTelegram(ctx.env,owner)) return;
  const row={owner,file:source[type].file_id,type,trigger:msg.message_id,state:"sending"};
  const pending=JSON.stringify(row);
  const stamp=new Date(now).toISOString();
  const claim=old ?
    await ctx.env.DB.prepare("UPDATE bot_config SET value=?, updated_at=? WHERE key=? AND value=?")
      .bind(pending,stamp,key,JSON.stringify(old)).run() :
    await ctx.env.DB.prepare("INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES (?,?,?)")
      .bind(key,pending,stamp).run();
  if (claim.meta.changes!==1) return;
  try {
    const result=await sendRecording(ctx,row,markup);
    row.state=result?.message_id && String(result.chat?.id)===owner && result.chat.type==="private" ? "sent" : "uncertain";
  } catch (err) {
    row.state=err?.error_code ? "rejected" : "uncertain";
  }
  await ctx.env.DB.prepare("UPDATE bot_config SET value=?, updated_at=? WHERE key=? AND value=?")
    .bind(JSON.stringify(row),new Date().toISOString(),key,pending).run();
  if (row.state==="rejected") {
    await ctx.reply("فایل مقدمه ثبت شد، اما پیش‌نمایش ارسال نشد. برای تلاش دوباره روی ویس خودتون ریپلای کنید و بنویسید «پادکست».",{protect_content:true});
  }
}
