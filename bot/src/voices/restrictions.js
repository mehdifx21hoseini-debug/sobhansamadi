export const voiceSteps = [
  "در تلگرام به تنظیمات ← حریم خصوصی و امنیت ← پیام‌های صوتی (Voice Messages) برو.",
  "اگر امکانش هست، ربات @SobhanSamadiAcademy_bot رو به «همیشه مجاز» (Always Allow) اضافه کن. اگر این گزینه در دسترس نبود، فقط در صورتی «همه» (Everybody) رو انتخاب کن که با دریافت ویس از همه موافقی.",
  "لازم نیست تنظیم «پیام‌های فورواردشده» رو تغییر بدی. اون تنظیم مربوط به نمایش لینک حسابته.",
].join("\n\n");

export const voiceGuide = "تلگرام دریافت ویس از ربات رو برای حسابت محدود کرده.\n\n" + voiceSteps;
export const conditionalGuide = "ارسال انجام نشد. اگر دریافت ویس رو محدود کردی، این مسیر رو بررسی کن.\n\n" + voiceSteps;
export const sourceGuide = "تلگرام اجازه کپی یا فوروارد این پست رو نمی‌ده. لطفاً از داخل کانال اصلی پخش کن. تغییر تنظیمات حسابت این محدودیت رو برطرف نمی‌کنه.";

// A protected source, missing post or blocked bot is not a recipient voice rule.
// Telegram can also return a generic copy/forward refusal for a voice note.
export async function mediaRestriction(error, restrictedChat) {
  if (![400, 403].includes(error?.error_code)) return null;
  const detail = String(error.description || "").replaceAll("_", " ");
  if (/protect|chat forwards restricted|forwarding (?:is )?(?:restricted|disabled)|forwards? (?:are )?restricted/i.test(detail))
    return "source";
  if (/blocked|not found|deactivated|chat write forbidden|chat send voices forbidden|not (?:a )?member|not enough rights|chat admin required|channel private|can't initiate/i.test(detail))
    return null;
  if (/voice messages? forbidden|(?:can't|cannot) send voice messages? to this user|user (?:has )?restricted (?:receiving )?voice messages?/i.test(detail))
    return "voice";
  const transfer = /forward|copied|copying|can't copy|cannot copy/i.test(detail);
  if (!transfer && !/privacy|restrict|forbidden|voice message/i.test(detail)) return null;
  try {
    if (await restrictedChat()) return "voice";
  } catch {
    if (/privacy|voice message/i.test(detail)) return "unverified";
  }
  return transfer ? "transfer" : null;
}

export function chatRestriction(ctx, error) {
  return mediaRestriction(error, async () => {
    const chat = await ctx.api.getChat(ctx.chat.id, AbortSignal.timeout(3500));
    return chat.type === "private" && chat.has_restricted_voice_and_video_messages === true;
  });
}
