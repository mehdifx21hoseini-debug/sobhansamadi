import { returnId, returnInvitation, originalReturnInvitation } from "./bookReturnPolicy.js";
import { collectRecording, recordingStatus, replayRecording, privateReplayMedia } from "./bookRecording.js";
import { opening, encouragement, intro, previousIntro, books } from "./bookCampaignCopy.js";
import {
  button, options, previewRecipient, matchesTelegram, recordPreview, previewActions,
  handlePreviewAction, previewReport
} from "./bookPreviewFlow.js";
import { memberFetch } from "../channelMembership.js";
import { BOOK_AUDIO_PARTS } from "../contentMenus.js";
import { readConfig, writeConfig } from "./channel.js";
import { resolveSection } from "./sectionText.js";
import { deliverContent } from "./deliver.js";
import { getContentParts } from "./store.js";

const KEY = "private_book_preview_237";
const openingOptions = () => ({
  parse_mode:"HTML",
  ...options([
    [button("آره، کاملاً آماده‌ام 😍","ready","success")],
    [button("هنوز مطمئن نیستم!","unsure")]
  ])
});
const choices = titles => Object.entries(books).map(([id, book]) =>
  [button(book[titles ? 1 : 0], id, "primary")]);
export function bookRecording(ctx,next) {
  if (!ctx.message || (!ctx.message.voice && !ctx.message.audio && !ctx.message.document && !ctx.message.reply_to_message)) return next();
  return collectRecording(ctx,next,options(choices(false)).reply_markup);
}
const back = button("📚 مشاهده سایر کتاب‌ها", "list");

const audioButton = id => button("🎧 دریافت نسخه صوتی کامل", id+"|audio", "success");
const pdfButton = id => button("📄 دریافت نسخه PDF", id+"|pdf", "primary");
const audioTypes = ["audio","voice","document"];

async function sendFullAudio(ctx, id, start) {
  const parts = BOOK_AUDIO_PARTS[id];
  if (!parts[start]) return;
  const title = books[id][1];
  const endButtons = options([[pdfButton(id)],...previewActions(id),[back]]);
  if (!start) await recordPreview(ctx.env,id,"audioTap");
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
        await recordPreview(ctx.env,id,"audio");
        // Albums cannot carry inline keyboards. Keep this independent from
        // media delivery, including in case Telegram rejects the controls.
        return ctx.reply("🎧 "+title+"\nدوست دارید دو روز دیگه ازتون بپرسم چطور پیش رفت؟",{
          ...endButtons, disable_notification:true
        }).catch(()=>{});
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
          ...(last ? endButtons : {protect_content:true}),
          disable_notification:next > start, caption:tracks[next-start].caption
        }
      });
      if (!sent) throw new Error("Track unavailable");
    }
    await recordPreview(ctx.env,id,"audio");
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
  if (data === "BK29|stats") return previewReport(ctx);
  if (data === "BK29|start") return ctx.reply(opening,openingOptions());
  if (data === "BK29|unsure") {
    await recordPreview(ctx.env,"opening","unsure");
    return ctx.reply(encouragement,options([[button("دوست دارم پیشنهادت رو بدونم","continue","success")]]));
  }
  if (data === "BK29|ready" || data === "BK29|continue" || data === "BK29|retry") {
    // The original preview stored only a sent flag. Telegram supplies its
    // exact message ID on the owner's tap. Never infer it from another chat.
    if(data==="BK29|ready" && msg.from?.id===ctx.me?.id && msg.message_id>0 &&
       msg.text===originalReturnInvitation().text.slice(3,-4) &&
       msg.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data===data) {
      const {text,parse_mode,reply_markup}=returnInvitation();
      reply_markup.inline_keyboard[0][0].callback_data=data;
      await ctx.editMessageText(text,{parse_mode,reply_markup}).catch(()=>{});
    }
    await recordPreview(ctx.env,"opening",data.slice(5));
    try {
      if (await replayRecording(ctx,options(choices(false)).reply_markup)) return;
    } catch { /* Do not retry an uncertain voice delivery automatically. */ }
    return ctx.reply("ارسال ویس تأیید نشد. اگه به دستت نرسید، دوباره امتحان کن.",
      options([[button("تلاش دوباره","retry")]]));
  }
  if (data === "BK29|prior" || data === "BK29|again") {
    if (data==="BK29|again" && await replayRecording(ctx,options(choices(false)).reply_markup)) return;
    return ctx.reply(data==="BK29|prior" ? previousIntro : intro, {...options(choices(false)), parse_mode:"HTML"});
  }
  if (data === "BK29|list") {
    await recordPreview(ctx.env,"menu","list");
    return ctx.reply("کدوم کتاب رو دوست دارید بخونید یا بشنوید؟", options(choices(true)));
  }
  const flow = /^BK29\|(0[1-4])\|(remind|cancel|demo|great|reading|later|other|note)$/.exec(data);
  if (flow) return handlePreviewAction(ctx,flow[1],flow[2]);
  const match = /^BK29\|(0[1-4])(?:\|(pdf|audio|resume[0-9]|track[0-9]|parts|[0-9]))?$/.exec(data);
  if (!match) return;
  const [, id, action] = match;
  const [, title, body] = books[id];
  if (!action) {
    await recordPreview(ctx.env,id,"open");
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
  if (pdf) await recordPreview(ctx.env,id,"pdfTap");
  try {
    const sent = await deliverContent(ctx, pdf ? "BOOK_"+id+"_PDF" : track[1], {
      exactTypes:pdf ? ["document"] : audioTypes,
      extra:{...options([[audioButton(id)], ...(pdf ? previewActions(id) : []), [back]]), caption:pdf ? title : title+" · "+track[0]}
    });
    if (sent) {
      if (pdf) await recordPreview(ctx.env,id,"pdf");
      return;
    }
  } catch { /* Retry only on a new tap. */ }
  return ctx.reply("فایل ارسال نشد. لطفاً دوباره امتحان کنید.", options([[button("تلاش دوباره", id+"|"+action)], [back]]));
}

