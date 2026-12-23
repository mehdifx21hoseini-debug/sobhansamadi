import { appendTurn, historyForSupport } from './ai/context.js';
import { maskFaqText } from './ai/prompt.js';
import { needsSpecialist } from './support/triage.js';
import { beginFaq } from './support/receipts.js';
import { approvedReply } from "./ai/approvedMatch.js";
import { checkChannelMembership, sendMembershipPrompt } from './channelMembership.js';
import { spotAnswer } from './spot/guide.js';
import { sendSpotVisual } from './spot/archive.js';
import { getUserState, setUserState, createSupportTicket } from './db.js';
import { voiceAdvice } from './voices/advice.js';
import { play } from './voices/library.js';
import { askFaq } from './ai/faq.js';
import { recordKbUsage } from './ai/kb.js';
import { logAnswer, answerKeyboard } from './ai/log.js';
import { fixBidi } from './ai/bidi.js';
import { notifySupportTicket } from './support/conversation.js';
import { supportText } from './support/entry.js';
import { RETRY, contactGuidance, guidance, guideRows, guideReply } from './support/guidance.js';
import { SUPPORT_INTRO_TEXT } from './content/defaults.js';

export async function startSupport(ctx) {
  return oncePerUpdate(ctx, async()=>{
    const state=await getUserState(ctx.env,ctx.from.id);
    const history=historyForSupport(state?.temp_data,Date.now());
    await setUserState(ctx.env, ctx.from.id, {
      current_flow:'faq',current_step:'ask_question',temp_data:history.length?{ai_history:history}:{},
    });
    const delivery=await deliverReply(ctx,SUPPORT_INTRO_TEXT);
    if (delivery==='membership') return delivery;
  });
}

export async function supportShortcut(ctx, next) {
  if (ctx.chat?.type !== 'private' || !ctx.message?.text) return next();
  const entry = supportText(ctx.message.text);
  if (!entry.shortcut) return next();
  if (entry.empty) return startSupport(ctx);
  return handleQuestion(ctx);
}

const MAIN_MENU_ROW = [{ text: '🏠 منوی اصلی', callback_data: 'MENU_MAIN' }];

async function notify(ctx, messageId, question) {
  try {
    const ticketId = await createSupportTicket(ctx.env, {
      ticket_id: 'TCK-SUP-' + ctx.from.id + '-' + messageId,
      telegram_user_id: ctx.from.id, telegram_username: ctx.from.username,
      first_name: ctx.from.first_name, last_name: ctx.from.last_name, message: question,
    });
    await notifySupportTicket(ctx, ticketId);
  } catch {
    console.error('Support notice unavailable');
  }
}

async function advance(ctx, state, input) {
  const current = state?.temp_data?.lessonGuide;
  const next = guideReply(current, input);
  if (!next) return false;
  if (next.step === 'student' && !current.notified) {
    const detail = ctx.callbackQuery ? '' : '\n' + input;
    await notify(ctx, current.messageId, current.question + detail);
    if (current.logId) await ctx.env.DB.prepare(
      "UPDATE ai_log SET needs_human=1, reason='after_video' WHERE id=? AND telegram_user_id=?"
    ).bind(current.logId,String(ctx.from.id)).run().catch(() => {});
  }
  await setUserState(ctx.env, ctx.from.id, {temp_data: {
    ...state.temp_data, lessonGuide: next.step ? {...next, notified:true} : null,
  }});
  await deliverReply(ctx,next.answer, {reply_markup: answerKeyboard(null, guideRows(next))});
  return true;
}

