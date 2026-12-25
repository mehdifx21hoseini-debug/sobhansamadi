import {offlineReply} from './support/offline.js';
import {userInputs} from './ai/userInputs.js';
import {serviceReply,routeLicense} from './support/servicePolicy.js';
import {missingVideo} from './ai/academyPolicies.js';
import {INSTAGRAM_URL} from './menuActions.js';
import {maskFaqText} from './ai/prompt.js';
import {triage,relatedDetail} from './support/triage.js';
import {academyReply, reviewOutput} from './support/academy.js';
import {appendTurn, historyForSupport} from './ai/context.js';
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
import { notifySupportTicket, extendSupportCase } from './support/conversation.js';
import { supportText } from './support/entry.js';
import { RETRY, guidance, guideRows, guideReply } from './support/guidance.js';
import { SUPPORT_INTRO_TEXT } from './content/defaults.js';

export async function startSupport(ctx) {
  await setUserState(ctx.env, ctx.from.id, {
    current_flow: 'faq', current_step: 'ask_question', temp_data: {},
  });
  return ctx.reply(SUPPORT_INTRO_TEXT);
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
    // Reuse only an exact, recently delivered, still-unanswered case. A
    // different detail, failed delivery or missing evidence must fail open.
    const pending = await ctx.env.DB.prepare(`SELECT t.ticket_id FROM crm_support_tickets t
      WHERE t.telegram_user_id=? AND t.created_at>=? AND t.status='باز' AND t.message=?
      AND EXISTS(SELECT 1 FROM support_notice_jobs n WHERE n.ticket_id=t.ticket_id AND n.state='delivered')
      AND NOT EXISTS(SELECT 1 FROM support_reply_delivery d WHERE d.telegram_user_id=t.telegram_user_id
          AND d.created_at>=t.created_at AND d.status IN ('pending','delivered'))
      LIMIT 1`).bind(String(ctx.from.id),new Date(Date.now()-10*60000).toISOString(),question)
      .first().catch(()=>null);
    if (pending) return pending.ticket_id;
    const ticketId = await createSupportTicket(ctx.env, {
      ticket_id: 'TCK-SUP-' + ctx.from.id + '-' + messageId,
      telegram_user_id: ctx.from.id, telegram_username: ctx.from.username,
      first_name: ctx.from.first_name, last_name: ctx.from.last_name, message: question,
    });
    await notifySupportTicket(ctx, ticketId);
    return ticketId;
  } catch {
    console.error('Support notice unavailable');
  }
}

