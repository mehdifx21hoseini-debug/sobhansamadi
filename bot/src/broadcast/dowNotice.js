import { getBroadcast, confirmBroadcast } from './store.js';
import { OWNER_ID } from '../owner.js';

const id = '20261216d027';
const digest = '9a1e4a093d495532774c36f37cb2794dbae6904681dd4a69b5db6275061ae3f4';

// Exactly one approved plain-text announcement, including on client retries.
export async function dowNotice(env, text, now = Date.now()) {
  let job = await getBroadcast(env,id);
  if (text === undefined || (job && job.status !== 'draft')) return {started:false,job};
  if (new Date(now+210*60000).toISOString().slice(0,10)!=='2026-12-16' || typeof text !== 'string') throw Error('invalid notice');
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  if (Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!==digest) throw Error('invalid notice');
  const payload=JSON.stringify({text});
  await env.DB.prepare("INSERT OR IGNORE INTO telegram_broadcasts(id,owner_id,source_chat,source_message,created_at,kind,payload) VALUES (?,?,'',0,?,'text',?)")
    .bind(id,String(OWNER_ID),now,payload).run();
  job=await getBroadcast(env,id);
  if (job.kind!=='text' || job.payload!==payload || String(job.owner_id)!==String(OWNER_ID)) throw Error('unexpected draft');
  return confirmBroadcast(env,id,OWNER_ID,1);
}