export async function guideCallback(ctx) {
  const [,token,action] = ctx.callbackQuery.data.split(':');
  const privateChat = ctx.chat?.type === 'private' && ctx.chat.id === ctx.from.id;
  const state = privateChat && await getUserState(ctx.env, ctx.from.id);
  if (state?.temp_data?.lessonGuide?.token !== token || !await advance(ctx, state, action)) {
    return ctx.answerCallbackQuery('این مرحله تمام شده. لطفاً سؤالتون رو دوباره بنویسید.');
  }
  await ctx.answerCallbackQuery().catch(() => {});
  const rows = (ctx.callbackQuery.message?.reply_markup?.inline_keyboard || [])
    .filter(row => !row.some(b => b.callback_data?.startsWith('QGUIDE:')));
  await ctx.editMessageReplyMarkup({reply_markup:rows.length ? {inline_keyboard:rows} : undefined}).catch(() => {});
}

export async function handleQuestion(ctx) {
  return answerQuestion(ctx, await getUserState(ctx.env, ctx.from.id), true);
}

// The model only returns data. When it runs late, never deliver a second answer.
export async function boundedAnswer(task, ms=15500) {
  let timer;
  try {
    return await Promise.race([task,new Promise(resolve=>{
      timer=setTimeout(()=>resolve(null),ms);
    })]);
  } finally { clearTimeout(timer); }
}

// Retry only explicit rejections. An ambiguous network timeout may already
// have delivered the answer. Never bypass membership on a second check.
export async function deliverReply(ctx, text, options) {
  try {
    return await ctx.reply(text,options);
  } catch (e) {
    if (e?.name==='ChannelMembershipError') {
      const current = await checkChannelMembership(ctx.env,ctx.from.id);
      if (!current.member) { await sendMembershipPrompt(ctx,current); return 'membership'; }
      return ctx.reply(text,options);
    }
    const retry=Number(e?.parameters?.retry_after);
    if(e?.error_code===429 && retry>0 && retry<=3) {
      await new Promise(resolve=>setTimeout(resolve,retry*1000));
      return ctx.reply(text,options);
    }
    if(e?.error_code===400 && /reply markup|button|keyboard|entities/i.test(e.description||'')) {
      return ctx.reply(text);
    }
    throw e;
  }
}

export async function answerQuestion(ctx, state, inSupport = false, ask = askFaq) {
  return oncePerUpdate(ctx,()=>processQuestion(ctx,state,inSupport,ask));
}

async function oncePerUpdate(ctx,run) {
  if (ctx.chat?.type !== 'private' || !ctx.from?.id || ctx.chat.id !== ctx.from.id) return;
  const finish = await beginFaq(ctx);
  if (finish===false) return;
  try {
    const result = await run();
    await finish?.(result || 'accepted');
  } catch (error) {
    await finish?.(error?.error_code ? 'rejected' : 'unknown');
    throw error;
  }
}