async function advance(ctx, state, input) {
  const current = state?.temp_data?.lessonGuide;
  const next = guideReply(current, input);
  if (!next) return false;
  await setUserState(ctx.env, ctx.from.id, {temp_data: {
    ...state.temp_data,
    ...(ctx.message?.text ? {ai_history:appendTurn(state.temp_data.ai_history,{q:input,at:Date.now()})} : {}),
    lessonGuide: next.step ? next : null,
  }});
  await ctx.reply(next.answer, {reply_markup: answerKeyboard(null, guideRows(next))});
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
export async function boundedAnswer(task, ms=15500, fallback=null) {
  let timer;
  try {
    return await Promise.race([task,new Promise(resolve=>{
      timer=setTimeout(()=>resolve(fallback),ms);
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
      if (!current.member) return sendMembershipPrompt(ctx,current);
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
  let {question, empty} = supportText(ctx.message.text);
  if (empty || /^\/[a-z0-9_]+(?:@\w+)?$/i.test(question)) return ctx.reply(SUPPORT_INTRO_TEXT);
  if (await advance(ctx, state, question)) return;
  await ctx.replyWithChatAction('typing').catch(() => {});
  const turns = historyForSupport(state?.temp_data?.ai_history,Date.now());
  // Only the local workflow needs the last reply (e.g. a yes/no step).
  const inputs = await userInputs(ctx, turns, question);
  const historyData = {ai_history:inputs};
  const directAnswer = await serviceReply(ctx.env,question,turns) || triage(question,turns,state?.temp_data?.transferUntil) || await academyReply(ctx.env,question,turns);
  const spotMatch = !directAnswer && ctx.chat?.type === 'private' && ctx.chat.id === ctx.from.id
    ? spotAnswer(question, state?.temp_data?.spotContext) : null;
  // A failed attempt to reach license support must not loop back to the same contact.
  const access = spotMatch && approvedReply(question,historyData);
  const spot = access && ['044','050'].includes(access.approvedId) &&
    !/آیفون|آیپد|وب|مرورگر|ios|web|iphone|ipad/i.test(question) ? null : spotMatch;
  if (spotMatch || /لایسنس|لاینسس|اسپات|license/i.test(question)) question = question.replace(/[a-f0-9]{20,}/gi, '[کلید حذف شد]');
  const voice = !directAnswer && !spot && ctx.chat?.type === 'private' ? await voiceAdvice(ctx.env,question).catch(()=>null) : null;
  let result = directAnswer || spot;
  if (result?.brokerLesson || (result?.reason === 'access_policy' && /واریز|برداشت|ثبت ?نام/.test(question)))
    result = await guidance(ctx.env,result,question,state?.temp_data?.lessonGuide);
  if (!result) {
    try {
      const timedOut = Symbol();
      result = await boundedAnswer(ask(ctx.env, {
        voiceNote: voice?.note,
        question, user: ctx.from,
        history: inputs.length ? JSON.stringify(historyData) : '',
        currentFlow: state?.current_flow, currentStep: state?.current_step,
      }),15500,timedOut);
      if (result === timedOut) {
        console.error('FAQ unavailable: deadline');
        result=null;
      } else if(!result) console.error('FAQ unavailable: no result');
    } catch {
      console.error('FAQ unavailable: request failed');
    }
    if (!result) result = offlineReply(question, inputs);
    result = missingVideo(question,turns,result) || await guidance(ctx.env, result, question, state?.temp_data?.lessonGuide)
      .catch(()=>{console.error('FAQ unavailable: guidance'); return {answer:RETRY,needsHuman:true,reason:'unavailable'};});
  }
  result = routeLicense(question,reviewOutput(question,result));
  if (result.hideNumber || result.approvedId==='009' && /[0-9۰-۹٠-٩@]/.test(question)) question='[شناسه یا شماره حذف شد]';
  const messageId = ctx.message.message_id;
  let pendingCase = state?.temp_data?.pendingCase;
  if (pendingCase?.expires <= Date.now()) pendingCase = null;
  if (!result.hideNumber && !result.licenseContact && relatedDetail(pendingCase,question,ctx)) {
    const attached=await extendSupportCase(ctx,pendingCase.id,maskFaqText(question))
      .catch(()=>false);
    if (attached) {
      result={...result,needsHuman:false,reason:'case_update',
        answer:'توضیحتون به همون پرونده اضافه شد.'+(result.needsHuman?'':'\n'+result.answer)};
    } else {
      result={...result,needsHuman:true,reason:'personal_case',relatedQuestion:pendingCase.subject};
    }
  }
  if (result.needsHuman) {
    const detail = result.relatedQuestion ? result.relatedQuestion + '\nپیگیری کاربر: ' + question : question;
    const id=await notify(ctx, messageId, detail);
    pendingCase=id ? {id,subject:maskFaqText(detail).slice(0,512),expires:Date.now()+30*60000} : null;
    if (!id) result={...result,answer:'ثبت درخواست رو نتونستم تأیید کنم. لطفاً برای پیگیری به پشتیبانی پیام بدید.\n@sobhansforex'};
  }
  const logId = await logAnswer(ctx.env, { ...result, userId: ctx.from.id, question });
  const rows = guideRows(result);
  if(result.academyButton==='instagram' || ['live_time','live_page'].includes(result.intent)) rows.push([{text:'📲 مشاهده لایوتریدها در اینستاگرام',url:INSTAGRAM_URL}]);
  if(result.academyButton==='expert') rows.push([{text:'🤖 دریافت SSProX',callback_data:'SEC_EXPERT'}]);
  if(result.academyButton==='site') rows.push([{text:'وب‌سایت آکادمی',url:'https://sobhansamadi.com/'}]);
  if(result.academyButton==='advanced') rows.push([{text:'درخواست مشاوره دوره پیشرفته',callback_data:'INTRO_REGISTER_ADVANCED'}]);
  if (result.licenseContact || spot?.licenseContact) rows.push([{text:'پشتیبانی لایسنس',url:'https://t.me/samadiforex'}]);
  if (result.reason==='soft4fx' || result.academyButton==='soft') rows.push([{text:'پشتیبانی رسمی نرم‌افزار',url:'https://soft4fx.com/contact.php'}]);
  const suggest = voice && !result.step && !result.isOffTopic && !result.needsHuman;
  const direct = suggest && /(?:ویس|صوت|پادکست).*(?:بفرست|میخوام|بده|می خوام)/.test(question);
  if(suggest && !direct) rows.push(voice.row);
  if(result.academyButton==='broker') rows.push([{text:'🏦 بروکر معتمد',callback_data:'SEC_BROKER'}]);
  if(result.academyButton==='free') rows.push([{text:'🎓 دوره‌های رایگان',callback_data:'SEC_FREE_COURSES'}]);
  if (inSupport || result.academyButton==='home') rows.push(MAIN_MENU_ROW);
  const {lesson,step,expires,token} = result;
  const history = appendTurn(turns,{q:question,a:result.answer,at:Date.now()});
  const nextState = {
    ...(inSupport ? {current_flow:'faq',current_step:'ask_question'} : {}),
    temp_data: { ...(inSupport ? {} : state?.temp_data), ai_history: history, pendingCase, transferUntil:result.transferUntil, spotContext: spot?.context || undefined,
      lessonGuide: step ? {lesson,step,expires,token} : null },
  };
  const text = spot ? result.answer : fixBidi(result.answer);
  const sent = await deliverReply(ctx, text.length<=4096 ? text : text.slice(0,4000).trimEnd()+'…\nلطفاً بخش موردنظرتون رو بگید تا دقیق‌تر توضیح بدم.', {
    ...(spot ? {link_preview_options:{is_disabled:true}} : {}),
    reply_markup: answerKeyboard(result.needsHuman ? null : logId, rows),
  });
  if (pendingCase && result.needsHuman) pendingCase.replyId=sent?.message_id;
  await setUserState(ctx.env,ctx.from.id,nextState).catch(()=>console.error('Could not store FAQ history'));
  if (spot?.media) await sendSpotVisual(ctx, spot.media);
  if(direct) await play(ctx,voice.x).catch(()=>{});
  await recordKbUsage(ctx.env, result.matchedKbIds || []).catch(() => {});
}
