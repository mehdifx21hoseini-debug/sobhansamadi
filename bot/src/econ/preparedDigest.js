import {readConfig,ensureConfig} from '../content/channel.js';

export const preparedKey=date=>'econ_digest_payload_'+date;
export async function readPreparedDigest(env,date) {
  const raw=await readConfig(env,preparedKey(date));if(!raw)return null;
  const value=JSON.parse(raw);
  if(value.schema!==2||value.date!==date||value.digest?.business_date!==date)throw new Error('Prepared digest date mismatch');
  return value;
}
export async function prepareDigestPayload(env,date,producer) {
  const existing=await readPreparedDigest(env,date);if(existing)return existing.digest;
  const digest=await producer();
  if(digest.business_date!==date)throw new Error('Digest business date mismatch');
  const bytes=new TextEncoder().encode(JSON.stringify(digest));
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const record={schema:2,date,prepared_at:new Date().toISOString(),hash,digest};
  await ensureConfig(env);
  await env.DB.prepare('INSERT OR IGNORE INTO bot_config(key,value,updated_at) VALUES(?,?,?)').bind(preparedKey(date),JSON.stringify(record),record.prepared_at).run();
  const saved=await readPreparedDigest(env,date);if(!saved)throw new Error('Prepared digest not persisted');return saved.digest;
}
