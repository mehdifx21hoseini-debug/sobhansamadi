// Telegram copies the existing channel video internally; no large-file download
// or upload is needed, and the original channel caption is replaced in one call.
export const EXPERT_VIDEO_SOURCE = Object.freeze({ chatId: "-1003927858965", messageId: 626 });
export const EXPERT_VIDEO_CAPTION = [
  "آموزش كامل SSProX نسخه 3",
  "در اين ويديو از صفر نحوه نصب",
  "تا صد به امكانات اكسپرت پرداخته شده ( بسيارمهم ) حتما مشاهده كنيد",
  "",
  "فايل نصب👇",
].join("\n");

export async function sendExpertVideo(ctx) {
  return ctx.api.copyMessage(ctx.chat.id, EXPERT_VIDEO_SOURCE.chatId,
    EXPERT_VIDEO_SOURCE.messageId, { caption: EXPERT_VIDEO_CAPTION });
}

// Read-only source access check; never sends a preview or contacts any student.
export async function expertVideoStatus(env) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getChat`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: EXPERT_VIDEO_SOURCE.chatId }),
    });
    const data = await response.json();
    return { source: EXPERT_VIDEO_SOURCE, channel_accessible: !!data.ok,
      copying_protected: !!data.result?.has_protected_content,
      post_verified: false };
  } catch {
    return { source: EXPERT_VIDEO_SOURCE, channel_accessible: false,
      copying_protected: null, post_verified: false };
  }
}
