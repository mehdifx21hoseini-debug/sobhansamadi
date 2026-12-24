import {memberFetch} from '../channelMembership.js';
import {waitSupportSlot} from './routes.js';

// A lease may be recovered while building. Once Telegram could have accepted
// a message, only an explicit rejection permits a retry for this report key.
export async function deliverPrivateReport(env,{key,now,recipient,buildText,beforeDelivery,entities}){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_daily_report
    (day TEXT PRIMARY KEY, status TEXT NOT NULL, retry_at INTEGER NOT NULL)`).run();
  const lease=now+120000;
  const claim=await env.DB.prepare(`INSERT INTO support_daily_report VALUES(?,'building',?)
    ON CONFLICT(day) DO UPDATE SET status='building',retry_at=excluded.retry_at
    WHERE status IN ('building','retry') AND retry_at<=? RETURNING day`).bind(key,lease,now).first();
  if(!claim)return;
  const text=await buildText();
  if(!await waitSupportSlot(env,recipient))return;
  const sending=await env.DB.prepare(`UPDATE support_daily_report SET status='sending'
    WHERE day=? AND status='building' AND retry_at=? RETURNING day`).bind(key,lease).first();
  if(!sending)return;
  let status='unknown',retry=0;
  try{
    const response=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
      body:JSON.stringify({chat_id:recipient,protect_content:true,text,entities}),
    },beforeDelivery);
    const data=await response.json();
    if(data.ok && data.result?.message_id) status='sent';
    else if(data.ok===false){
      status='retry';
      retry=now+1000*Math.max(60,Number(data.parameters?.retry_after)||0);
    }
  }catch{ /* Telegram may already have accepted the message. Do not send twice. */ }
  await env.DB.prepare("UPDATE support_daily_report SET status=?,retry_at=? WHERE day=? AND status='sending'")
    .bind(status,retry,key).run();
  return status;
}
