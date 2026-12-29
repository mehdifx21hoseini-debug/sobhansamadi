import { returnReport } from "./bookReturnReport.js";
import { returnId } from "./bookReturnPolicy.js";
import { getBroadcast, remaining } from "../broadcast/store.js";
import { books } from "./bookCampaignCopy.js";
import { previewRecipient, matchesTelegram } from "./bookPreviewFlow.js";
import { campaignId, bookIds, receipt } from "./bookCampaignStore.js";
import { memberFetch } from "../channelMembership.js";

const actions={
  ready:"آره، کاملاً آماده‌ام",unsure:"هنوز مطمئن نیستم",continue:"پیشنهادت رو بدونم",retry:"تلاش دوباره برای ویس",
  open:"انتخاب کتاب",again:"انتخاب دوباره با چالش",list:"سایر کتاب‌ها",audio:"صوت کامل",pdf:"PDF",
  remind:"یادآوری",cancel:"لغو یادآوری",great:"شروع کردم",reading:"در حال مطالعه",later:"فرصت نکردم",
  other:"مناسبم نبود",note:"نوشتن نکته",takeaway:"نکتهٔ ثبت‌شده"
};
const places={start:"شروع",unsure:"تردید",voice:"ویس",fallback:"متن",list:"فهرست",card:"معرفی",
  audio:"صوت",pdf:"PDF",survey:"پیگیری",remind:"یادآوری",...Object.fromEntries(
    ["great","reading","later","other","cancel","note"].map(k=>[k,actions[k]]))};
const label=a=>actions[a]||("ادامه از قسمت "+(Number(a.slice(6))+1));
const fa=text=>text.replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]);

