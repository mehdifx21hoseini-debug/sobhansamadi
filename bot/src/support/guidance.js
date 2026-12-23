import {needsSpecialist,clarification} from './triage.js';
import { expertTopic, formatExpertAnswer } from '../ai/expertHelp.js';
import { resolveSection } from '../content/sectionText.js';

const lessons = {
  expert: ['SSProX', 'EXPERT_VIDEOS'],
  deposit: ['واریز و برداشت', 'BROKER_VID|DEPOSIT'],
  signup: ['ثبت‌نام در بروکر', 'BROKER_VID|SIGNUP'],
};
export const RETRY = 'الان امکان بررسی سؤال شما رو ندارم. لطفاً چند دقیقه دیگه همین‌جا دوباره بپرسید.';
const studentQuestion = 'بزرگوار، شما دانشجوی مجموعه آموزشی پیشرفته هستید؟';
const normalize = text => String(text || '').replaceAll('ي','ی').replaceAll('ك','ک').replace(/[\s‌]+/g,' ').trim();

export async function contactGuidance(env) {
  const { text } = await resolveSection(env, 'CONTACT');
  const lines = text.replace(/<[^>]*>/g, '').split('\n').map(s => s.trim());
  const phones = lines.flatMap(line => line.match(/(?:[۰٠0]|\+[۹٩9][۸٨8])(?:[ ()-]*[\d۰-۹٠-٩]){10}/g) || []);
  const hours = lines.find(s => /شنبه|جمعه|هر روز|همه روز/.test(s) && /[\d۰-۹٠-٩]/.test(s));
  return [
    'سلام بزرگوار، وقتتون بخیر 🌹',
    'برای این موضوع لطفاً به پشتیبانی آکادمی پیام بدید تا همکارانم راهنمایی‌تون کنن.\n@sobhansforex',
    phones.length && '☎️ ' + [...new Set(phones)].join('\n'),
    phones.length && hours && '🕐 ' + hours,
  ].filter(Boolean).join('\n\n');
}

function lessonFor(q) {
  if (expertTopic(q) && !/واریز|برداشت|ثبت نام.*بروکر/.test(q)) return 'expert';
  if (/واریز|برداشت|تتر|usdt|bep20|trc20/i.test(q)) return 'deposit';
  if (/ثبت ?نام.*بروکر|بروکر.*ثبت ?نام|افتتاح حساب.*بروکر/.test(q)) return 'signup';
}

const watched = q => /(?:وید[یئ]و|فیلم|آموزش).{0,45} (?:دیدم|نگاه کردم|تماشا کردم|مشاهده کردم|دیدمش)|^(?:دیدم|دیدمش|نگاه کردم|تماشا کردم|مشاهده کردم)(?: |$|[،.])/.test(q);
const personal = q => needsSpecialist(q) || /شکایت|بازگشت وجه|برگشت پول|تراکنش ناموفق|کسر شد|واریز نشد|بلوکه|مسدود|لایسنس.*(?:خراب|باطل|فعال نشد)|هک شد|(?:تراکنش|واریز|برداشت|پول|مبلغ|تتر|وجه).*(?:نرسید|نیومد|انجام نشد|گیر کرده|پیگیری|ننشست|نتونستم پس بگیرم)/.test(q);
const oldReferral = /نیاز به بررسی بیشتر|به بررسی بیشتر(?:ی)? نیاز|از منتور|منتورتون|با منتور|به منتور|منتور خود|منتور اختصاصی|من دستیار هوش مصنوعی|\/support\b|@(?:sobhansforex|samadiforex)\b|(?:۲۴|24) ساعت کاری|(?:پشتیبانی|تیم آکادمی).{0,32}(?:ارسال شد|ارجاع|منتقل شد)|(?:تیکت|درخواست شما).{0,16}ثبت شد|(?:۰۹۱۲۱۵۷۵۵۶۹|09121575569)|(?:با |به )?(?:منتور(?:تون| خود|تان)|پشتیبانی آکادمی).{0,45}(?:بپرس|تماس|مطرح|در میان|ارتباط|اشتراک|مراجعه)/i;

