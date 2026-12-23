import {sealAdminResult} from '../admin/aiAudit.js';
import {OWNER_ID} from '../owner.js';
import {ensureLogSchema} from '../ai/log.js';
import {memberFetch} from '../channelMembership.js';
import {waitSupportSlot} from './routes.js';

// Fixed dates keep this ten-day trial from restarting on redeploy or cold starts.
const day=86400000;
export const firstReport=Date.parse('2026-12-21T15:00:00+03:30');
const days=10;
const iso=ms=>new Date(ms).toISOString();
const label=ms=>iso(ms+210*60000).slice(0,10);
export const qualitySchedule={start:label(firstReport),end:label(firstReport+(days-1)*day),
  days,time:'15:00',zone:'Asia/Tehran',recipient:'primary_owner_only'};

export function qualitySlot(now){
  const n=Math.floor((now-firstReport)/day);
  if(!Number.isFinite(n)||n<0||n>=days)return null;
  const end=firstReport+n*day;
  // A missed trigger may recover within the afternoon, never as an old report next day.
  if(now-end>=2*3600000)return null;
  return {index:n+1,start:end-day,end,key:'support-quality:'+label(end)};
}

// Count creation events, never the CRM mirror, reminder cards or five delivery jobs.
// An escalation after a lesson can be created on a different day from the original question.
export async function qualityCounts(env,{start,end}){
  await ensureLogSchema(env);
  const from=iso(start),to=iso(end);
  return env.DB.prepare(`WITH questions AS (
    SELECT telegram_user_id, vote, reason, CASE
      WHEN needs_human=1 THEN 'human'
      WHEN reason='off_topic' THEN 'outside'
      WHEN reason IN ('clarify','reviewed_context','policy_guard','social') THEN 'context'
      WHEN reason IN ('no_answer','unavailable','legacy_referral','ai_flagged_sensitive')
        OR trim(coalesce(answer,''))='' OR confidence<0.7 OR confidence>1 THEN 'uncertain'
      ELSE 'direct' END AS kind
    FROM ai_log WHERE created_at>=? AND created_at<?
      AND telegram_user_id GLOB '[1-9]*' AND telegram_user_id NOT GLOB '*[^0-9]*'
      AND trim(coalesce(question,''))<>'' AND lower(trim(question)) NOT IN ('/support','/support@sobhansamadiacademy_bot')
  )
  SELECT count(*) AS total,count(DISTINCT telegram_user_id) AS users,
    count(CASE WHEN kind='human' THEN 1 END) AS human,
    count(CASE WHEN kind='direct' THEN 1 END) AS direct,
    count(CASE WHEN kind='direct' AND reason='approved' THEN 1 END) AS approved,
    count(CASE WHEN kind='uncertain' THEN 1 END) AS uncertain,
    count(CASE WHEN kind='context' THEN 1 END) AS context,
    count(CASE WHEN kind='outside' THEN 1 END) AS outside,
    count(CASE WHEN kind='direct' AND vote=1 THEN 1 END) AS up,
    count(CASE WHEN kind='direct' AND vote=-1 THEN 1 END) AS down,
    (SELECT count(*) FROM support_tickets WHERE created_at>=? AND created_at<?
      AND ticket_id GLOB 'TCK-SUP-*' AND lower(trim(coalesce(message,''))) NOT IN ('/support','/support@sobhansamadiacademy_bot')) AS tickets
    FROM questions`).bind(from,to,from,to).first();
}