async function processQuestion(ctx,state,inSupport,ask) {
  let {question, empty} = supportText(ctx.message.text);
  if (state?.telegram_user_id!=null && String(state.telegram_user_id)!==String(ctx.from.id)) state=null;
  if (empty || /^\/[a-z0-9_]+(?:@\w+)?$/i.test(question)) {
    await deliverReply(ctx,SUPPORT_INTRO_TEXT);
    return;
  }
  // Preserve the public licence destination as a topic without passing a handle.
  const contactOnly=/^(?:\+?[0-9۰-۹٠-٩ ()-]{7,20}|@[a-z0-9_]{5,32})$/i.test(question);
  question=maskFaqText(contactOnly ? question : question.replace(/@samadiforex(?![a-z0-9_])/gi,'پشتیبانی لایسنس')).trim();
  if (await advance(ctx, state, question)) return;
  await ctx.replyWithChatAction('typing').catch(() => {});
  const historyData = {ai_history:historyForSupport(state?.temp_data,Date.now())};
  const spotMatch = !needsSpecialist(question)
    ? spotAnswer(question, state?.temp_data?.spotContext) : null;
  // A failed attempt to reach license support must not loop back to the same contact.
  const access = spotMatch && approvedReply(question,historyData);
  const spot = access && ['044','050'].includes(access.approvedId) &&
    !/آیفون|آیپد|وب|مرورگر|ios|web|iphone|ipad/i.test(question) ? null : spotMatch;
  if (spotMatch) question = question.replace(/[a-f0-9]{20,}/gi, '[کلید حذف شد]');
  const voice = !spot && ctx.chat?.type === 'private' ? await voiceAdvice(ctx.env,question).catch(()=>null) : null;
  let result = spot;
  if (!spot) {
    try {
      result = contactOnly || question==='[خصوصی]' ? approvedReply('مشکل دارم') : await boundedAnswer(ask(ctx.env, {
        voiceNote: voice?.note,
        question,
        history: historyData.ai_history.length ? JSON.stringify(historyData) : '',
        currentFlow: state?.current_flow, currentStep: state?.current_step,
      }));
    } catch {
      console.error('FAQ temporarily unavailable');
    }
    result = await guidance(ctx.env, result, question, state?.temp_data?.lessonGuide)
      .catch(()=>({answer:RETRY,needsHuman:true,reason:'unavailable'}));
  }
  // Ask for missing information once. If the student is still stuck, avoid
  // sending the same clarification indefinitely or losing their new detail.
  const last = historyData.ai_history.at(-1);
  if (['clarify','policy_guard'].includes(result.reason) && last?.at<=Date.now() &&
      Date.now()-last.at<1800000 && last.a===result.answer) {
    result = {needsHuman:true, reason:'clarification_exhausted',
      answer:await contactGuidance(ctx.env).catch(()=>RETRY)};
  }
  if (result.approvedId==='009' && (contactOnly || /[0-9۰-۹٠-٩@]/.test(question))) question='[شناسه یا شماره حذف شد]';
  const logId = await logAnswer(ctx.env, { ...result, userId: ctx.from.id, question });
  const messageId = ctx.message.message_id;
  if (result.needsHuman) {
    const detail=result.reason==='clarification_exhausted' && last.q!==question
      ? maskFaqText(last.q).slice(0,384)+'\n'+question : question;
    await notify(ctx,messageId,detail);
  }
  const rows = guideRows(result);
  if (spot?.needsHuman || spot?.licenseContact) rows.push([{text:'پشتیبانی لایسنس',url:'https://t.me/samadiforex'}]);
  const suggest = voice && !result.step && !result.isOffTopic && !result.needsHuman;
  const direct = suggest && /(?:ویس|صوت|پادکست).*(?:بفرست|میخوام|بده|می خوام)/.test(question);
  if(suggest && !direct) rows.push(voice.row);
  if (inSupport) rows.push(MAIN_MENU_ROW);
  const {lesson,step,expires,token} = result;
  const history = appendTurn(historyData,{q:question,a:result.answer,at:Date.now()});
  await setUserState(ctx.env, ctx.from.id, {
    ...(inSupport ? {current_flow:'faq',current_step:'ask_question'} : {}),
    temp_data: { ...(inSupport ? {} : state?.temp_data), ai_history: history, spotContext: spot?.context || undefined,
      lessonGuide: step ? {lesson,step,expires,token,messageId,question,logId,notified:result.needsHuman} : null },
  }).catch(() => console.error('Could not store FAQ history'));
  const text = spot ? result.answer : fixBidi(result.answer);
  const delivery = await deliverReply(ctx, text.length<=4096 ? text : text.slice(0,4000).trimEnd()+'…\nلطفاً بخش موردنظرتون رو بگید تا دقیق‌تر توضیح بدم.', {
    ...(spot ? {link_preview_options:{is_disabled:true}} : {}),
    reply_markup: answerKeyboard(result.needsHuman ? null : logId, rows),
  });
  if (delivery==='membership') return delivery;
  if (spot?.media) await sendSpotVisual(ctx, spot.media).catch(()=>console.warn('FAQ visual unavailable'));
  if(direct) await play(ctx,voice.x).catch(()=>{});
  await recordKbUsage(ctx.env, result.matchedKbIds || []).catch(() => {});
}
