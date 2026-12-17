// Telegram chooses the font and button width. Prefer whole words on narrow screens.
// Keep full titles available in the playback caption and search index.
export function voiceLabel(title) {
  const clean = String(title || "")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/gu, " ")
    .trim();
  const chars = Array.from(clean);
  if (!chars.length) return "ویس روانشناسی";
  if (chars.length <= 22) return clean;
  const prefix = chars.slice(0, 21).join("");
  const whole = chars[21] === " " ? prefix : prefix.replace(/\s+\S*$/, "");
  return whole.replace(/[\s\u200c\u200d،:.-]+$/u, "") + "…";
}

export function recordingLabel(item) {
  const title = (item.buttonTitle || item.title || "").replace(/^(?:\s*🎙️?\s*)+/u, "");
  return "🎙️ " + voiceLabel(title);
}
