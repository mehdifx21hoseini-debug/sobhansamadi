// Preview only. This module is not registered with any scheduler or audience queue.
import { OWNER_ID } from "../owner.js";
import { memberFetch } from "../channelMembership.js";
import { ensureConfig, readConfig, writeConfig } from "./channel.js";

const KEY = "ssprox_two_notice_owner_preview_v1";
export const RELEASE_MESSAGES = [
`سلام به همه عزیزان امیدوارم هفته معاملاتی عالی و پراز خير و بركت باشد🌹

سبحان صمدی هستم. می‌خوام درباره دو موضوع مهم به شما اطلاع‌رسانی کنم.

🚨 اطلاعیه اول | تغییر قرارداد داوجونز

قرارداد فعلی داوجونز با نماد US30.Z26 از فردا، ۱۶ دسامبر، وارد وضعیت «فقط بستن معاملات» می‌شود و امکان باز کردن معامله جدید روی آن وجود نخواهد داشت.

⚠️ حتماً تمامی معاملات باز این قرارداد را تا پایان امروز ببندید.

📌 از فردا، معاملات جدید داوجونز را صرفاً روی قرارداد جدید با نماد US30.H27 انجام دهید. پیش از ثبت سفارش، حتماً نماد انتخابی خود را بررسی کنید`,
`🚀 اطلاعیه دوم | با افتخار، SSProX V3 منتشر شد!

از نگاه من، این نسخه یک شاهکار در مدیریت معاملات است؛ اکسپرتی که به‌عنوان یک معامله‌گر حرفه‌ای، با افتخار در اختیار شما قرار می‌دهم.

مهم‌ترین تغییرات نسخه سوم:

📝 ژورنال بازطراحی‌شده بصورت حرفه ايى و گزارش عملکرد
🎯 نمایش خودکار ریسک‌به‌ریوارد روی چارت
🌍 نمایش خودکار سشن‌های معاملاتی روی نمودار
⏱ کندل‌تایم جدید با تنظیمات دلخواه

🎥 از همه اعضای آکادمی می‌خواهم ویدیوی معرفی این نسخه را حتماً و کامل ببینند. برای استفاده از امکانات نسخه جدید، دیدن این آموزش را ضروری می‌دانم.

خوشحالم که SSProX V3 را برای مدیریت منظم‌تر معاملات در اختیار دارید.

👇 مشاهده آموزش و دریافت نسخه جدید كليك كنيد`,
];
export const RELEASE_BUTTON = {
  text: "🚀 مشاهده آموزش و دریافت SSProX V3", callback_data: "SEC_EXPERT", style: "primary",
};

export async function releasePreviewStatus(env) {
  const stored = await readConfig(env, KEY);
  return { to: OWNER_ID, broadcast_enabled: false,
    ...(stored ? JSON.parse(stored) : { state: "not_sent", sent: [] }) };
}

export async function sendReleaseOwnerPreview(env) {
  await ensureConfig(env);
  // Atomic one-time claim: concurrent calls and retries cannot send duplicates.
  // Store metadata only; unknown transport outcomes are never retried automatically.
  const claim = await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at)
    VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING`)
    .bind(KEY, JSON.stringify({ state: "sending", sent: [] }), new Date().toISOString()).run();
  if (!Number(claim.meta?.changes)) return releasePreviewStatus(env);
  const state = { state: "sending", sent: [] };
  for (let index = 0; index < RELEASE_MESSAGES.length; index++) {
    try {
      const response = await memberFetch(env, `https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: OWNER_ID, text: RELEASE_MESSAGES[index],
          ...(index === 1 ? { reply_markup: { inline_keyboard: [[RELEASE_BUTTON]] } } : {}) }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json();
      if (!data.ok || !data.result?.message_id) {
        state.state = "failed"; state.failed_index = index;
        await writeConfig(env, KEY, JSON.stringify(state));
        return releasePreviewStatus(env);
      }
      state.sent.push({ index, message_id: data.result.message_id });
      if (index === RELEASE_MESSAGES.length - 1) state.state = "complete";
      await writeConfig(env, KEY, JSON.stringify(state));
    } catch {
      state.state = "unknown"; state.failed_index = index;
      await writeConfig(env, KEY, JSON.stringify(state));
      return releasePreviewStatus(env);
    }
  }
  return releasePreviewStatus(env);
}