const fa=n=>Number(n).toLocaleString('fa-IR');
const tehran=ms=>iso(ms+210*60000).slice(0,16).replace('T',' ');
export function qualityText(slot,r){
  const rate=r.total ? (100*r.direct/r.total).toLocaleString('fa-IR',{maximumFractionDigits:1})+'٪' : null;

  return [
    '📊 گزارش پشتیبانی و پاسخ‌گویی ربات · '+(slot.preview?'۲۴ ساعت گذشته':'روز '+fa(slot.index)+' از '+fa(days)),
    slot.preview ? tehran(slot.start)+' تا '+tehran(slot.end)+' به وقت تهران' :
      label(slot.start)+' تا '+label(slot.end)+' · ساعت ۱۵ تا ۱۵ تهران',
    '',
    '📩 پیام‌های جدید ثبت‌شده برای پشتیبانی · '+fa(r.tickets),
    'پیگیری‌های جدید هم حساب شده‌اند. ارسال به پنج مدیر فقط یک پیام محسوب می‌شود.',
    '',
    '💬 '+fa(r.total)+' پرسش متنی از '+fa(r.users)+' نفر',
    '✅ پاسخ مستقیم ربات · '+fa(r.direct)+(slot.preview && rate?' از '+fa(r.total)+' پرسش ('+rate+')':''),
    'از این تعداد، پاسخ آمادهٔ تأییدشدهٔ آکادمی · '+fa(r.approved),
    '🟡 پاسخ نامطمئن یا ناقص · '+fa(r.uncertain),
    '💬 راهنمای ادامهٔ گفتگو یا درخواست توضیح · '+fa(r.context),
    '🔔 نیازمند بررسی انسانی · '+fa(r.human),
    'خارج از موضوع · '+fa(r.outside),
    '',
    'بازخورد به پاسخ‌های مستقیم',
    '👍 مفید · '+fa(r.up)+'     👎 غیرمفید · '+fa(r.down)+'     بدون رأی · '+fa(r.direct-r.up-r.down),
    'رأی مفید، نظر کاربر است. درستی پاسخ‌ها به‌طور مستقل ارزیابی نشده است.',
  ].join('\n');
}

export async function sendQualityReport(env,now=Date.now()){
  const slot=qualitySlot(now);
  if(!slot)return;
  return deliverQuality(env,slot,now);
}

// Independent from the 10 scheduled days. Only the server chooses the window
// and private recipient. Encrypt the exact aggregate before any Telegram send.
export async function previewQuality(env,params,now=Date.now()){
  const slot={start:now-day,end:now,key:'support-preview:'+tehran(now).slice(0,10),preview:true};
  const counts=await qualityCounts(env,slot);
  const sealed=await sealAdminResult(params,{start:iso(slot.start),end:iso(now),counts});
  const status=await deliverQuality(env,slot,now,counts);
  return {...sealed,ok:status==='sent',status:status||'not_sent'};
}

async function deliverQuality(env,slot,now,counts){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_daily_report
    (day TEXT PRIMARY KEY, status TEXT NOT NULL, retry_at INTEGER NOT NULL)`).run();
  const lease=now+120000;
  const claim=await env.DB.prepare(`INSERT INTO support_daily_report VALUES(?,'building',?)
    ON CONFLICT(day) DO UPDATE SET status='building',retry_at=excluded.retry_at
    WHERE status IN ('building','retry') AND retry_at<=? RETURNING day`).bind(slot.key,lease,now).first();
  if(!claim)return;
  const text=qualityText(slot,counts??await qualityCounts(env,slot));
  if(!await waitSupportSlot(env,OWNER_ID))return;
  const sending=await env.DB.prepare(`UPDATE support_daily_report SET status='sending'
    WHERE day=? AND status='building' AND retry_at=? RETURNING day`).bind(slot.key,lease).first();
  if(!sending)return;
  let status='unknown',retry=0;
  try{
    const response=await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
      body:JSON.stringify({chat_id:OWNER_ID,protect_content:true,text}),
    });
    const data=await response.json();
    if(data.ok && data.result?.message_id) status='sent';
    else if(data.ok===false){
      status='retry';
      retry=now+1000*Math.max(60,Number(data.parameters?.retry_after)||0);
    }
  }catch{ /* Telegram may already have accepted the message. Do not send twice. */ }
  await env.DB.prepare("UPDATE support_daily_report SET status=?,retry_at=? WHERE day=? AND status='sending'")
    .bind(status,retry,slot.key).run();
  return status;
}