function stage(lesson, step, answer) {
  return { lesson, step, answer, token: crypto.randomUUID().slice(0, 12), expires: Date.now() + 86400000 };
}
export function guideRows(guide) {
  if (!guide?.lesson || !lessons[guide.lesson]) return [];
  const button = (text, value) => ({text, callback_data: 'QGUIDE:' + guide.token + ':' + value});
  if (guide.step === 'student') return [[button('بله', 'yes'), button('خیر', 'no')]];
  const [name, callback_data] = lessons[guide.lesson];
  const rows = [[{text: '🎬 آموزش ' + name, callback_data}]];
  if (guide.step === 'video') rows.push([button('ویدیو رو دیدم، هنوز سؤال دارم', 'watched')]);
  return rows;
}
export function guideReply(guide, input) {
  if (!guide || guide.expires <= Date.now() || !lessons[guide.lesson]) return null;
  const q = normalize(input).replace(/[.!،؟]+/g,' ').replace(/ +/g,' ').trim();
  if (guide.step === 'video' && (q === 'watched' || (watched(q) && !personal(q) && !lessonFor(q) && /نفهمیدم|متوجه نشدم|حل نشد|هنوز (?:سوال|سؤال|مشکل) دارم|نشد/.test(q)))) {
    return stage(guide.lesson, 'student', studentQuestion);
  }
  if (guide.step !== 'student') return null;
  if (/^(?:نمی ?دونم|مطمئن نیستم|شاید)$/.test(q)) return stage(guide.lesson, 'student', 'اگر در مجموعه آموزشی پیشرفته ثبت‌نام کردید «بله» رو بزنید. در غیر این صورت «خیر» رو انتخاب کنید.');
  if (/^(?:yes|بله|بلی|آره|اره|هستم|دانشجو هستم|بله هستم|بله دانشجو هستم|بله دانشجوتون هستم)$/i.test(q)) {
    return {answer:'بزرگوار، لطفاً همین سؤال و بخشی از آموزش که براتون مبهم بوده رو با منتور خودتون مطرح کنید تا کامل راهنمایی‌تون کنه.'};
  }
  if (/^(?:no|خیر|نه|نیستم|دانشجو نیستم|نه نیستم|خیر نیستم|نه دانشجو نیستم)$/i.test(q)) {
    return stage(guide.lesson, 'review', 'بزرگوار، مراحل رو در ویدیوی آموزش ' + lessons[guide.lesson][0] + ' کامل توضیح دادیم. لطفاً یک بار دیگه همون بخش رو ببینید. اگر سؤالی موند، بگید دقیقاً کدوم مرحله براتون مبهمه تا همین‌جا راهنمایی‌تون کنم.');
  }
  return null;
}

