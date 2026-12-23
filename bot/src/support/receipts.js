import {defineSchema} from '../schemaGate.js';

// One D1 per academy bot. Do not retain chat IDs, message text or credentials.
// Telegram keeps incoming updates for up to 24 hours. Age out claims after 48 hours.
const sql = 'CREATE TABLE IF NOT EXISTS faq_receipt (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL)';
const ready = defineSchema('faq_receipt_v1',sql,env=>env.DB.prepare(sql).run());

export async function beginFaq(ctx) {
  const id=ctx.update?.update_id;
  if (!Number.isSafeInteger(id) || id<0 || !ctx.env?.DB) return null;
  try {
    await ready(ctx.env);
    const db=ctx.env.DB, now=Date.now();
    const res=await db.prepare(`INSERT INTO faq_receipt(seq,at,state) VALUES (?,?,'pending')
      ON CONFLICT(seq) DO UPDATE SET at=excluded.at,state='pending' WHERE faq_receipt.at<?`)
      .bind(id,now,now-172800000).run();
    if (res.meta?.changes===0) return false;
    return async state=>{
      try {
        await db.prepare('UPDATE faq_receipt SET state=? WHERE seq=? AND at=?').bind(state,id,now).run();
        if (id%32===0) await db.prepare('DELETE FROM faq_receipt WHERE at<?').bind(now-172800000).run();
      } catch { console.warn('FAQ receipt update unavailable'); }
    };
  } catch {
    // Degraded mode is explicitly measurable. Do not turn a ledger outage into silence.
    console.warn('FAQ duplicate protection unavailable');
    return null;
  }
}