// Compute the union before grouping by format. A PDF and a full audio series
// count as two successful deliveries but only one person for that book.
export async function bookFigures(env,book="00"){
  const detail=book!=="00";
  const where=detail?"WHERE book=?":"";
  const bind=sql=>env.DB.prepare(sql).bind(...(detail?[book]:[]));
  const views=await bind(`SELECT action,origin,COUNT(*) taps,COUNT(DISTINCT peer) people
    FROM podcast27_events ${where} GROUP BY action,origin ORDER BY action,origin`).all();
  const summary=await bind(`SELECT COUNT(DISTINCT CASE WHEN action!='takeaway' THEN peer END) participants,
    COUNT(DISTINCT CASE WHEN result='voice' THEN peer END) voices,
    COUNT(DISTINCT CASE WHEN result='text_intro' THEN peer END) fallback,
    COUNT(DISTINCT CASE WHEN result='card' THEN peer END) cards,
    COUNT(DISTINCT CASE WHEN action IN ('great','reading','later','other') THEN peer END) feedback,
    COUNT(DISTINCT CASE WHEN action='takeaway' THEN peer END) notes,
    COUNT(DISTINCT CASE WHEN result IN ('audio','pdf') THEN peer END) recipients,
    COUNT(CASE WHEN result IN ('failed','partial','uncertain') THEN 1 END) issues,
    COUNT(CASE WHEN result='pending' THEN 1 END) pending
    FROM podcast27_events ${where}`).first();
  const byBook=await env.DB.prepare(`SELECT book,
    COUNT(DISTINCT CASE WHEN action='open' THEN peer END) chosen,
    COUNT(DISTINCT CASE WHEN result='audio' THEN peer END) audio,
    COUNT(DISTINCT CASE WHEN result='pdf' THEN peer END) pdf,
    COUNT(DISTINCT CASE WHEN result IN ('audio','pdf') THEN peer END) recipients
    FROM podcast27_events GROUP BY book`).all();
  const due=await bind(`SELECT state,COUNT(DISTINCT peer) n FROM podcast27_due ${where} GROUP BY state`).all();
  return {summary,views:views.results,books:Object.fromEntries(byBook.results.map(r=>[r.book,r])),
    reminders:Object.fromEntries(due.results.map(r=>[r.state,r.n]))};
}
const reportButton=(key,text)=>({text,callback_data:"P27R|"+key});
async function report(env,job,key) {
  const {summary:s,views,books:counts,reminders:d}=await bookFigures(env,key);
  const main=key==="00";
  const lines=["📊 پروژه پادکست ۲۰۲۷",main?"گزارش کل کمپین":books[key][1]];
  if(main){
    const state={running:"در حال ارسال",completed:"تمام شده",paused:"متوقف",cancelled:"لغو شده"};
    lines.push("",(state[job.status]||"در صف")+" · کل فهرست "+job.total,
      "ارسال موفق "+job.sent+" · باقی‌مانده "+remaining(job),
      "غیرعضو "+job.skipped+" · مسدود یا غیرفعال "+job.blocked,
      "ناموفق "+job.failed+" · نامشخص "+job.uncertain,"",
      "افراد دارای تعامل "+s.participants,
      "دریافت ویس "+s.voices+" · دریافت متن جایگزین "+s.fallback,
      "دریافت معرفی کتاب "+s.cards,"دریافت حداقل یک کتاب "+s.recipients);
  }
  for(const id of main?bookIds:[key]){
    const n=counts[id]||{};
    lines.push("",(main?books[id][1]+" · ":"")+"انتخاب "+(n.chosen||0),
      "صوت "+(n.audio||0)+" · PDF "+(n.pdf||0)+" · هر دو "+((n.audio||0)+(n.pdf||0)-(n.recipients||0))+" · مجموع یکتا "+(n.recipients||0));
  }
  lines.push("","افراد یکتا / تعداد دفعات");
  if(main){
    for(const action of ["ready","unsure","continue","retry"]){
      const r=views.find(v=>v.action===action);
      lines.push(actions[action]+"  "+(r?.people||0)+" / "+(r?.taps||0));
    }
  }else{
    for(const r of views) {
      const source=r.origin.replace(/^second/,"");
      lines.push(label(r.action)+" از "+(places[source]||source)+(source===r.origin?"":" (مرحله دوم)")+"  "+r.people+" / "+r.taps);
    }
    lines.push("دکمه‌های بدون کلیک نمایش داده نمی‌شن.");
  }
  lines.push("","یادآوری فعال "+(d.waiting||0)+" · ارسال‌شده "+(d.sent||0),
    "بازخورد "+s.feedback+" · ثبت نکته "+s.notes,
    "درخواست‌های ناقص یا ناموفق "+s.issues+" · در حال بررسی "+s.pending,
    "دریافت بر اساس تأیید ارسال تلگرامه. باز کردن یا شنیدن فایل قابل سنجش نیست.",
    "برای جزئیات دکمه‌ها، یک کتاب رو انتخاب کنید.");
  return {text:fa(lines.join("\n")),protect_content:true,reply_markup:{inline_keyboard:[
    [reportButton("00","📊 گزارش کل"),reportButton(key,"🔄 به‌روزرسانی")],
    [reportButton("second","📊 گزارش مرحله دوم")],
    ...bookIds.map(id=>[reportButton(id,books[id][1])])
  ]}};
}

export async function privateCampaignReport(ctx){
  const query=ctx.callbackQuery;
  if(query) await ctx.answerCallbackQuery().catch(()=>{});
  if(ctx.chat?.type!=="private" || ctx.chat.id!==ctx.from?.id || ctx.message?.business_connection_id ||
    (query && (query.message?.chat?.id!==ctx.chat.id || query.message.business_connection_id))) return;
  const key=query ? query.data.slice(5) : "00";
  if(!["00","second",...bookIds].includes(key)) return;
  const peer=String(ctx.chat.id);
  if(peer!==await previewRecipient(ctx.env)) return;
  const job=await getBroadcast(ctx.env,campaignId);
  if(!job || job.owner_id!==peer) return;
  const {text,...opts}=key==="second"
    ? await returnReport(ctx.env,await getBroadcast(ctx.env,returnId))
    : await report(ctx.env,job,key);
  return ctx.reply(text,opts);
}

// Only the job owner can receive figures. The operations log is public.
export async function sendCampaignReport(env){
  const job=await getBroadcast(env,campaignId);
  const peer=await previewRecipient(env);
  if(!job || !peer || job.owner_id!==peer || !await matchesTelegram(env,peer)) return false;
  const response=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage",{
    method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(10000),
    body:JSON.stringify({chat_id:peer,...await report(env,job,"00")})
  });
  const r=await response.json();
  return !!(r.ok && receipt(r.result,peer));
}
