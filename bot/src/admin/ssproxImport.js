import { ensureSourceSchema } from "../ai/source.js";
import { loadKb, invalidateKbCache } from "../ai/kb.js";
import { rank, normalize } from "../ai/retrieval.js";

// Preserve the source ID for updates. Internal file paths, line numbers and
// source metadata don't belong in the student-facing model context.
function entry(row) {
  const {id, platforms, category, question, answer, technical_reason, diagnosis,
    steps, keywords, alternative_phrases, codes, message_patterns} = row;
  if (!/^SX3-[A-Z0-9]+-\d{3}$/.test(id) || row.version !== "SSProX v3.00" ||
      row.retrieval_enabled !== true || !Array.isArray(platforms) || !platforms.length ||
      !platforms.every(p => p === "MT4" || p === "MT5") ||
      ![steps,keywords,alternative_phrases,codes,message_patterns].every(Array.isArray) ||
      ![category,question,answer,technical_reason,diagnosis,...steps,...keywords,...alternative_phrases]
        .every(s => typeof s === "string" && s.trim() && !/[\r\n]/.test(s))) throw Error("invalid entry");
  const scope = [...new Set(platforms)].sort().join("/");
  const aliases = [...new Set([...alternative_phrases,...keywords])]
    .filter(x => !normalize(question).includes(normalize(x)));
  const title = question + (aliases.length ? "\n" + aliases.join("، ") : "");
  const lines = [answer, "علت فنی — " + technical_reason, "بررسی — " + diagnosis, ...steps];
  for (const c of codes) {
    if (!platforms.includes(c.platform) || !/^-?\d+$/.test(c.code) ||
        !c.origin || !c.constant || !c.meaning_fa) throw Error("invalid code");
    lines.push(`[${c.platform} #${c.code}] ${c.origin} / ${c.constant} — ${c.meaning_fa}`);
  }
  for (const m of message_patterns) {
    if (!platforms.includes(m.platform) || !m.en || !m.fa) throw Error("invalid message");
    lines.push(`[${m.platform}] ${m.en} — ${m.fa}`);
  }
  const reply = lines.join("\n");
  if (title.length>1600 || reply.length>4000 || category.length>120) throw Error("oversize");
  return ["ssprox-v3:"+id, "SSProX V3 · "+scope+" · "+category, title, reply];
}

export async function importTechnical(env, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length>60 ||
      new Set(rows.map(r=>r.id)).size!==rows.length) throw Error("invalid batch");
  const entries = rows.map(entry);
  await ensureSourceSchema(env);
  const now = new Date().toISOString();
  await env.DB.batch(entries.map(values=>env.DB.prepare(
    `INSERT INTO kb_source (origin,category,question,answer,active,updated_at)
     VALUES (?,?,?,?,1,?)
     ON CONFLICT(origin) DO UPDATE SET category=excluded.category,question=excluded.question,
       answer=excluded.answer,updated_at=excluded.updated_at
     WHERE kb_source.pinned=0 AND kb_source.active=1 AND
       (kb_source.category!=excluded.category OR kb_source.question!=excluded.question OR kb_source.answer!=excluded.answer)`
  ).bind(...values,now)));
  return {ok:true,processed:entries.length};
}

// Only aggregate diagnostics are returned by the operations workflow.
export async function technicalStatus(env) {
  const stats = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COUNT(DISTINCT s.category) AS scopes,
       COUNT(k.id) AS mirrored, COUNT(k.embedding) AS vectors
     FROM kb_source s LEFT JOIN ai_kb k ON s.id=k.id AND k.active=1
       AND s.question=k.question AND s.answer=k.answer AND s.category=k.category
     WHERE s.active=1 AND s.origin LIKE 'ssprox-v3:SX3-%'`
  ).first();
  invalidateKbCache();
  const kb = await loadKb(env);
  const active = kb.rows.filter(r=>r.category?.startsWith("SSProX V3 · ")).length;
  const checks = ["MT4","MT5"].map(p=>{
    const hits = rank(kb,null,"کد ۱۰۰۱۰ در "+p);
    return hits[0]?.answer.includes("["+p+" #10010]") || false;
  });
  return {ok:true,...stats,active,checks};
}