export async function bookPreview(env, send, replayId = null, stage = null) {
  if (replayId !== null && !/^[a-f0-9]{32}$/.test(replayId)) return {state:"invalid"};
  const ownerCopy = stage === "return" && replayId === null;
  if (!ownerCopy && stage !== null && (stage !== "start" || !replayId)) return {state:"invalid"};
  const fromStart = stage === "start";
  const receiptKey = ownerCopy ? "private_book_return:"+returnId : fromStart ? "private_book_start:"+replayId : replayId ? "private_book_replay:"+replayId : KEY;
  const rows = (await env.DB.prepare("SELECT content_id, file_type FROM content_library WHERE active=1 AND COALESCE(hidden,0)=0 AND file_id <> '' AND content_id LIKE 'BOOK_%'").all()).results;
  const available = new Map(rows.map(r=>[r.content_id,r.file_type]));
  const ids = Object.keys(books);
  const covers = await Promise.all(ids.map(id=>resolveSection(env, "BOOK_"+id)));
  const status = {
    ...(fromStart || ownerCopy ? {stage} : {}),
    recording:await recordingStatus(env),
    covers:covers.filter(s=>s.photo).length,
    pdf:ids.filter(id=>available.get("BOOK_"+id+"_PDF")==="document").length,
    audio:ids.flatMap(id=>BOOK_AUDIO_PARTS[id]).filter(([,key])=>audioTypes.includes(available.get(key))).length,
    state:await readConfig(env,receiptKey) || "new"
  };
  if (!send || status.state !== "new" || status.pdf !== 4 || status.audio !== 24 || !env.BOT_TOKEN) return status;
  const recipient = await previewRecipient(env);
  if (!recipient || !await matchesTelegram(env,recipient)) return {...status,state:"unverified"};
  if (ownerCopy) {
    // One private copy only if the verified owner was left out of the actual queue.
    const permitted = await env.DB.prepare(`SELECT 1 FROM telegram_broadcasts j
      WHERE j.id=? AND j.owner_id=? AND j.status IN ('running','completed')
        AND NOT EXISTS(SELECT 1 FROM telegram_broadcast_chunks c, json_each(c.payload) r
          WHERE c.broadcast_id=j.id AND CAST(json_extract(r.value,'$.chat_id') AS TEXT)=j.owner_id)`)
      .bind(returnId,recipient).first();
    if (!permitted) return {...status,state:"excluded"};
  }
  const media = replayId || ownerCopy ? await privateReplayMedia(env,recipient) : {method:"sendMessage",payload:{text:intro}};
  if (!media || (fromStart && status.covers !== 4)) return {...status,state:"unavailable"};
  // The initial send contains only the invitation. Both choices are handled in the private chat.
  const method = fromStart || ownerCopy ? "sendMessage" : media.method;
  const payload = ownerCopy ? returnInvitation() : fromStart ? {text:opening,...openingOptions()} :
    {...media.payload, parse_mode:"HTML", ...options(choices(false))};
  // Same label and recording, with private preview callbacks kept out of public metrics.
  if (ownerCopy) payload.reply_markup.inline_keyboard[0][0].callback_data = "BK29|ready";
  const lock = await env.DB.prepare("INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES (?, 'pending', ?)").bind(receiptKey,new Date().toISOString()).run();
  if (lock.meta.changes !== 1) return {...status,state:"locked"};
  let state = "uncertain";
  try {
    const response = await memberFetch(env, "https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({chat_id:recipient,...payload})
    });
    const {ok,result} = await response.json();
    if (ok && result?.message_id && String(result.chat.id) === recipient && result.chat.type === "private") state = "sent";
    else if (ok === false) state = "rejected";
  } catch { /* Avoid duplicate delivery after an uncertain network response. */ }
  await writeConfig(env,receiptKey,state);
  return {...status,state};
}
