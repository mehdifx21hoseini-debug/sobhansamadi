import { EXECUTION } from "../broadcast/adapter.js";
import { describePublicVoice } from "../ai/gemini.js";
import { archive, duplicates } from "./archive.js";
import {
  CHANNEL,
  classifyAudio,
  norm,
  infer,
  ensure,
  query,
} from "./catalog.js";

const limit = 10 * 1024 * 1024;
async function analyze(ctx, media, post, revision, caption, heading) {
  const { env } = ctx;
  if (!env.GEMINI_API_KEY || !media.file_size || media.file_size > limit)
    return;
  const mime = (media.mime_type || "audio/ogg").split(";")[0];
  if (
    ![
      "audio/ogg",
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/aac",
    ].includes(mime)
  )
    return;
  const file = await ctx.api.getFile(media.file_id);
  if (!file.file_path || !file.file_size || file.file_size > limit) return;
  const response = await fetch(
    "https://api.telegram.org/file/bot" + env.BOT_TOKEN + "/" + file.file_path,
    { signal: AbortSignal.timeout(6000), redirect: "error" },
  );
  if (!response.ok || +response.headers.get("content-length") > limit) return;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > limit) return;
  const info = await describePublicVoice(env, mime, bytes);
  const title = String(info.title || "").trim(),
    note = String(info.note || "").trim();
  if (
    info.relevant !== true ||
    !title ||
    title.length > 58 ||
    !note ||
    note.length > 250 ||
    /[@#<>\n]|https?:|t\.me/i.test(title + note) ||
    !Number.isInteger(info.second) ||
    info.second < 0 ||
    info.second >= media.duration
  )
    return;
  const topic = infer(title + " " + note + " " + caption);
  // Only corroborated recordings may be promoted. Edits cannot undo moderation.
  const confident = topic !== "other" && infer(caption) === topic;
  await query(
    env,
    `UPDATE psy_source SET title=?,topic=?,note=?,
      status=CASE WHEN ?=1 THEN 'live' ELSE status END
    WHERE post=? AND revision=? AND status!='hidden'`,
    heading || title,
    topic,
    JSON.stringify([info.second, note]),
    +confident,
    post,
    revision,
  ).run();
}

export async function collectPublic(ctx) {
  const p = ctx.update.channel_post || ctx.update.edited_channel_post;
  if (
    p?.chat?.type !== "channel" ||
    "@" + String(p.chat.username).toLowerCase() !== CHANNEL
  )
    return false;
  const file =
    p.voice ||
    p.audio ||
    (/^audio\//.test(p.document?.mime_type) ? p.document : null);
  if (!file?.file_unique_id || !p.message_id) return true;
  const post = p.message_id,
    revision = p.edit_date || p.date;
  if (duplicates[post] || archive.some((x) => x.post === post && x.legacy))
    return true;
  const caption = p.caption || "",
    decision = classifyAudio(caption);
  await ensure(ctx.env);
  if (p.has_protected_content || decision === "skip" || decision === "hidden") {
    await query(
      ctx.env,
      `INSERT INTO psy_source(post,uid,status,revision) VALUES (?,?,'hidden',?)
      ON CONFLICT(post) DO UPDATE SET status='hidden',revision=excluded.revision
      WHERE excluded.revision>psy_source.revision`,
      post,
      "skipped-" + post,
      revision,
    ).run();
    return true;
  }
  const first = caption
    .replace(/#[^\s#]+|https?:\S+|@\S+/g, " ")
    .replace(/^[\s🔖📌✅🎙🎧🔴⭕️🟢]+|[\s🔖📌]+$/gmu, "")
    .trim()
    .split("\n")[0]
    .trim();
  const title = first.slice(0, 56) || "ویس شماره " + post;
  const duplicate = archive.some(
    (x) =>
      x.seconds === file.duration &&
      x.seconds > 0 &&
      (norm(first) === norm(x.title) ||
        (x.alias && norm(first) === norm(x.alias)) ||
        (x.previousTitle && norm(first) === norm(x.previousTitle)) ||
        (x.buttonTitle && norm(first) === norm(x.buttonTitle)) ||
        (x.original && norm(first) === norm(x.original))),
  );
  const origin = p.forward_origin;
  const review =
    duplicate || origin || !first || decision !== "live" || knownReview(post);
  const prev = p.edit_date
    ? await query(
        ctx.env,
        "SELECT uid,revision FROM psy_source WHERE post=?",
        post,
      ).first()
    : null;
  if (prev && revision > prev.revision && prev.uid !== file.file_unique_id) {
    await query(
      ctx.env,
      "DELETE FROM psy_choice WHERE id=? AND visible=1",
      "p" + post,
    ).run();
  }
  const result = await query(
    ctx.env,
    `INSERT INTO psy_source
      (post,uid,file,kind,title,topic,seconds,date,revision,status)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(post) DO UPDATE SET file=excluded.file,kind=excluded.kind,
      title=excluded.title,topic=excluded.topic,seconds=excluded.seconds,
      status=CASE WHEN excluded.uid!=psy_source.uid THEN 'review' ELSE excluded.status END,
      uid=excluded.uid,note=NULL,revision=excluded.revision
      WHERE excluded.revision>psy_source.revision`,
    post,
    file.file_unique_id,
    file.file_id,
    p.voice ? "voice" : p.audio ? "audio" : "document",
    title,
    infer(caption),
    file.duration || 0,
    new Date(p.date * 1000).toISOString(),
    revision,
    review ? "review" : "live",
  ).run();
  const execution = ctx.update[EXECUTION];
  if (
    result.meta?.changes &&
    execution?.waitUntil &&
    !origin &&
    !duplicate &&
    !p.edit_date &&
    !knownReview(post)
  ) {
    execution.waitUntil(
      analyze(ctx, file, post, revision, caption, first ? title : "").catch(
        () => console.warn("Voice analysis deferred to manual review"),
      ),
    );
  }
  return true;
}
function knownReview(id) {
  return archive.some((x) => x.post === id && x.review);
}
