import { memberFetch } from "../channelMembership.js";
import { books } from "./bookCampaignCopy.js";
import { matchesTelegram,previewRecipient } from "./bookPreviewFlow.js";
import { campaignId,returnId } from "./bookReturnPolicy.js";

const fa=s=>s.replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]);
const percent=(n,d)=>d?(n*100/d).toFixed(2).replace(".", "٫")+"٪":"—";

export async function returnReport(env,job) {
  const refresh={text:"🔄 گزارش مرحله دوم",callback_data:"P27R|second"};
  const options={protect_content:true,reply_markup:{inline_keyboard:[[refresh]]}};
  const title="📊 پروژه پادکست ۲۰۲۷ | مرحله دوم";
  if(!job) return {...options,text:title+"\nشروع برنامه‌ریزی‌شده ۳۱ دسامبر، ساعت ۱۱:۴۰ تهران\nفهرست در زمان اجرا آماده می‌شود."};
  const base=await env.DB.prepare("SELECT sent FROM telegram_broadcasts WHERE id=?").bind(campaignId).first();
  const exclusions=await env.DB.prepare(`SELECT COUNT(*) n FROM telegram_broadcast_chunks c,json_each(c.payload) r
    WHERE c.broadcast_id=? AND json_extract(r.value,'$.excluded')='clicked'`).bind(returnId).first();
  const clicks=await env.DB.prepare(`SELECT
    COUNT(DISTINCT CASE WHEN action='suggest' AND origin='second' THEN peer END) people,
    COUNT(CASE WHEN action='suggest' AND origin='second' THEN 1 END) taps,
    COUNT(DISTINCT CASE WHEN action IN ('ready','unsure') AND origin='start' THEN peer END) firstClicks,
    COUNT(DISTINCT CASE WHEN origin GLOB 'second*' AND result='voice' THEN peer END) voices,
    COUNT(DISTINCT CASE WHEN origin GLOB 'second*' AND result='text_intro' THEN peer END) fallback,
    COUNT(DISTINCT CASE WHEN origin GLOB 'second*' AND action='open' THEN peer END) chosen,
    COUNT(DISTINCT CASE WHEN origin GLOB 'second*' AND result IN ('audio','pdf') THEN peer END) recipients,
    COUNT(DISTINCT CASE WHEN origin GLOB 'second*' AND action='remind' THEN peer END) reminders
    FROM podcast27_events`).first();
  const perBook=await env.DB.prepare(`SELECT book,
    COUNT(DISTINCT CASE WHEN action='open' AND origin IN ('secondvoice','secondfallback') THEN peer END) topic,
    COUNT(DISTINCT CASE WHEN result='audio' THEN peer END) audio,
    COUNT(DISTINCT CASE WHEN result='pdf' THEN peer END) pdf,
    COUNT(DISTINCT CASE WHEN result IN ('audio','pdf') THEN peer END) recipients
    FROM podcast27_events WHERE origin GLOB 'second*' GROUP BY book`).all();
  const status={completed:"تکمیل شده",paused:"متوقف، نیازمند بررسی",cancelled:"لغو شده",running:"در حال ارسال"};
  const left=job.total-job.sent-job.blocked-job.failed-job.uncertain-job.skipped;
  const lines=[title,status[job.status]||"در انتظار","",
    "مخاطبان واجد شرایط در شروع "+job.total,
    "حذف از صف به دلیل کلیک جدید "+exclusions.n,
    "سایر موارد کنارگذاشته‌شده "+(job.skipped-exclusions.n),
    "مسدود یا غیرفعال "+job.blocked+" · ناموفق "+job.failed+" · نامشخص "+job.uncertain,
    "ارسال موفق "+job.sent+" · باقی‌مانده "+left,"",
    "دکمه پیام دوم "+clicks.people+" نفر · "+clicks.taps+" کلیک",
    "نرخ کلیک پیام دوم "+percent(clicks.people,job.sent)+" · پیام اول "+percent(clicks.firstClicks,base.sent),
    "ویس "+clicks.voices+" · متن جایگزین "+clicks.fallback,
    "انتخاب موضوع "+clicks.chosen+" · دریافت حداقل یک کتاب "+clicks.recipients,
    "درخواست یادآوری "+clicks.reminders];
  for(const [id,[,name]] of Object.entries(books)){
    const v=perBook.results.find(v=>v.book===id)||{};
    lines.push("",name+" · دریافت "+(v.recipients||0),
      "موضوع "+(v.topic||0)+" · صوتی "+(v.audio||0)+" · PDF "+(v.pdf||0));
  }
  lines.push("","آمار دریافت فقط مسیر دکمه پیام دوم را می‌شمارد. نرخ کلیک هر پیام بر مبنای ارسال موفق همان پیام است. مخاطبان و زمان انتشار دو پیام متفاوت‌اند.");
  return {...options,text:fa(lines.join("\n"))};
}

// Keep aggregate results in the verified owner's private chat. A cron tick
// and the parallel queue can finish together. Only the winner may notify.
export async function notifyReturnOwner(env,job) {
  if(job?.id!==returnId || job.notified || !["completed","paused"].includes(job.status)) return;
  const owner=await previewRecipient(env);
  if(!owner || job.owner_id!==owner || !await matchesTelegram(env,owner)) return;
  const data=await returnReport(env,job);
  const lock=await env.DB.prepare(`UPDATE telegram_broadcasts SET notified=2
    WHERE id=? AND owner_id=? AND status=? AND notified=0
    AND owner_id=(SELECT owner_id FROM telegram_broadcasts WHERE id=?)`)
    .bind(returnId,owner,job.status,campaignId).run();
  if(!lock.meta.changes) return;
  const res=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage",{
    method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(10000),
    body:JSON.stringify({...data,chat_id:owner})
  });
  const body=await res.json();
  const delivered=body.ok && body.result?.message_id && body.result.chat?.type==="private" && String(body.result.chat.id)===owner;
  if(delivered || body.ok===false) await env.DB.prepare("UPDATE telegram_broadcasts SET notified=? WHERE id=? AND notified=2")
    .bind(delivered?1:0,returnId).run();
}
