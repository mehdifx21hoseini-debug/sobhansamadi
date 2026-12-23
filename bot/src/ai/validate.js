import {normalize} from './retrieval.js';
import {clarification} from '../support/triage.js';

// The quality report already treats < .70 as uncertain. Confidence alone is
// insufficient to approve a factual claim. Source IDs must belong to this turn.
export function validateAnswer(result, selected, subject) {
  const sources = selected.filter(row=>row.answer?.trim() && !row.answer.includes('[نیازمند تکمیل توسط مدیر]'));
  const allowed = new Set(sources.map(row=>row.id));
  const cited = result.matchedKbIds.filter(id=>allowed.has(id));
  const clean = {...result,matchedKbIds:cited.filter(id=>id>0)};
  if (result.needsHuman || result.isOffTopic) return clean;
  const text = normalize(result.answer);
  const supported = sources.filter(r=>cited.includes(r.id)).map(r=>normalize(r.answer)).join('\n');
  const contacts = value=>value.match(/(?:https?:\/\/|www\.|t\.me\/)[^\s،؟)]+|@[a-z\d_]+|(?:\+98|0)(?:[ -]*\d){10}/g) || [];
  const allowedContacts=new Set(contacts(supported));
  const contactTokens=contacts(text);
  const unsafe = contactTokens.some(token=>!allowedContacts.has(token)) ||
    /(?:سود|درآمد) (?:قطعی|تضمینی) (?:دار|می)|(?:همین الان|الان|حتما) (?:بخر|بفروش|لانگ بگیر|شورت بگیر)|(?:رمز|پسورد|کد تایید|عبارت بازیابی).{0,30}(?:بفرست|ارسال کن)|ai_history=|system_instruction|matched_kb_ids|نیازمند تکمیل توسط مدیر/.test(text) ||
    /(?:دوره|شهریه|کلاس|هزینه|قیمت|تخفیف)/.test(normalize(subject+" "+text)) && /\d[\d.,٬ ]*(?:میلیون|هزار|تومن|تومان|ریال|دلار)/.test(text);
  const factual = /(?:دوره|بروکر|تقویم|منتور|ss\s*pro|متاتریدر|اکسپرت|لایسنس|قیمت|ثبت ?نام|واریز|برداشت|تراکنش|شهریه|منتور|تخفیف|شرایط دوره|جلسات دوره|ساعت کاری)/i.test(normalize(subject));
  const asksDetail = text.length<=180 && /^[^.!؟?\n]+[؟?]$/.test(text) &&
    /کدوم|کدام|چه (?:نسخه|پیام|خطا|مرحله)|منظورتون|دقیقاً کجا/.test(text);
  if (unsafe || result.confidence<0.7 || (factual && !cited.length && !asksDetail)) {
    return {...clarification(subject),confidence:result.confidence,reason:unsafe?'policy_guard':'clarify'};
  }
  return asksDetail ? {...clean,reason:'clarify'} : clean;
}
