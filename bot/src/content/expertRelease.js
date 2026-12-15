import { InputFile } from "grammy";
import { getContent } from "./store.js";

const ROOT = "https://raw.githubusercontent.com/mehdifx21hoseini-debug/sobhansamadi/main/assets/ssprox/v3/";
export const EXPERT_RELEASE = Object.freeze({
  MT4: { id: "EXPERT_V3_MT4_ORIGINAL_FILE", name: "SSProX v3.ex4", sourceName: "SSProX-v3.ex4", caption: "فايل نصبى SSProX" },
  MT5: { id: "EXPERT_V3_MT5_ORIGINAL_FILE", name: "SSProX v3.ex5", sourceName: "SSProX-v3.ex5", caption: "فايل نصبى SSProX" },
  // New cache key is required: Telegram retains the filename in old file IDs.
  GUIDE: { id: "EXPERT_V3_MANUAL_ORIGINAL_PDF", name: "کتابچه راهنمای SS Pro X ورژن سه.pdf", sourceName: "SSProX-v3-Guide.pdf", caption: "دفترچه راهنما" },
});

// Versioned IDs prevent the old library's V2 archives from overriding V3.
// Upload binary bytes: Telegram does not accept arbitrary ex4/ex5 document URLs.
// Cache the returned Telegram file ID for subsequent downloads, without replacing
// a concurrent channel upload. No student information is read or stored here.
export async function sendExpertReleaseAsset(ctx, key) {
  const asset = EXPERT_RELEASE[key];
  if (!asset) throw new Error("Unknown expert asset");
  const row = await getContent(ctx.env, asset.id, { includeHidden: true });
  if (row?.hidden) throw new Error("Expert asset unavailable");
  const options = asset.caption ? { caption: asset.caption } : undefined;
  if (row?.file_id) return ctx.api.sendDocument(ctx.chat.id, row.file_id, options);
  const sent = await ctx.api.sendDocument(ctx.chat.id,
    new InputFile(new URL(ROOT + (asset.sourceName || asset.name)), asset.name), options);
  if (sent?.document?.file_id) {
    await ctx.env.DB.prepare(`INSERT INTO content_library
      (content_id, title, file_id, file_type, active, updated_at)
      VALUES (?, NULL, ?, 'document', 1, ?)
      ON CONFLICT(content_id) DO NOTHING`)
      .bind(asset.id, sent.document.file_id, new Date().toISOString()).run()
      .catch(() => {});
  }
  return sent;
}
