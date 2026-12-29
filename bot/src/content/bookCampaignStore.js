import { getBroadcast, confirmBroadcast, remaining } from "../broadcast/store.js";
import { previewRecipient, matchesTelegram } from "./bookPreviewFlow.js";
import { privateReplayMedia } from "./bookRecording.js";
import { bookPreview } from "./bookPreview.js";
import { readConfig } from "./channel.js";
import { opening, books, intro } from "./bookCampaignCopy.js";
import { dispatchWorkflow } from "../ops/dispatch.js";
import { campaignId } from "./bookReturnPolicy.js";

export { campaignId };
const recordingKey = "public_books_2027_intro";
export const bookIds = Object.keys(books);
export const plain = text => text.replace(/<\/?b>/g,"");
export const bold = text => "<b>"+plain(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")+"</b>";
export const button = (text,book,action,origin,style) => ({
  text, callback_data:["PB27",book,action,origin].join("|"),style
});
export const options = rows => ({protect_content:true,parse_mode:"HTML",
  ...(rows?.length ? {reply_markup:{inline_keyboard:rows}} : {})});
export function invitation() {
  return {text:bold(opening),...options([
    [button("آره، کاملاً آماده‌ام 😍","00","ready","start","success")],
    [button("هنوز مطمئن نیستم!","00","unsure","start")]
  ])};
}

// Created before taking the audience snapshot. No preview event is imported.
const ddl = [
  `CREATE TABLE IF NOT EXISTS podcast27_events (
    token TEXT PRIMARY KEY, peer TEXT NOT NULL, book TEXT NOT NULL, action TEXT NOT NULL,
    origin TEXT NOT NULL, at INTEGER NOT NULL, result TEXT NOT NULL DEFAULT 'pending', mid INTEGER, note TEXT)`,
  "CREATE INDEX IF NOT EXISTS podcast27_peer ON podcast27_events(peer,mid)",
  "CREATE INDEX IF NOT EXISTS podcast27_book ON podcast27_events(book,action,origin,peer)",
  `CREATE TABLE IF NOT EXISTS podcast27_due (
    peer TEXT NOT NULL, book TEXT NOT NULL, due INTEGER NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY(peer,book))`,
  "CREATE INDEX IF NOT EXISTS podcast27_schedule ON podcast27_due(state,due)"
];

export async function campaignRecording(env) {
  const raw=await readConfig(env,recordingKey);
  if(!raw) return null;
  const file=JSON.parse(raw);
  return ["voice","audio","document"].includes(file.type) && file.id ? file : null;
}

// The original private selector may later be changed. Only publish the recording
// selected for this release, with no user-supplied chat, file or message.
export async function launchBooks(env,send) {
  let job=await getBroadcast(env,campaignId);
  const state=(j,started=false)=>({status:j.status,started,delivering:j.sent>0,
    pending:remaining(j)>0,issues:!!(j.failed || j.uncertain)});
  if(job && job.status!=="draft") {
    if(send) return state(job);
    // The operational probe is public. No chat IDs, media, notes or figures.
    const events=await env.DB.prepare(`SELECT EXISTS(SELECT 1 FROM podcast27_events) AS clicks,
      EXISTS(SELECT 1 FROM podcast27_events WHERE result='voice') AS voice,
      EXISTS(SELECT 1 FROM podcast27_events WHERE result IN ('audio','pdf')) AS book`).first();
    return {...state(job),clicks:!!events.clicks,voice:!!events.voice,book:!!events.book};
  }
  const owner=await previewRecipient(env);
  if(!owner || !await matchesTelegram(env,owner)) return {status:"owner_unverified"};
  const files=await bookPreview(env,false);
  const media=await privateReplayMedia(env,owner);
  const type=media && ["voice","audio","document"].find(key=>media.payload[key]);
  if(!type || files.covers!==4 || files.pdf!==4 || files.audio!==24 ||
     [intro,...Object.values(books).map(b=>b[2])].some(t=>plain(t).length>1024)) return {status:"missing_assets"};
  const active=await env.DB.prepare("SELECT 1 FROM telegram_broadcasts WHERE status IN ('running','paused')").first();
  if(active) return {status:"busy"};
  if(!send) return {status:"ready",covers:files.covers,pdf:files.pdf,audio:files.audio};
  const payload=JSON.stringify(invitation()), now=Date.now();
  const file=JSON.stringify({type,id:media.payload[type]});
  await env.DB.batch([
    ...ddl.map(sql=>env.DB.prepare(sql)),
    env.DB.prepare("INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES(?,?,?)")
      .bind(recordingKey,file,new Date(now).toISOString()),
    env.DB.prepare(`INSERT OR IGNORE INTO telegram_broadcasts(id,owner_id,source_chat,source_message,created_at,kind,payload)
      VALUES(?,?,'',0,?,'text',?)`).bind(campaignId,owner,now,payload)
  ]);
  job=await getBroadcast(env,campaignId);
  if(job?.kind!=="text" || job.owner_id!==owner || job.payload!==payload ||
     await readConfig(env,recordingKey)!==file) return {status:"conflict"};
  const result=await confirmBroadcast(env,campaignId,owner,1);
  const status=state(result.job,result.started);
  if(result.started) status.dispatched=(await dispatchWorkflow(env,"telegram-broadcast-fast.yml")).ok;
  return status;
}

// Claim before responding. Retries of one Telegram update are not new clicks.
export async function claim(env,token,peer,book,action,origin,note=null) {
  const r=await env.DB.prepare(`INSERT OR IGNORE INTO podcast27_events
    (token,peer,book,action,origin,at,note) VALUES(?,?,?,?,?,?,?)`)
    .bind(token,peer,book,action,origin,Date.now(),note).run();
  return r.meta.changes===1;
}
export async function finish(env,token,result,mid=null) {
  await env.DB.prepare("UPDATE podcast27_events SET result=?,mid=? WHERE token=? AND result='pending'")
    .bind(result,mid,token).run();
}

export const receipt = (sent,peer) => !!sent?.message_id && sent.chat?.type==="private" && String(sent.chat.id)===peer;
