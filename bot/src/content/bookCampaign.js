import { books, encouragement, intro } from "./bookCampaignCopy.js";
import { responses, survey, question, feedbackText } from "./bookPreviewFlow.js";
import { bold, button, options, bookIds, campaignRecording, claim, finish, receipt } from "./bookCampaignStore.js";
import { getContent, getContentParts } from "./store.js";
import { resolveSection } from "./sectionText.js";
import { BOOK_AUDIO_PARTS } from "../contentMenus.js";
import { chatRestriction, voiceSteps } from "../voices/restrictions.js";
import { memberFetch } from "../channelMembership.js";

const twoDays=48*60*60*1000;
const choices=origin=>bookIds.map(id=>[button(books[id][origin==="list"?1:0],id,"open",origin,"primary")]);
const audio=(id,origin)=>[button("🎧 دریافت نسخه صوتی کامل",id,"audio",origin,"success")];
const pdf=(id,origin)=>[button("📄 دریافت نسخه PDF",id,"pdf",origin,"primary")];
const list=(id,origin)=>[button("📚 مشاهده سایر کتاب‌ها",id,"list",origin)];
const back=(id,origin)=>[button("📖 برگشت به کتاب",id,"open",origin)];
const controls=(id,origin)=>[
  origin==="audio"?pdf(id,origin):audio(id,origin),
  [button("🔔 دو روز دیگه یادآوری کن",id,"remind",origin)],list(id,origin)
];
// Carry attribution on the actual buttons. Returning to the first message
// must not move its clicks into the follow-up just because the peer is the same.
function keyboard(ctx,rows){
  if(!rows || !ctx.bookTap?.origin.startsWith("second")) return options(rows);
  return options(rows.map(row=>row.map(b=>({...b,
    callback_data:b.callback_data.replace(/\|([a-z]+)$/,"|second$1")}))));
}
const say=(ctx,text,rows)=>ctx.reply(bold(text),keyboard(ctx,rows));
const caption=(ctx,text,rows)=>({caption:bold(text),...keyboard(ctx,rows)});
const methods={audio:"sendAudio",voice:"sendVoice",document:"sendDocument"};
const self=ctx=>ctx.chat?.type==="private" && ctx.from?.id===ctx.chat.id && !ctx.from.is_bot;
const result=(state,msg,peer)=>receipt(msg,peer)?[state,msg.message_id]:["uncertain"];

async function sendIntro(ctx,peer) {
  const file=await campaignRecording(ctx.env);
  if(file) {
    try {
      const msg=await ctx.api[methods[file.type]](ctx.chat.id,file.id,caption(ctx,intro,choices("voice")));
      return result("voice",msg,peer);
    } catch(err) {
      // A rejected voice should not prevent access to the four books.
      if(await chatRestriction(ctx,err)==="voice") await say(ctx,voiceSteps).catch(()=>{});
    }
  }
  const msg=await say(ctx,intro,[...choices("fallback"),[button("🎙 تلاش دوباره برای ویس","00","retry","fallback")]]);
  return result("text_intro",msg,peer);
}

async function deliverAudio(ctx,id,peer,start) {
  const title=books[id][1], rows=controls(id,"audio");
  const files=new Map((await getContentParts(ctx.env,"BOOK_"+id)).map(f=>[f.content_id,f]));
  const parts=BOOK_AUDIO_PARTS[id];
  if(!parts[start]) return ["failed"];
  let next=start;
  try {
    const tracks=parts.slice(start).map(([label,key])=>{
      const f=files.get(key);
      if(!f?.file_id || !Object.hasOwn(methods,f.file_type)) throw Error("Missing track");
      return {type:f.file_type,media:f.file_id,caption:bold(title+" · "+label),parse_mode:"HTML"};
    });
    if(tracks.length>=2 && tracks.length<=10 && tracks[0].type!=="voice" && tracks.every(t=>t.type===tracks[0].type)){
      let album;
      try {
        album=await ctx.api.sendMediaGroup(ctx.chat.id,tracks,{protect_content:true});
      } catch(e) {
        if(e?.error_code!==400) throw e;
        album=null;
      }
      if(album!==null){
        if(!Array.isArray(album) || album.length!==tracks.length || !album.every(m=>receipt(m,peer)) ||
           new Set(album.map(m=>m.message_id)).size!==tracks.length) throw Error("Incomplete album");
        await ctx.reply(bold("🎧 "+title+"\nدوست دارید دو روز دیگه ازتون بپرسم چطور پیش رفت؟"),
          {...keyboard(ctx,rows),disable_notification:true}).catch(()=>{});
        return ["audio",album.at(-1).message_id];
      }
    }
    // A partial retry resumes only at the first part not confirmed by Telegram.
    for(const track of tracks) {
      const msg=await ctx.api[methods[track.type]](ctx.chat.id,track.media,{
        caption:track.caption,...keyboard(ctx,next===parts.length-1?rows:undefined),disable_notification:next>start
      });
      if(!receipt(msg,peer)) throw Error("Unconfirmed track");
      if(++next===parts.length) return ["audio",msg.message_id];
    }
  } catch(e) {
    const restricted=await chatRestriction(ctx,e)==="voice";
    const text=next ? "ارسال کتاب متوقف شد. می‌تونید از "+parts[next][0]+" ادامه بدید." : "ارسال نسخه صوتی کامل نشد.";
    await say(ctx,restricted?text+"\n\n"+voiceSteps:text,[
      [button(next?"ادامه ارسال":"تلاش دوباره",id,"resume"+next,"audio")],pdf(id,"audio"),list(id,"audio")
    ]).catch(()=>{});
    return [next?"partial":"failed"];
  }
}

