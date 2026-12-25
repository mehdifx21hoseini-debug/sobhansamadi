import {maskFaqText} from './prompt.js';
import {MAX_TURNS,historyForSupport} from './context.js';
import {normalize} from './retrieval.js';

// Recover questions across menu resets. Only a specific, explicit return
// to an older subject may bridge a break in the conversation.
export async function userInputs(ctx, turns, question, now=Date.now()) {
  const local=turns.slice(-MAX_TURNS).map(({q,at})=>({q,at}));
  if (local.length===MAX_TURNS || !ctx.env?.DB || ctx.chat?.type!=='private' ||
      ctx.chat.id!==ctx.from?.id || !ctx.from.id) return local;
  try {
    const {results}=await ctx.env.DB.prepare(
      'SELECT question,created_at FROM ai_log WHERE telegram_user_id=? ORDER BY id DESC LIMIT ?'
    ).bind(String(ctx.from.id),MAX_TURNS).all();
    const explicit=/(?:همون|همان|برگردیم به|قبلا گفتم|که گفتم)/.test(normalize(question));
    const prior=results.reverse().map(row=>({q:row.question,at:Date.parse(row.created_at)}));
    const recent=historyForSupport(prior,now).map(({q,at})=>({q,at}));
    if (local.length && local.some(({q},i)=>recent.at(i-local.length)?.q!==q)) return local;
    if (explicit && prior.length>recent.length) {
      // Preserve actual dates. buildTurnContext handles explicit topic matching.
      return prior.filter(t=>t.at>0 && t.at<=now && typeof t.q==='string').map(({q,at})=>({q:maskFaqText(q).slice(0,384),at}));
    }
    return recent;
  } catch { return local; }
}
