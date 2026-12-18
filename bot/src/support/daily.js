import { InputFile } from 'grammy';
import { ensureLogSchema } from '../ai/log.js';
import { topicOf, groupKey } from '../commands/unanswered.js';
import { buildWorkbook } from '../xlsx.js';
import { OWNER_ID } from '../owner.js';
import { memberFetch } from '../channelMembership.js';
import { bareSupport } from './entry.js';

const offset = 210 * 60000; // Tehran, UTC+03:30
const dayMs = 86400000;
const local = ms => new Date(ms + offset).toISOString();
const redact = text => String(text || '')
  .replace(/(?:password|investor pass|رمز|پسورد|کد تأیید|کد تایید)\s*[:：=]\s*[^\n]+/gi, '[محرمانه]')
  .replace(/(?:https?:\/\/)?t\.me\/\w+|@[a-z0-9_]{4,}|[\w.+-]+@[\w.-]+/gi, '[خصوصی]')
  .replace(/(?:\+?[\d۰-۹٠-٩][ -]?){7,}/g, '[عدد خصوصی]')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

const reasons = {
  after_video: 'سؤال پس از تماشای ویدیو', personal_case:'بررسی شخصی', unavailable:'اختلال پاسخ‌گویی',
  ai_flagged_sensitive:'نیاز به بررسی', legacy_referral:'راهنمای قدیمی', no_answer:'بدون پاسخ',
  troubleshooting:'عیب‌یابی متاتریدر', approved:'پاسخ تأییدشده', reviewed_context:'راهنمای ادامهٔ گفت‌وگو',
  off_topic:'خارج از موضوع', clarify:'نیاز به توضیح بیشتر',
};

export function questionWorkbook(rows, day) {
  const messages = rows.filter(r => !bareSupport(r.question));
  const groups = new Map(), topics = new Map();
  let referred=0, down=0, up=0;
  const detail = messages.map(r => {
    const question = redact(r.question), topic = topicOf(question);
    const stats = topics.get(topic) || [0,0,0,0];
    stats[0]++;
    if (r.needs_human) {referred++;stats[1]++;}
    if (r.vote === 1) {up++;stats[2]++;}
    if (r.vote === -1) {down++;stats[3]++;}
    topics.set(topic, stats);
    if (r.needs_human || r.vote === -1) {
      const key = groupKey(question) || question;
      const entry = groups.get(key) || {topic,question,count:0,users:new Set(),refs:[]};
      entry.count++;
      entry.users.add(r.telegram_user_id);
      entry.refs.push(r.id);
      groups.set(key,entry);
    }
    return [r.id,local(Date.parse(r.created_at)).slice(11,19),topic,question,redact(r.answer),
      reasons[r.reason] || (r.needs_human ? 'نیاز به بررسی' : 'پاسخ خودکار'),
      r.vote === 1 ? 'مثبت' : r.vote === -1 ? 'منفی' : 'بدون رأی'];
  });
  const sheet = (name, headers, widths, data) => ({name,headers,widths,rows:data,
    freezeRows:1,rightToLeft:true,autoFilter:true});
  const priority = [...groups.values()].sort((a,b)=>b.count-a.count)
    .map(g=>[g.topic,g.question,g.count,g.users.size,g.refs.join('، '),'']);
  const breakdown = [...topics].sort((a,b)=>b[1][0]-a[1][0]).map(([topic,counts])=>[topic,...counts]);
  const bytes = buildWorkbook([
    sheet('نیازمند بررسی',['دسته پیشنهادی','سؤال','تکرار','افراد','ردیف‌های گزارش','پاسخ پیشنهادی شما'],[24,70,10,10,24,65],priority),
    sheet('همه پرسش‌ها',['ردیف','ساعت تهران','دسته پیشنهادی','سؤال','پاسخ نمایش‌داده‌شده','وضعیت','بازخورد'],[10,14,25,65,85,27,15],detail),
    sheet('موضوعات',['دسته پیشنهادی','کل','نیاز به بررسی','مثبت','منفی'],[32,12,18,12,12],breakdown),
  ]);
  const caption = ['📋 گزارش پرسش‌ها · ' + day + ' به وقت تهران',
    messages.length + ' پیام از ' + new Set(messages.map(m=>m.telegram_user_id)).size + ' کاربر',
    'نیاز به بررسی ' + referred + ' · رأی منفی ' + down + ' · رأی مثبت ' + up,
    'پرسش‌های متمایز برای بررسی ' + groups.size,
    'شماره ردیف و پاسخ پیشنهادی را برای تکمیل دانش نگه دارید.'].join('\n');
  return {bytes,caption,filename:'questions-'+day+'.xlsx'};
}

async function readReport(env, start, end) {
  await ensureLogSchema(env);
  const rows = [];
  let page;
  do {
    page = (await env.DB.prepare(`SELECT id,telegram_user_id,question,answer,needs_human,reason,vote,created_at
      FROM ai_log WHERE created_at>=? AND created_at<? AND id>? ORDER BY id LIMIT 200`)
      .bind(new Date(start).toISOString(),new Date(end).toISOString(),rows.at(-1)?.id || 0).all()).results;
    rows.push(...page);
  } while (page.length===200);
  return questionWorkbook(rows,local(start).slice(0,10));
}

export async function dailyQuestions(ctx) {
  if (ctx.chat?.type!=='private' || String(ctx.chat.id)!==OWNER_ID || String(ctx.from?.id)!==OWNER_ID) return;
  const now = Date.now(), today = Math.floor((now+offset)/dayMs)*dayMs-offset;
  const yesterday = String(ctx.match || '').trim()==='yesterday';
  const report = await readReport(ctx.env,yesterday ? today-dayMs : today,yesterday ? today : now);
  await ctx.replyWithDocument(new InputFile(report.bytes,report.filename),{caption:report.caption,protect_content:true});
}

// First sweep after Tehran midnight (also catches yesterday on initial rollout).
// A Telegram timeout is ambiguous. Don't blindly resend a private workbook.
export async function sendQuestionReport(env, now=Date.now()) {
  const end = Math.floor((now+offset)/dayMs)*dayMs-offset;
  const day = local(end-dayMs).slice(0,10);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_daily_report
    (day TEXT PRIMARY KEY, status TEXT NOT NULL, retry_at INTEGER NOT NULL)`).run();
  const claim = await env.DB.prepare(`INSERT INTO support_daily_report VALUES(?,'building',?)
    ON CONFLICT(day) DO UPDATE SET status='building',retry_at=excluded.retry_at
    WHERE status IN ('building','retry') AND retry_at<=? RETURNING day`).bind(day,now+240000,now).first();
  if (!claim) return;
  const {bytes,caption,filename} = await readReport(env,end-dayMs,end);
  const body = new FormData();
  body.set('chat_id',OWNER_ID);
  body.set('protect_content','true');
  body.set('caption',caption);
  body.set('document',new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),filename);
  const set = (status, retryAt=0) => env.DB.prepare('UPDATE support_daily_report SET status=?,retry_at=? WHERE day=?')
    .bind(status,retryAt,day).run();
  await set('sending');
  try {
    const response = await memberFetch(env,'https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendDocument',
      {method:'POST',body,signal:AbortSignal.timeout(25000)});
    const sent = await response.json();
    if (sent.ok) await set('sent');
    else await set('retry', now+1000*Math.max(300,Number(sent.parameters?.retry_after)||0));
  } catch {
    await set('unknown');
    console.error('Question report delivery uncertain');
  }
}
