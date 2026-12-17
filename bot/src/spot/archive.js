import { sources, loadSource, siteLink } from "./library.js";
import { reviewedSample } from "./samples.js";
import { defineSchema } from "../schemaGate.js";
import { classify, sourceUrl, visuals } from "./guide.js";

// Pin both ends independently of the public membership channel and content settings.
const archive = "-1003927858965";
const source = "-1001685729859";
const handle = "spotplayeruserguide";
const samples = [120, 188, 189]; // SSL image, AnyDesk explanation, corresponding video.
const ddl = `CREATE TABLE IF NOT EXISTS spot_archive (
  source_post INTEGER PRIMARY KEY, archive_post INTEGER UNIQUE, revision INTEGER,
  kind TEXT, file_id TEXT, body TEXT, topic TEXT, platform TEXT, album TEXT,
  state TEXT NOT NULL DEFAULT 'ready'
)`;
const ensure = defineSchema("spot_archive", ddl, env => env.DB.prepare(ddl).run());
const sameChannel = (chat, id) => chat?.type === "channel" && String(chat.id) === id;
const privateArchive = chat => sameChannel(chat, archive) && !chat.username &&
  !chat.active_usernames?.length && !chat.linked_chat_id;
const valid = n => Number.isSafeInteger(n) && n > 0;
const originOf = post => post.forward_origin ||
  (post.forward_from_chat && {type:"channel", chat:post.forward_from_chat, message_id:post.forward_from_message_id});

export async function collectSpot(env, post) {
  if (!sameChannel(post?.chat, archive)) return false;
  const origin = originOf(post);
  if (origin?.type !== "channel" || !sameChannel(origin.chat, source)) return false;
  // Recognised forwards are consumed even when not indexable. No legacy ingest.
  const id = origin.message_id;
  if (!valid(id) || !valid(post.message_id) || !privateArchive(post.chat) || post.has_protected_content) return true;
  return indexPost(env,post,id);
}

// Only called for verified channel forwards or receipts from our pinned upload.
async function indexPost(env,post,id,verified) {
  const kind = post.video ? "video" : post.photo?.length ? "photo" :
    post.document ? "document" : post.audio ? "audio" : post.voice ? "voice" : "text";
  const media = kind === "photo" ? post.photo.at(-1) : post[kind];
  const body = verified?.body || (post.text || post.caption || "").slice(0, 4096);
  if (!body && !media?.file_id) return true;
  const {topic,platform} = classify(id,body);
  await ensure(env);
  await env.DB.prepare(`INSERT INTO spot_archive
    (source_post,archive_post,revision,kind,file_id,body,topic,platform,album,state)
    VALUES (?,?,?,?,?,?,?,?,?,'ready')
    ON CONFLICT(source_post) DO UPDATE SET
      archive_post=excluded.archive_post,revision=excluded.revision,kind=excluded.kind,
      file_id=excluded.file_id,body=excluded.body,topic=excluded.topic,platform=excluded.platform,
      album=excluded.album,state='ready'
    WHERE spot_archive.state!='ready' OR excluded.revision>spot_archive.revision`)
    .bind(id,post.message_id,post.edit_date || post.date || 0,kind,media?.file_id || null,
      body,topic,platform,post.media_group_id || (verified && id>0 ? String(sources.get(id)?.[2]||id) : null)).run();
  return true;
}