async function respond(ctx,peer,id,action) {
  const env=ctx.env;
  if(["ready","suggest","continue","retry","again"].includes(action)) return sendIntro(ctx,peer);
  if(action==="unsure") return result("encouraged",await say(ctx,encouragement,
    [[button("دوست دارم پیشنهادت رو بدونم","00","continue","unsure","success")]]),peer);
  if(action==="list") return result("list",await say(ctx,"کدوم کتاب رو دوست دارید بخونید یا بشنوید؟",choices("list")),peer);
  const [,title,body]=books[id];
  if(action==="open"){
    const rows=[audio(id,"card"),pdf(id,"card"),list(id,"card")];
    const {photo}=await resolveSection(env,"BOOK_"+id);
    if(photo) {
      try { return result("card",await ctx.replyWithPhoto(photo,caption(ctx,body,rows)),peer); }
      catch { /* Text and buttons can still be used if a cover is unavailable. */ }
    }
    return result("card",await say(ctx,body,rows),peer);
  }
  if(action==="pdf"){
    const doc=await getContent(env,"BOOK_"+id+"_PDF");
    if(doc?.file_type==="document" && doc.file_id){
      const msg=await ctx.api.sendDocument(ctx.chat.id,doc.file_id,caption(ctx,title,controls(id,"pdf")));
      return result("pdf",msg,peer);
    }
    throw Error("Missing PDF");
  }
  if(action==="audio" || action.startsWith("resume")) return deliverAudio(ctx,id,peer,action==="audio"?0:Number(action.slice(6)));
  if(action==="remind"){
    const r=await env.DB.prepare(`INSERT INTO podcast27_due(peer,book,due,state) VALUES(?,?,?,'waiting')
      ON CONFLICT(peer,book) DO UPDATE SET due=excluded.due,state='waiting'
      WHERE podcast27_due.state NOT IN ('waiting','sending')`).bind(peer,id,Date.now()+twoDays).run();
    const text=r.meta.changes ? "برای «"+title+"» دو روز دیگه همین‌جا بهتون پیام می‌دم. 🌹" :
      "یادآوری این کتاب قبلاً ثبت شده. زمانش تغییر نکرد.";
    return result(r.meta.changes?"scheduled":"duplicate",await say(ctx,text,[[button("لغو یادآوری",id,"cancel","remind")]]),peer);
  }
  if(action==="cancel"){
    const r=await env.DB.prepare("UPDATE podcast27_due SET state='cancelled' WHERE peer=? AND book=? AND state='waiting'")
      .bind(peer,id).run();
    return result(r.meta.changes?"cancelled":"inactive",await say(ctx,r.meta.changes?
      "یادآوری این کتاب لغو شد.":"یادآوری فعالی برای این کتاب ندارید.",[back(id,"cancel")]),peer);
  }
  if(action==="note") {
    const msg=await ctx.reply(bold(question(id)),{...options(),reply_markup:{
      force_reply:true,input_field_placeholder:"یک نکته از کتاب بنویسید…"}});
    return result("prompt",msg,peer);
  }
  const rows=action==="other"?[[button("انتخاب دوباره بر اساس چالش",id,"again","other")],list(id,"other")]:
    [action==="later"?audio(id,"later"):[button("✍️ نوشتن یک نکته",id,"note",action,"primary")],back(id,action)];
  return result("feedback",await say(ctx,feedbackText(id,action),rows),peer);
}

