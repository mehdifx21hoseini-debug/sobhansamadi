// One approved follow-up to the 2027 campaign. All dates are absolute.
export const campaignId = "20261228b027";
// Keep the original unique key when moving the send forward. No second queue tomorrow.
export const returnId = "20261231b027";
export const returnAt = Date.parse("2026-12-30T17:49:00+03:30");
export const returnEnd = Date.parse("2026-12-31T00:00:00+03:30");

// Exact, immutable payload of the already running queue. Do not replace
// it in storage while earlier Worker instances are still draining shards.
export function originalReturnInvitation() {
  return {
    text: `<b>تا حالا شده دقیقاً بدونی باید چیکار کنی، اما درست لحظه معامله، برخلاف تصمیم خودت عمل کنی؟

گاهی ترس، طمع یا یک تصمیم احساسی، نتیجه ساعت‌ها تحلیل و تمرینمون رو تغییر می‌ده.

بعد از نزدیک به ۹ سال معامله‌گری، به این باور رسیدم که یکی از مهم‌ترین مهارت‌های یک معامله‌گر، مدیریت خودشه.

دوست دارم قبل از شروع سال ۲۰۲۷، چند دقیقه برای خودت وقت بذاری.

متناسب با چالشی که این روزها داری، می‌خوام یک کتاب ارزشمند بهت پیشنهاد کنم. ❤️

سبحان صمدی</b>`,
    parse_mode:"HTML",protect_content:true,disable_notification:false,
    reply_markup:{inline_keyboard:[[{text:"ببینم کدوم کتاب برای من مناسبه؟",style:"success",
      callback_data:"PB27|00|suggest|second"}]]}
  };
}

export function returnInvitation() {
  const invitation=originalReturnInvitation();
  invitation.text=invitation.text
    .replace("<b>تا حالا","<b>🎯 تا حالا")
    .replace("\nبعد از نزدیک","\n📌 بعد از نزدیک")
    .replace("\nمتناسب با چالشی","\n👇 متناسب با چالشی");
  const button=invitation.reply_markup.inline_keyboard[0][0];
  button.text="📚 "+button.text;
  button.style="primary";
  return invitation;
}

export function knownInvitation(job) {
  return job.id===returnId && job.kind==="text" &&
    (job.payload===JSON.stringify(originalReturnInvitation()) || job.payload===JSON.stringify(returnInvitation()));
}

// Run after the last asynchronous membership/rate-limit wait, on every attempt,
// including a retry after a Telegram 429 and a manual paused-queue probe.
export async function checkReturnRecipient(env,job,row) {
  try {
    if(Date.now()<returnAt || Date.now()>=returnEnd || !knownInvitation(job) || !Number.isInteger(row.source_chunk))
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