// Replies only use reviewed media, never raw archive captions or arbitrary message IDs.
export async function sendSpotVisual(ctx, id) {
  const kind = visuals.get(id);
  if ((kind!=="photo" && kind!=="video") || sources.get(id)?.[1]!==kind ||
      [25,134,135,136,137,152,153,185,186].includes(id) || ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) return;
  let row;
  try {
    await ensure(ctx.env);
    row = await ctx.env.DB.prepare("SELECT file_id FROM spot_archive WHERE source_post=? AND kind=? AND state='ready'")
      .bind(id,kind).first();
  } catch { console.warn("Spot guide lookup unavailable"); }
  if (row?.file_id) {
    try {
      const method = kind === "video" ? "sendVideo" : "sendPhoto";
      await ctx.api[method](ctx.chat.id,row.file_id,{caption:"آموزش اسپات‌پلیر"});
      return;
    } catch (error) {
      if (error?.name === "ChannelMembershipError") throw error;
      // Do not retry an uncertain media delivery.
    }
  }
  await ctx.reply("آموزش این مورد رو در راهنمای رسمی اسپات‌پلیر ببینید.", {
    reply_markup:{inline_keyboard:[[{text:"مشاهده آموزش",url:id<0 ? siteLink(id) : sourceUrl+id}]]},
  });
}

// Ops probes log their response. Expose categories, never API payloads.
function rejection(result) {
  const detail = result.description || "";
  if (result.error_code === 429) return "rate_limit";
  if (/protected|forwards_restricted/i.test(detail)) return "protected";
  if (/message to forward not found|message_id_invalid|message not found/i.test(detail)) return "missing_post";
  if (/chat not found|peer_id_invalid/i.test(detail)) return "chat_unavailable";
  if (/not a member|channel_private|channel private/i.test(detail)) return "membership_required";
  if (/not enough rights|write forbidden|chat_write_forbidden/i.test(detail)) return "posting_denied";
  if (/can.t be forwarded|cannot be forwarded/i.test(detail)) return "not_forwardable";
  return "other";
}

async function telegram(env, method, params = {}) {
  const multipart = params instanceof FormData;
  const res = await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{
    method:"POST",headers:multipart ? undefined : {"Content-Type":"application/json"},
    signal:AbortSignal.timeout(multipart ? 45000 : 8000),body:multipart ? params : JSON.stringify(params),
  });
  const result = await res.json();
  if (!result.ok) throw Object.assign(new Error("Telegram request failed"), {code:result.error_code, category:rejection(result), retry:result.parameters?.retry_after});
  return result.result;
}

async function inspect(env) {
  const [me, target, original, count] = await Promise.all([
    telegram(env,"getMe"), telegram(env,"getChat",{chat_id:archive}),
    telegram(env,"getChat",{chat_id:"@"+handle}).catch(()=>null),
    telegram(env,"getChatMemberCount",{chat_id:archive}),
  ]);
  const member = await telegram(env,"getChatMember",{chat_id:archive,user_id:me.id});
  return {
    private_archive:privateArchive(target),
    can_post:member.status==="administrator" && member.can_post_messages===true,
    official_source:sameChannel(original,source) && original.username?.toLowerCase()===handle,
    protected_source:original ? !!original.has_protected_content : null,
    member_count:count,
  };
}

