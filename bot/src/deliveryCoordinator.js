import {readConfig,ensureConfig} from './content/channel.js';
import {businessDate,businessTime} from './econ/dayClock.js';

export const GLOBAL_INTERVAL_MS=50;
const KEY='telegram_delivery_next_at';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function reserveDelivery(env,cost=1,intervalMs=GLOBAL_INTERVAL_MS) {
  await ensureConfig(env);
  const now=Date.now();
  const slot=await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES('telegram_delivery_next_at',?,?)
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(bot_config.value AS INTEGER),?)+? AS TEXT),updated_at=excluded.updated_at
    RETURNING value`).bind(String(now+cost*intervalMs),new Date().toISOString(),now,cost*intervalMs).first();
  if(!slot)throw new Error('Delivery slot unavailable');
  const wait=Number(slot.value)-cost*intervalMs-Date.now();if(wait>0)await sleep(wait);
  return{recheck_membership:wait>250,wait_ms:Math.max(0,wait)};
}
export async function reserveNewsPriority(env,ttlMs=90000) {
  const now=Date.now(),current=Number(await readConfig(env,'econ_priority_until'))||0;
  if(current>now+30000)return;
  await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES('econ_priority_until',?,?)
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(bot_config.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT),updated_at=excluded.updated_at`)
    .bind(String(now+ttlMs),new Date().toISOString()).run();
}
export async function newsPriorityUntil(env,now=new Date()) {
  const explicit=Number(await readConfig(env,'econ_priority_until'))||0;
  if(explicit>now.getTime())return explicit;
  const time=businessTime(now);
  if(time>='07:15'&&time<'08:15'&&String(await readConfig(env,'econ_worker_sender')).toLowerCase()!=='off') {
    const raw=await readConfig(env,'econ_morning_'+businessDate(now));
    let state=null;try{state=JSON.parse(raw||'null');}catch{}
    if(!['complete','completed'].includes(state?.status))return now.getTime()+60000;
  }
  return 0;
}
export async function economicDeliveryGate(env) {
  try {
    const cooldown=Number(await readConfig(env,'econ_telegram_cooldown_until'))||0;
    if(cooldown>Date.now())return{ok:false,broadcast_retry_after:Math.ceil((cooldown-Date.now())/1000)};
    const slot=await reserveDelivery(env,1,env.deliveryTiming?.intervalMs??GLOBAL_INTERVAL_MS);
    const after=Number(await readConfig(env,'econ_telegram_cooldown_until'))||0;
    if(after>Date.now())return{ok:false,broadcast_retry_after:Math.ceil((after-Date.now())/1000)};
    return slot.recheck_membership?{recheck_membership:true}:null;
  }catch{return{ok:false,broadcast_retry_after:5};}
}

// Concurrent Telegram 429 responses must never shorten an existing pause.
export async function extendTelegramCooldown(env,seconds) {
  await ensureConfig(env);
  await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES('econ_telegram_cooldown_until',?,?)
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(bot_config.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT),updated_at=excluded.updated_at`)
    .bind(String(Date.now()+Math.max(3,Number(seconds)||3)*1000),new Date().toISOString()).run();
}
