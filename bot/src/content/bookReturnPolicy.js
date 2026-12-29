// One approved follow-up to the 2027 campaign. All dates are absolute.
export const campaignId = "20261228b027";
export const returnId = "20261231b027";
export const returnAt = Date.parse("2026-12-31T11:40:00+03:30");
export const returnEnd = Date.parse("2027-01-01T00:00:00+03:30");

export function returnInvitation() {
  return {
    text: `<b>تا حالا شده بدونی دقیقاً باید چیکار کنی، اما موقع معامله نتونی همون کار رو انجام بدی؟

گاهی چیزی که جلوی پیشرفت ما رو می‌گیره، کمبود دانش نیست؛ ترس، طمع یا ناتوانی در اجرای چیزهاییه که بلدیم.

دوست دارم قبل از شروع سال ۲۰۲۷، چند دقیقه‌ای برای خودت و رشدت وقت بذاری.

یه پیشنهاد برات دارم که شاید بتونه بهت کمک کنه. ❤️

سبحان صمدی</b>`,
    parse_mode:"HTML",protect_content:true,disable_notification:false,
    reply_markup:{inline_keyboard:[[{text:"دوست دارم پیشنهادت رو بدونم",style:"success",
      callback_data:"PB27|00|suggest|second"}]]}
  };
}

// Run after the last asynchronous membership/rate-limit wait, on every attempt,
// including a retry after a Telegram 429 and a manual paused-queue probe.
export async function checkReturnRecipient(env,job,row) {
  try {
    if(Date.now()<returnAt || Date.now()>=returnEnd || job.kind!=="text" ||
       job.payload!==JSON.stringify(returnInvitation()) || !Number.isInteger(row.source_chunk))
      return {ok:false,excluded:"closed"};
    const peer=String(row.chat_id);
    const check=await env.DB.prepare(`SELECT
      EXISTS(SELECT 1 FROM podcast27_events WHERE peer=?) clicked,
      EXISTS(SELECT 1 FROM user_state WHERE telegram_user_id=? AND blocked_at IS NULL) active,
      EXISTS(SELECT 1 FROM telegram_broadcast_chunks c, json_each(c.payload) r
        WHERE c.broadcast_id=? AND c.chunk_no=? AND c.done=1
          AND CAST(json_extract(r.value,'$.chat_id') AS TEXT)=?
          AND json_extract(r.value,'$.status')='sent' AND json_extract(r.value,'$.message_id')>0) original`)
      .bind(peer,peer,campaignId,row.source_chunk,peer).first();
    if(check?.clicked===1) return {ok:false,excluded:"clicked"};
    if(check?.clicked===0 && check.original===1 && check.active===1) return null;
    if(check?.clicked===0) return {ok:false,excluded:"inactive"};
  } catch { /* Never proceed on an unavailable or inconclusive check. */ }
  return {ok:false,broadcast_deferred:true,retry_after:15};
}
