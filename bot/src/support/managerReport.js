import {businessDate,businessTime} from '../econ/dayClock.js';
import {readConfig,writeConfig} from '../content/channel.js';
import {OWNER_ID} from '../owner.js';
import {ensureFollowupSchema,followupResponders,policy,FOLLOWUP_MANAGER_HANDLES} from './followup.js';
import {ensureSupportRoutes} from './routes.js';
import {firstDelivery,joinRelay} from './completion.js';
import {deliverPrivateReport} from './privateReport.js';

export const MANAGER_REPORT_CRON='30 10 * * *';
const day=86400000;
const iso=ms=>new Date(ms).toISOString();
const fa=n=>n.toLocaleString('fa-IR');

// Recovery ticks always keep the original 14:00 boundary, even at 14:57.
export function managerReportSlot(now){
  const local=businessTime(new Date(now));
  if(!local.startsWith('14:'))return null;
  const end=(Math.floor(now/60000)-Number(local.slice(3)))*60000;
  return {start:end-day,end,key:'support-manager:'+businessDate(new Date(end))};
}

// One ticket, even for a split card, a photo, or five recipients. Older
// confirmed notices predate delivered_at, so use their referral timestamp.
export async function managerCounts(env,{start,end},managers){
  await ensureSupportRoutes(env);
  await ensureFollowupSchema(env);
  const {results}=await env.DB.prepare(`WITH notices AS (
    SELECT ticket_id,MIN(COALESCE(delivered_at,created_at)) AS notified
    FROM support_notice_jobs
    WHERE state='delivered' AND message_id IS NOT NULL AND COALESCE(delivered_at,created_at)<?
      AND NOT EXISTS (SELECT 1 FROM bot_config WHERE key='support_reply_preview_171'
        AND value=support_notice_jobs.ticket_id)
    GROUP BY ticket_id
  ), answers AS (
    SELECT j.manager_id,n.notified FROM notices n
    JOIN support_reply_delivery d ON d.message_id=(${firstDelivery('n.ticket_id')})
    ${joinRelay}
    WHERE d.delivered_at>=? AND d.delivered_at<?
  )
  SELECT m.value AS id,(SELECT COUNT(*) FROM notices WHERE notified>=?) AS total,
    COUNT(CASE WHEN a.notified>=? THEN 1 END) AS answered,
    COUNT(CASE WHEN a.notified<? THEN 1 END) AS earlier
  FROM json_each(?) m LEFT JOIN answers a ON a.manager_id=m.value GROUP BY m.value`)
    .bind(iso(end),iso(start),iso(end),iso(start),iso(start),iso(start),
      JSON.stringify(managers.map(m=>String(m.id)))).all();
  return new Map(results.map(row=>[row.id,row]));
}

const border='🔴 🔴 🔴 🔴 🔴';
const title='توجه، توجه | گزارش روزانهٔ پشتیبانی';

export function managerReportText(label,{total,answered,earlier}){
  const lines=[
    border,title,'',
    'سلام '+label+' عزیز، امیدوارم روز خوبی داشته باشید 🌷',
    '',
    total ? '📬 از ساعت ۱۴ دیروز تا ۱۴ امروز، '+fa(total)+' پیام جدید به تیم پشتیبانی رسید.' :
      '📬 از ساعت ۱۴ دیروز تا ۱۴ امروز، پیام جدیدی به تیم پشتیبانی نرسید.',
  ];
  if(answered)lines.push('شما به '+fa(answered)+' مورد از این پیام‌ها پاسخ دادید. 🙌');
  else if(total)lines.push('تعداد پاسخ‌های شما به پیام‌های جدید · ۰');
  if(earlier)lines.push('پاسخ شما به پیام‌های روزهای قبل · '+fa(earlier));
  lines.push('','🌱 ممنون می‌شم سؤال و جواب‌های مناسب برای آموزش هوش مصنوعی رو بدون مشخصات کاربر برای آقای حسینی بفرستید تا پیام‌های تکراری کمتری به شما برسه.');
  lines.push('','ممنونم از همکاریت. سپاسگزارتم. 💚');
  lines.push('',border);
  return lines.join('\n');
}

// Display names are private and never determine report recipients. Bind once
// to verified numeric accounts so changes in rank or handle cannot move a name.
const namesKey='support_report_names_v1';
const validName=s=>typeof s==='string' && s.length<=40 && /^\p{L}+(?:[ \u200c]\p{L}+)*$/u.test(s);
async function reportNames(env){
  let names;
  try{names=JSON.parse(await readConfig(env,namesKey));}catch{return {};}
  return names && typeof names==='object' && !Array.isArray(names) ? names : {};
}
const greetingLabel=(names,id)=>validName(names[id])?names[id]:'همکار';

export async function setManagerReportNames(env,input){
  const managers=await followupResponders(env);
  if(managers.length!==FOLLOWUP_MANAGER_HANDLES.length+1 || !input || typeof input!=='object' ||
    Array.isArray(input) || Object.keys(input).length!==managers.length)
    return {ok:false,reason:'invalid_roster'};
  const names={};
  for(const m of managers){
    const key=m.id===OWNER_ID?'owner':m.username;
    if(!Object.hasOwn(input,key) || !validName(input[key]))return {ok:false,reason:'invalid_name'};
    names[m.id]=input[key];
  }
  await writeConfig(env,namesKey,JSON.stringify(names));
  const saved=await reportNames(env);
  const verified=managers.filter(m=>saved[m.id]===names[m.id]).length;
  return {ok:verified===managers.length,verified};
}

export async function sendManagerReports(env,now=Date.now()){
  const slot=managerReportSlot(now);
  if(!slot || !await policy(env))return;
  const managers=await followupResponders(env);
  // Share one snapshot and only read it if a recipient still needs a report.
  let snapshot;
  const results=await Promise.allSettled(managers.map(manager=>deliverPrivateReport(env,{
    key:slot.key+':'+manager.id,now,recipient:manager.id,
    // Telegram entity offsets use UTF-16 code units, just like JS string.length.
    entities:[{type:'bold',offset:border.length+1,length:title.length}],
    buildText:async()=>{
      snapshot??=Promise.all([managerCounts(env,slot,managers),reportNames(env)]);
      const [counts,names]=await snapshot;
      return managerReportText(greetingLabel(names,manager.id),counts.get(manager.id));
    },
    beforeDelivery:async()=>{
      const allowed=await policy(env) && (await followupResponders(env)).some(m=>m.id===manager.id);
      return {ok:!!allowed};
    },
  })));
  if(results.some(r=>r.status==='rejected'||r.value==='unknown'))
    console.error('Private support report incomplete or unconfirmed');
  return {sent:results.filter(r=>r.value==='sent').length};
}

// Authenticated operations check. Exercise the production query without
// returning names or individual statistics, or sending any test messages.
export async function managerReportStatus(env,now=Date.now()){
  const managers=await followupResponders(env);
  const counts=await managerCounts(env,{start:now-day,end:now},managers);
  const rows=[...counts.values()];
  const names=await reportNames(env);
  return {time:'14:00',zone:'Asia/Tehran',frequency:'daily',recipients:rows.length,
    personalized:managers.filter(m=>validName(names[m.id])).length,
    consistent:rows.length===managers.length && rows.length>0 &&
      rows.every(r=>r.total===rows[0].total) && rows.reduce((sum,r)=>sum+r.answered,0)<=rows[0].total};
}