export async function guidance(env, result, question, previous) {
  const q = normalize(question);
  if (/^(?:سلام )?(?:می ?خوام |می ?خواهم )?مستقیم (?:صحبت|تماس) (?:کنم|بگیرم)[ ؟.!]*$/.test(q)) {
    return {answer:await contactGuidance(env),needsHuman:true,reason:'personal_case'};
  }
  if (personal(q) && !(result?.approvedId && result.needsHuman))
    return {answer:await contactGuidance(env),needsHuman:true,reason:'personal_case'};
  if (result?.reason==='policy' || result?.reason==='social' || result?.intent==='menu') return result;
  const answer = formatExpertAnswer(question,String(result?.answer || '').trim());
  // Only local reviewed text can bypass the legacy referral rewrite.
  // Never take an approvedId or the routing decision from model output.
  if (result?.approvedId && answer) {
    if (result.needsHuman) return result;
    const topic = result.intent === 'اکسپرت SSProX' ? 'expert'
      : result.intent === 'واریز و برداشت' ? 'deposit'
      : result.intent === 'ثبت‌نام بروکر' ? 'signup' : null;
    if (!topic) return result;
    if (watched(q) && /نفهمیدم|متوجه نشدم|حل نشد|هنوز مشکل/.test(q))
      return {...result, ...stage(topic,'student',studentQuestion),needsHuman:true,reason:'after_video'};
    return {...result, ...stage(topic,'video',answer)};
  }
  const stale = oldReferral.test(answer);
  const needsHuman = !result || !!result.needsHuman || !answer || stale;
  const base = {...result, answer, needsHuman, reason: result?.reason || (!result ? 'unavailable' : stale ? 'legacy_referral' : needsHuman ? 'no_answer' : '')};
  if (result?.isOffTopic && !needsHuman) return base;
  // Account-specific cases must not be bounced back to a tutorial.

  const active = previous?.expires > Date.now() ? previous : null;
  const continuation = /نفهمیدم|متوجه نشدم|هنوز|دوباره|همون|حل نشد|مشکل دارم|نشد|نشده|کدوم مرحله|درست نشد/.test(q);
  const explicitSwitch = /دوره|قیمت|لایسنس|لاینسس|پشتیبانی|تقویم|منتور|کتاب|پادکست/.test(q);
  const lesson = lessonFor(q) || (!explicitSwitch && (watched(q) || continuation || (active?.step==='review' && needsHuman && q.length<28 && /ببینم|کجا|مرحله|چطور/.test(q))) ? active?.lesson : null);
  if (!lesson && watched(q) && continuation) {
    return {...stage(null, 'topic', 'بزرگوار، کدوم ویدیو رو دیدید و کدوم مرحله براتون مبهم بود؟'),needsHuman:false,reason:'clarify'};
  }
  if (lesson) {
    if (active?.step === 'review' && active.lesson === lesson) {
      const review = 'لطفاً بخش مربوط به همین مرحله رو دوباره ببینید و متن خطا یا نام مرحله رو بنویسید تا دقیق‌تر راهنمایی‌تون کنم.';
      return {...base, ...stage(lesson,'review',needsHuman ? review : answer)};
    }
    if (active?.step === 'topic' || (watched(q) && (needsHuman || continuation))) {
      return {...base, ...stage(lesson, 'student', studentQuestion), needsHuman:true, reason:'after_video'};
    }
    const intro = 'بزرگوار، لطفاً اول ویدیوی آموزش ' + lessons[lesson][0] + ' رو کامل ببینید.';
    if (lesson === 'expert') {
      const fallback = result ? intro + '\nاگر مشکل ادامه داشت، نسخهٔ متاتریدر و متن دقیق خطا رو بدون اطلاعات حساب بنویسید.'
        : 'فعلاً بررسی کامل ممکن نیست. ویدیوی آموزش SSProX در دسترسه. لطفاً چند دقیقهٔ دیگه نسخهٔ متاتریدر و متن خطا رو همین‌جا بنویسید.';
      return {...base,...stage(lesson,'video',needsHuman ? fallback : answer)};
    }
    const body = needsHuman ? intro : active?.lesson === lesson || watched(q) || base.reason === 'navigation' ? answer : intro + '\n\n' + answer;
    return {...base, ...stage(lesson, 'video', body.length <= 4096 ? body : answer)};
  }
  if (needsHuman && /^(?:چرا باز نشد|پس الان چی ?کار کنم|کدوم قسمت|دوباره همون خطا رو داد|پس برای من کدوم مناسبه|انجام دادم)[ ؟?!.]*$/.test(q))
    return clarification(q);
  if (needsHuman && /وید[یئ]و|فیلم آموزشی/.test(q))
    return {answer:'بزرگوار، لطفاً موضوع ویدیو و مرحله‌ای که سؤالتون مربوط به اونه رو بفرمایید.',needsHuman:false,reason:'clarify'};
  if (needsHuman && /^(?:کمک|راهنمایی|مشکل دارم|کار نمی ?کنه|جواب نمیده|پشتیبانی می ?خوام|به پشتیبانی وصل کن|ویدیو رو دیدم نفهمیدم)[.؟! ]*$/.test(q))
    return {answer:'بزرگوار، موضوع سؤالتون چیه و دقیقاً کجا به مشکل خوردید؟',needsHuman:false,reason:'clarify'};
  if (!result) return {...base, answer:RETRY};
  return needsHuman ? {...base, answer:await contactGuidance(env)} : base;
}