// Baseline inventory for admin imports. Text answers remain available during outages.
export async function pilotReady(env) {
  await ensure(env);
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM spot_archive
    WHERE state='ready' AND ((source_post=120 AND kind='photo' AND file_id IS NOT NULL)
    OR (source_post=188 AND kind='text' AND length(body)>0)
    OR (source_post=189 AND kind='video' AND file_id IS NOT NULL))`).first();
  return row.n === samples.length;
}

async function inventory(env) {
  try {
    return await env.DB.prepare(`SELECT COUNT(*) AS indexed,
      COUNT(CASE WHEN kind='video' THEN 1 END) AS videos,
      COUNT(CASE WHEN kind='document' THEN 1 END) AS documents,
      COUNT(CASE WHEN kind='voice' THEN 1 END) AS voices,
      COUNT(CASE WHEN kind='text' THEN 1 END) AS texts,
      COUNT(CASE WHEN kind='photo' THEN 1 END) AS photos,
      COUNT(CASE WHEN source_post IN (120,188,189) THEN 1 END) AS samples
      FROM spot_archive WHERE state='ready'`).first();
  } catch (err) {
    if (!/no such table: (?:main\.)?spot_archive/i.test(err.message)) throw err;
    return {indexed:0,videos:0,photos:0,samples:0};
  }
}

async function uploadSample(env,id,sample) {
  const {kind,caption,file,filename} = sample;
  const params = {chat_id:archive,disable_notification:true};
  let post;
  if (kind==="text") {
    post = await telegram(env,"sendMessage",{...params,text:caption,link_preview_options:{is_disabled:true}});
  } else {
    const form = new FormData();
    form.set("chat_id",archive);
    form.set("disable_notification","true");
    form.set("caption",caption);
    form.set(kind,file,filename);
    const method = {photo:"sendPhoto",video:"sendVideo",voice:"sendVoice"}[kind];
    if (!method) throw Error("Unsupported");
    post = await telegram(env,method,form);
  }
  const receipt = kind==="photo" ? post.photo?.at(-1)?.file_id : kind==="text" ? post.text : post[kind]?.file_id;
  if (!privateArchive(post.chat) || !valid(post.message_id) || !receipt ||
      (post.text || post.caption) !== caption || post.has_protected_content) throw Error("Unverified");
  await indexPost(env,post,id,sample);
}

// A bounded, resumable import. Never retry a send with an ambiguous receipt.
// The public operations log contains only source IDs, counters and failure classes.
async function libraryStatus(env) {
  const {results}=await env.DB.prepare(`SELECT source_post,kind,state,file_id IS NOT NULL AS media,
    length(trim(body))>0 AS has_body FROM spot_archive`).all();
  const indexed=new Set(),pending=[];
  for(const row of results) {
    const expected=sources.get(row.source_post)?.[1];
    if (!expected) continue;
    const available = expected==="text" || expected==="document" ? row.has_body : row.media;
    if (row.state==="ready" && row.kind===expected && available)
      indexed.add(row.source_post);
    else pending.push(row.source_post);
  }
  const todo=[...sources.keys()].filter(id=>!indexed.has(id) && !pending.includes(id));
  return {total:sources.size,verified:indexed.size,pending,todo};
}

async function importLibrary(env,status) {
  if (status.member_count!==2 || !await pilotReady(env)) return {...status,ok:false,reason:"preflight"};
  const {todo}=await libraryStatus(env);
  const started=Date.now(), skipped=[];
  let last=0;
  for (const id of todo.slice(0,26)) {
    if (Date.now()-started>145000) break;
    let sample;
    try { sample=await loadSource(id); }
    catch (e) {
      const reason=["media_changed","text_changed","identity","media_url","fetch","size","article"].includes(e.message) ? e.message : "source_unavailable";
      skipped.push({id,reason});
      if (skipped.length>=5) break;
      continue;
    }
    if (sample.kind==="document") {
      // The digest was verified by loadSource. A single atomic insert replaces
      // the old sendDocument/receipt flow, without touching legacy posts.
      const {topic,platform}=classify(id,sample.body);
      await env.DB.prepare(`INSERT OR IGNORE INTO spot_archive
        (source_post,kind,body,topic,platform,state) VALUES (?,'document',?,?,?,'ready')`)
        .bind(id,sample.body,topic,platform).run();
      continue;
    }
    const wait=last+3250-Date.now();
    if (wait>0) await new Promise(resolve=>setTimeout(resolve,wait));
    const [target,count]=await Promise.all([
      telegram(env,"getChat",{chat_id:archive}),telegram(env,"getChatMemberCount",{chat_id:archive}),
    ]);
    if (!privateArchive(target) || count!==2) return {ok:false,reason:"audience_changed"};
    const claim=await env.DB.prepare("INSERT OR IGNORE INTO spot_archive(source_post,state) VALUES (?,'pending')").bind(id).run();
    if (!claim.meta?.changes) continue;
    try {
      last=Date.now();
      await uploadSample(env,id,sample);
    } catch(e) {
      const rejected=[400,403,429].includes(e.code);
      if (rejected) await env.DB.prepare("DELETE FROM spot_archive WHERE source_post=? AND state='pending'").bind(id).run();
      skipped.push({id,reason:rejected ? e.category : "unconfirmed",retry:e.retry});
      break;
    }
  }
  const {total,verified,pending,todo:remaining}=await libraryStatus(env);
  return {...status,ok:!pending.length&&!skipped.length,total,verified,pending,remaining:remaining.length,skipped,...await inventory(env)};
}

// All write paths have fixed sources and a single private destination.
export async function spotStatus(env, pilot = false) {
  const status = await inspect(env);
  const skipped = [];
  if (pilot) {
    if (!status.private_archive || !status.can_post || !status.official_source ||
        status.protected_source !== false || !valid(status.member_count))
      return {...status,ok:false,reason:"preflight"};
    await ensure(env);
    if (pilot==="library") return importLibrary(env,status);
    const copies = new Map();
    if (pilot==="copy") {
      if (status.member_count!==2) return {...status,ok:false,reason:"audience_changed"};
      // Validate every missing item before posting anything. An uncertain receipt
      // remains locked across both native forwards and uploads.
      for (const id of samples) {
        const row = await env.DB.prepare("SELECT state FROM spot_archive WHERE source_post=?").bind(id).first();
        if (row?.state==="ready") continue;
        if (row) return {...status,ok:false,reason:"pending",post:id};
        try { copies.set(id,await reviewedSample(id)); }
        catch (e) {
          const reason = ["fetch","identity","text_changed","media_url","media_changed"].includes(e.message) ? e.message : "source_unavailable";
          return {...status,ok:false,reason,post:id};
        }
      }
    }
    for (const id of samples) {
      if (pilot==="copy" && !copies.has(id)) continue;
      const claim = await env.DB.prepare("INSERT OR IGNORE INTO spot_archive(source_post,state) VALUES (?,'pending')").bind(id).run();
      if (!claim.meta?.changes) {
        const existing = await env.DB.prepare("SELECT state FROM spot_archive WHERE source_post=?").bind(id).first();
        if (existing?.state==="ready") continue;
        return {...status,ok:false,reason:"pending",post:id};
      }
      try {
        if (pilot==="copy") {
          await uploadSample(env,id,copies.get(id));
        } else {
          const post = await telegram(env,"forwardMessage",{
            chat_id:archive, from_chat_id:source, message_id:id, disable_notification:true,
          });
          // Bot-originated channel posts may never arrive as webhook updates.
          if (originOf(post)?.message_id !== id || !await collectSpot(env,post)) throw new Error("Unverified");
        }
        const saved = await env.DB.prepare("SELECT state FROM spot_archive WHERE source_post=?").bind(id).first();
        if (saved?.state!=="ready") throw new Error("Unconfirmed");
      } catch (error) {
        // Only a definitive rejection can be tried again. Leave uncertain claims locked.
        const rejected = [400,403,429].includes(error.code);
        if (rejected) await env.DB.prepare("DELETE FROM spot_archive WHERE source_post=? AND state='pending'").bind(id).run();
        // An unavailable album item need not prevent other, independent posts.
        if (pilot!=="copy" && error.code === 400 && ["missing_post","not_forwardable"].includes(error.category)) {
          skipped.push({post:id, category:error.category});
        } else {
          return {...status,ok:false,reason:rejected?"rejected":"unconfirmed",post:id,
            telegram_code:rejected ? error.code : undefined, category:error.category, retry_after:error.retry,
            skipped, ...await inventory(env)};
        }
      }
      if (id!==samples.at(-1)) await new Promise(resolve=>setTimeout(resolve,1100));
    }
  }
  const counts = await inventory(env);
  const summary=counts.indexed ? await libraryStatus(env) : {};
  return {...status,ok:!skipped.length,skipped,...counts, ...summary,ready:counts.samples===samples.length && await pilotReady(env)};
}
