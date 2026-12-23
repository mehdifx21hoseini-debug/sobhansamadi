import { getBroadcast, confirmBroadcast } from './store.js';
import { OWNER_ID } from '../owner.js';

const dow = {
  id: '20261216d027', date: '2026-12-16',
  digest: '9a1e4a093d495532774c36f37cb2794dbae6904681dd4a69b5db6275061ae3f4',
};
const goals = {
  id: '202612231859', date: '2026-12-23',
  digest: '6c01e660282ea875d256ce9a606e202884b26ba717e8e6c21a5305c91eac1a46',
  button: { text: 'برای مشاهده کلیک کنید', style: 'success', url: 'https://t.me/sobhanforex/1859' },
};

export const dowNotice = (env, text, now) => queueNotice(dow, env, text, now);
export const goalsNotice = (env, text, now) => queueNotice(goals, env, text, now);

// The URL, button, date and message digest are pinned, never taken from request parameters.
async function queueNotice({id, date, digest, button}, env, text, now = Date.now()) {
  let job = await getBroadcast(env,id);
  if (text === undefined || (job && job.status !== 'draft')) return {started:false,job};
  if (new Date(now+210*60000).toISOString().slice(0,10)!==date || typeof text !== 'string') throw Error('invalid notice');
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  if (Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!==digest) throw Error('invalid notice');
  const payload=JSON.stringify(button ? {text, reply_markup: {inline_keyboard: [[button]]}} : {text});
  await env.DB.prepare("INSERT OR IGNORE INTO telegram_broadcasts(id,owner_id,source_chat,source_message,created_at,kind,payload) VALUES (?,?,'',0,?,'text',?)")
    .bind(id,String(OWNER_ID),now,payload).run();
  job=await getBroadcast(env,id);
  if (job.kind!=='text' || job.payload!==payload || String(job.owner_id)!==String(OWNER_ID)) throw Error('unexpected draft');
  return confirmBroadcast(env,id,OWNER_ID,1);
}