// Only callbacks on the bot's own keyboard in the recipient's personal chat.
// A forged callback must not create a reminder, resume a later track, or affect counts.
export async function recordCampaignClick(ctx,next) {
  const q=ctx.callbackQuery, msg=q.message;
  if(!self(ctx) || !q.id || msg?.chat?.id!==ctx.chat.id || msg.chat.type!=="private" || msg.business_connection_id ||
     msg.from?.id!==ctx.me.id || !msg.reply_markup?.inline_keyboard?.flat().some(b=>b.callback_data===q.data)) return;
  const match=/^PB27\|(00|0[1-4])\|([a-z]+[0-9]?)\|([a-z]+)$/.exec(q.data);
  if(!match) return;
  const [,id,action,origin]=match;
  if(id==="00" ? !(["ready","unsure","continue","retry"].includes(action) ||
       (action==="suggest" && origin==="second")) :
    !/^(open|list|audio|pdf|resume[0-9]|remind|cancel|note|great|reading|later|other|again)$/.test(action)) return;
  const peer=String(ctx.from.id), token="tap:"+q.id;
  // Record even if membership lookup fails or the media cannot be delivered.
  if(!await claim(ctx.env,token,peer,id,action,origin)) return ctx.answerCallbackQuery().catch(()=>{});
  ctx.bookTap={peer,token,id,action,origin};
  try { return await next(); }
  finally {
    if(!ctx.bookTap.handled) await finish(ctx.env,token,"gated");
  }
}

// Respond only after the normal channel membership gate has passed.
export async function campaignClick(ctx) {
  if(!ctx.bookTap) return;
  const {peer,token,id,action}=ctx.bookTap;
  ctx.bookTap.handled=true;
  await ctx.answerCallbackQuery().catch(()=>{});
  let outcome;
  try { outcome=await respond(ctx,peer,id,action); }
  catch {
    outcome=["failed"];
    await say(ctx,"ارسال تأیید نشد. اگه پیام به دستتون نرسید، دوباره روی همون دکمه بزنید.").catch(()=>{});
  }
  await finish(ctx.env,token,...outcome);
}

// Match the precise prompt, author and Telegram message ID. Keep notes out of AI/support.
export async function campaignNote(ctx,next) {
  const msg=ctx.message, parent=msg?.reply_to_message;
  if(!parent?.text?.startsWith("📖 یک نکته از «") || !self(ctx) || msg.business_connection_id ||
     parent.from?.id!==ctx.me.id || !parent.message_id) return next();
  const id=bookIds.find(k=>parent.text===question(k));
  if(!id || !await campaignRecording(ctx.env)) return next();
  const peer=String(ctx.chat.id);
  const prompt=await ctx.env.DB.prepare(`SELECT 1 FROM podcast27_events WHERE peer=? AND mid=? AND book=? AND result='prompt'`)
    .bind(peer,parent.message_id,id).first();
  if(!prompt) return next();
  if(!msg.text?.trim()) return say(ctx,"لطفاً نکته‌تون رو به‌صورت متن بنویسید.",[[button("✍️ نوشتن یک نکته",id,"note","note")]]);
  const token="note:"+peer+":"+msg.message_id;
  if(!await claim(ctx.env,token,peer,id,"takeaway","note",msg.text.trim())) return;
  const response=await say(ctx,"ممنونم که تجربه‌تون رو نوشتید. امیدوارم این نکته موقع معامله به کارتون بیاد. ❤️",[list(id,"note")]);
  await finish(ctx.env,token,...result("thanks",response,peer));
}

// The scheduled task never sends an unsolicited follow-up. Each peer/book pair
// must opt in, can cancel, and is claimed once across overlapping cron runs.
export async function sendCampaignReminders(env,now=Date.now()){
  if(!await campaignRecording(env)) return;
  const due=await env.DB.prepare(`SELECT peer,book,due FROM podcast27_due
    WHERE state='waiting' AND due<=? ORDER BY due LIMIT 8`).bind(now).all();
  for(const {peer,book,due:at} of due.results){
    if(!bookIds.includes(book)) continue;
    const lock=await env.DB.prepare(`UPDATE podcast27_due SET state='sending'
      WHERE peer=? AND book=? AND due=? AND state='waiting'`).bind(peer,book,at).run();
    if(!lock.meta.changes) continue;
    const rows=responses.map(([action,label])=>[button(label,book,action,"survey")]);
    let state="unknown",retry=0;
    try {
      const resp=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage",{
        method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(9000),
        body:JSON.stringify({chat_id:peer,text:bold(survey(book).text),...options(rows)})
      });
      const body=await resp.json();
      if(body.ok && receipt(body.result,peer)) state="sent";
      else if(body.error_code===429 || body.membership_unavailable) {
        state="waiting";
        retry=Math.max(60,Number(body.parameters?.retry_after)||0)*1000;
      } else if(body.ok===false) state="rejected";
    } catch { /* A timeout may be a successful delivery. Never automatically duplicate it. */ }
    await env.DB.prepare("UPDATE podcast27_due SET state=?,due=? WHERE peer=? AND book=? AND state='sending'")
      .bind(state,retry?now+retry:at,peer,book).run();
    if(retry) break;
  }
}
