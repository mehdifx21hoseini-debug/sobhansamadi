// The caller has already passed the /admin/ai gate. Ops logs are public.
// Only wrapped keys, authenticated ciphertext and aggregate counts cross them.
import { importTechnical, technicalStatus } from "./ssproxImport.js";
import { ensureSourceSchema } from "../ai/source.js";
import { loadKb, invalidateKbCache } from "../ai/kb.js";
import { askFaq } from "../ai/faq.js";
import { rank } from "../ai/retrieval.js";

const titles = { SS: "SSProX V3", PAY: "واریز و برداشت" };
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const encode = data => btoa(String.fromCharCode(...new Uint8Array(data)));

async function start(env, publicKey) {
  const rsa = await crypto.subtle.importKey("spki", bytes(publicKey),
    {name:"RSA-OAEP",hash:"SHA-256"}, false, ["encrypt"]);
  if (rsa.algorithm.modulusLength < 2048) throw Error();
  const id = crypto.randomUUID();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await crypto.subtle.encrypt({name:"RSA-OAEP"}, rsa, key);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS kb_transfer (id TEXT PRIMARY KEY, secret TEXT, expires INTEGER)").run();
  await env.DB.prepare("DELETE FROM kb_transfer WHERE expires <= ?").bind(Date.now()).run();
  await env.DB.prepare("INSERT INTO kb_transfer VALUES (?,?,?)").bind(id, encode(key), Date.now()+1800000).run();
  return {ok:true,id,wrapped:encode(wrapped)};
}

export async function unpack(env, id, chunk) {
  const row = await env.DB.prepare("SELECT secret FROM kb_transfer WHERE id=? AND expires>?")
    .bind(id, Date.now()).first();
  if (!row || !chunk || chunk.length > 15000) throw Error();
  const key = await crypto.subtle.importKey("raw", bytes(row.secret), "AES-GCM", false, ["decrypt"]);
  const data = bytes(chunk);
  const zipped = await crypto.subtle.decrypt({name:"AES-GCM",iv:data.slice(0,12),
    additionalData:new TextEncoder().encode(id)},key,data.slice(12));
  const stream = new Response(zipped).body.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

export async function importVideoRows(env, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length>90) throw Error();
  await ensureSourceSchema(env);
  const ids = new Set();
  const now = new Date().toISOString();
  const statements = rows.map(([ref,range,topic,q,a]) => {
    if (!/^(SS|PAY)-K\d{3}$/.test(ref) || ids.has(ref) ||
        !/^\d\d:[0-5]\d–\d\d:[0-5]\d$/.test(range) ||
        ![topic,q,a].every(x=>typeof x==="string" && x.trim() && x.length<1500 && !/[\r\n]/.test(x))) throw Error();
    ids.add(ref);
    const category = "ویدیو · " + titles[ref.split("-")[0]];
    const answer = a + " [" + ref + " | " + range + "]";
    return env.DB.prepare(
      `INSERT INTO kb_source (origin,category,question,answer,active,updated_at)
       VALUES (?,?,?,?,1,?)
       ON CONFLICT(origin) DO UPDATE SET category=excluded.category,question=excluded.question,
         answer=excluded.answer,updated_at=excluded.updated_at
       WHERE kb_source.pinned=0 AND kb_source.active=1 AND
        (kb_source.category!=excluded.category OR kb_source.question!=excluded.question OR kb_source.answer!=excluded.answer)`
    ).bind("video:"+ref,category,topic+" — "+q,answer,now);
  });
  await env.DB.batch(statements);
  return {ok:true,processed:ids.size};
}

async function status(env) {
  const {results} = await env.DB.prepare(
    `SELECT s.category,COUNT(*) AS total,COUNT(k.id) AS mirrored,COUNT(k.embedding) AS vectors
     FROM kb_source s LEFT JOIN ai_kb k ON s.id=k.id AND k.active=1 AND s.answer=k.answer AND s.question=k.question
     WHERE s.active=1 AND s.origin LIKE 'video:%' GROUP BY s.category`).all();
  invalidateKbCache();
  const kb = await loadKb(env);
  const checks = ["چرا Journal Files باز نمی‌شود؟","تلورانس گرد کردن حجم","کارمزد TRX","آدرس مقصد بروکر","محدودیت ۷۲ ساعت"];
  const hits = checks.map(q=>rank(kb,null,q).flatMap(r=>r.answer?.match(/(?:SS|PAY)-K\d{3}/g)||[]).slice(0,3));
  return {ok:true,counts:results,hits};
}

export async function videoImport(env, params) {
  const id = params.get("id");
  switch (params.get("op")) {
    case "technical-write": return importTechnical(env, await unpack(env, id, params.get("chunk")));
    case "technical-status": return technicalStatus(env);
    case "status": return status(env);
    case "check": {
      // Fixed synthetic questions only. No chat delivery or ticket creation.
      const checks = [
        ["SSProX", "طبق ویدیوی اکسپرت SSProX تلورانس گرد کردن حجم در مثال ریسک ۱۰ دلاری چطور کار می‌کند؟", /[۶6]/, /[۱1][۲2]/],
        ["واریز و برداشت", "طبق ویدیوی واریز و برداشت چرا پیشوند 0x به تنهایی برای تشخیص شبکه کافی نیست؟", /بپ|بی[ ‌]?ای|bep/i, /ای[ ‌]?آر|اتر|erc/i]
      ];
      const kb = await loadKb(env);
      const results = [];
      for (const [title,question,a,b] of checks) {
        const r = await askFaq(env, {question, user:{id:0}, history:[]});
        const cited = kb.rows.filter(x => r?.matchedKbIds.includes(x.id) && x.category?.startsWith("ویدیو · "+title));
        results.push({title,answered:!!r && !r.needsHuman && !r.isOffTopic,
          concepts:a.test(r?.answer) && b.test(r?.answer),
          timed:/[0-9۰-۹]{1,2}:[0-9۰-۹]{2}/.test(r?.answer),
          refs:cited.flatMap(x=>x.answer.match(/(?:SS|PAY)-K[0-9]{3}/g)||[])});
      }
      return {ok:true,results};
    }
    case "start": return start(env, params.get("public_key"));
    case "write": return importVideoRows(env, await unpack(env, id, params.get("chunk")));
    case "finish":
      await env.DB.prepare("DELETE FROM kb_transfer WHERE id=? OR expires<=?").bind(id,Date.now()).run();
      return {ok:true};
    default: throw Error();
  }
}
