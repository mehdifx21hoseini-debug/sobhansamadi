import {getUserState,setUserState,clearUserState} from '../db.js';
import {memberFetch,checkChannelMembership,sendMembershipPrompt} from '../channelMembership.js';
import {importAdmin,IMPORT_LABEL,IMPORT_FLOW} from './access.js';
import {SESSION_TTL} from './session.js';

const fa=n=>String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const callback=(s,action,arg)=>`SI:${s.nonce}:${s.revision}:${action}${arg?':'+arg:''}`;
const button=(s,text,action,arg)=>({text,callback_data:callback(s,action,arg)});
const receiving=s=>({inline_keyboard:[[button(s,'پایان دریافت و بررسی','finish')],[button(s,'حذف آخرین پیام','undo'),button(s,'انصراف','cancel')]]});
const results=s=>({inline_keyboard:[[button(s,'خروجی قابل کپی','export')],[button(s,'موارد نیاز به اصلاح','issues')],[button(s,'اصلاح اطلاعات','edit')],[button(s,'شروع جدید','new'),button(s,'انصراف','cancel')]]});
const safeErrors={expired:'نشست منقضی یا حافظهٔ موقت پاک شده است. با /import_student دوباره شروع کنید.',stale:'این دکمه قدیمی است؛ از آخرین پیام همین دسته استفاده کنید.',forbidden:'این دکمه متعلق به این مدیر و گفتگو نیست.',empty:'هنوز پیامی دریافت نشده است.',one_account:'برای اصلاح فقط متن کامل همان یک حساب را بفرستید.',input_limit:'پیام بیش از حد طولانی است؛ اطلاعات هر حساب را جدا بفرستید.',batch_limit:'حد هر دسته ۵۰ پیام و ۱۰۰ حساب است. این دسته را پایان دهید و دستهٔ جدید بسازید.',finish_first:'دریافت تمام شده است. برای تغییر، «اصلاح اطلاعات» را بزنید.',invalid_row:'حساب انتخاب‌شده در این دسته پیدا نشد.'};

// No ctx.reply for student content: the existing Bot API transformer rewrites
// labels/links globally and would alter a password containing one of those.
// This transport also avoids Grammy error objects that can include payloads.
export async function sendImport(ctx,text,reply_markup) {
  if(!importAdmin(ctx))return false;
  try {
    for(let attempt=0;attempt<3;attempt++) {
      if(!importAdmin(ctx))return false;
      const response=await memberFetch(ctx.env,`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendMessage`,{
        method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
        body:JSON.stringify({chat_id:ctx.chat.id,text,parse_mode:'HTML',protect_content:false,...(reply_markup?{reply_markup}:{})})});
      const body=await response.json();if(body.ok===true)return true;
      const retry=Number(body.parameters?.retry_after);
      if((response.status!==429&&body.error_code!==429)||!Number.isFinite(retry)||retry<=0||retry>8||attempt===2)return false;
      await new Promise(resolve=>setTimeout(resolve,retry*1000+100));
    }
    return false;
  }catch{return false;}
}
async function answer(ctx,text){try{if(ctx.callbackQuery)await ctx.answerCallbackQuery(text?{text}:undefined);}catch{}}
async function denied(ctx){await answer(ctx,'این قابلیت فقط برای مدیر ثبت‌شده و در گفتگوی خصوصی است.');if(ctx.message)await ctx.reply('این قابلیت فقط برای مدیر ثبت‌شده و در گفتگوی خصوصی است.').catch(()=>{});}
async function backend(ctx,body){
  const binding=ctx.env.STUDENT_IMPORT_SESSIONS;
  if(!binding)throw new Error('Student import unavailable');
  const id=binding.idFromName(`${ctx.from.id}:${ctx.chat.id}`);
  const response=await binding.get(id).fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,owner:String(ctx.from.id),chat:String(ctx.chat.id)})}));
  return response.json();
}
async function marker(ctx,nonce,expiresAt){
  // Only routing metadata is persisted. Never pass a parsed row or text here.
  await setUserState(ctx.env,ctx.from.id,{current_flow:IMPORT_FLOW,current_step:'temporary',temp_data:{nonce,expiresAt,chat:String(ctx.chat.id)}});
}
async function forget(ctx){await clearUserState(ctx.env,ctx.from.id);}
async function safePages(ctx,lines,markup){
  let page='';
  for(const line of lines){const part=line.length>1800?line.slice(0,1800)+'…':line;
    if(page.length+part.length+1>3200){if(!await sendImport(ctx,page))return;page='';}
    page+=(page?'\n':'')+part;
  }
  if(page)await sendImport(ctx,page,markup);
}
function fixLines(s){return s.rows.filter(r=>!r.ready).flatMap(r=>{
  const prefix=r.login?`Account ${r.login}`:`شماره‌حساب نامشخص · ${(r.originalName||'نام نامشخص').slice(0,150)} · پیام ${fa(r.messageIndex)}`;
  return(r.issues?.length?r.issues:['اطلاعات نیاز به اصلاح دارد.']).map(issue=>esc(prefix+' · '+issue));
});}
async function showSelection(ctx,s,page=0){
  const pages=Math.max(1,Math.ceil(s.rows.length/8));page=Math.min(pages-1,Math.max(0,page));
  const rows=s.rows.slice(page*8,page*8+8).map(r=>[button(s,`${r.login?'Account '+r.login:'پیام '+fa(r.messageIndex)} · ${(r.originalName||r.latinName||'نام نامشخص').slice(0,30)} · ${r.id}`,'select',r.id)]);
  const nav=[];if(page>0)nav.push(button(s,'قبلی','page','p'+(page-1)));if(page+1<pages)nav.push(button(s,'بعدی','page','p'+(page+1)));if(nav.length)rows.push(nav);
  rows.push([button(s,'بازگشت','back'),button(s,'انصراف','cancel')]);
  await sendImport(ctx,'حسابی را که می‌خواهید اصلاح کنید انتخاب کنید. فقط همان ردیف جایگزین و دوباره بررسی می‌شود.',{inline_keyboard:rows});
}
async function present(ctx,s,action){
  if(!s.ok){await sendImport(ctx,safeErrors[s.error]||'عملیات انجام نشد. دوباره از آخرین دکمه امتحان کنید.');return;}
  if(s.cancelled){await sendImport(ctx,'آماده‌سازی لغو و اطلاعات موقت پاک شد. پیام‌های قبلی در تاریخچهٔ خصوصی تلگرام باقی می‌مانند.');return;}
  if(action==='export'){
    if(!s.chunks?.length)return sendImport(ctx,'هیچ حساب آماده‌ای وجود ندارد. «موارد نیاز به اصلاح» را بررسی کنید.',results(s));
    await sendImport(ctx,'فقط حساب‌های آماده، به ترتیب دریافت. آماده‌بودن یعنی کامل‌بودن قالب؛ بررسی واقعی حساب و رمز داخل MetaFactory انجام می‌شود.');
    for(const chunk of s.chunks){if(!importAdmin(ctx)||!await sendImport(ctx,chunk)){await sendImport(ctx,'ارسال کامل نشد. دوباره خروجی همین صفحه را درخواست کنید.');return;}}
    if(s.hasMore)await sendImport(ctx,'بخش بعدی خروجی آماده است.',{inline_keyboard:[[button(s,'ادامهٔ خروجی','export','p'+(s.outputPage+1))]]});
    return;
  }
  if(action==='issues'){
    const all=s.rows.filter(r=>!r.ready),page=Math.min(Math.max(0,s.page||0),Math.max(0,Math.ceil(all.length/8)-1));
    const lines=fixLines({...s,rows:all.slice(page*8,page*8+8)});if(!lines.length)return sendImport(ctx,'همهٔ حساب‌ها از نظر قالب آماده‌اند.',results(s));
    // Safe field-only issues, no raw message or password, copy/search friendly.
    let contents='';for(const line of lines){if(contents.length+line.length+1>3200){if(!await sendImport(ctx,'<pre>'+contents+'</pre>'))return;contents='';}contents+=(contents?'\n':'')+line;}
    const markup=results(s),nav=[];if(page>0)nav.push(button(s,'موارد قبلی','issues','p'+(page-1)));if((page+1)*8<all.length)nav.push(button(s,'موارد بعدی','issues','p'+(page+1)));if(nav.length)markup.inline_keyboard.unshift(nav);
    return sendImport(ctx,'<pre>'+contents+'</pre>',markup);
  }
  if(s.phase==='receive')return sendImport(ctx,action==='start'
    ?'پیام یک دانشجو یا چند پیام را یکی‌یکی فوروارد یا کپی کنید. فقط اطلاعات حساب و رمز Investor را بفرستید؛ رمز Master نفرستید.\n\nاطلاعات فقط در حافظهٔ موقت است و پس از ۱۵ دقیقه بی‌فعالیتی (حداکثر یک ساعت) پاک می‌شود؛ راه‌اندازی مجدد سرویس هم آن را پاک می‌کند. پیام‌های ارسالی و خروجی در تاریخچهٔ خصوصی تلگرام باقی می‌مانند.\n\nپس از دریافت، «پایان دریافت و بررسی» را بزنید.'
    :`${fa(s.received)} پیام دریافت شد. می‌توانید پیام بعدی را بفرستید.`,receiving(s));
  if(s.phase==='select')return showSelection(ctx,s,s.page||0);
  if(s.phase==='correct'){
    const row=s.rows.find(r=>r.id===s.target),target=row?.login?'Account '+row.login:'پیام '+fa(row?.messageIndex||0);
    return sendImport(ctx,esc(target)+' · متن کامل اصلاح‌شدهٔ فقط همین حساب را بفرستید. برای اصلاح آوانویسی، نام لاتین دلخواه را با Name مشخص کنید. نسخهٔ پلتفرم را MT4 یا MT5 بنویسید. رمز را صریحاً Investor Password بنویسید؛ Master نفرستید.',{inline_keyboard:[[button(s,'بازگشت','back'),button(s,'انصراف','cancel')]]});
  }
  await sendImport(ctx,`${fa(s.checked)} حساب بررسی شد · ${fa(s.readyCount)} آماده · ${fa(s.needsFix)} نیاز به اصلاح${s.duplicates?' · '+fa(s.duplicates)+' تکراری (یک‌بار در خروجی)':''}\nآماده یعنی قابل ورود از نظر قالب؛ اعتبار حساب و رمز در MetaFactory بررسی می‌شود.`,results(s));
  const page=Math.min(Math.max(0,s.page||0),Math.max(0,Math.ceil(s.rows.length/8)-1));
  const previews=s.rows.slice(page*8,page*8+8).map(r=>`${r.login?'Account '+esc(r.login):'شماره‌حساب نامشخص · پیام '+fa(r.messageIndex)} · ${r.ready?'آماده':'نیاز به اصلاح'}\nنام اصلی: ${esc((r.originalName||'نامشخص').slice(0,150))}\nنام لاتین پیشنهادی: ${esc((r.latinName||'نیاز به اصلاح').slice(0,150))}`);
  const markup=results(s);
  const nav=[];if(page>0)nav.push(button(s,'نام‌های قبلی','preview','p'+(page-1)));if((page+1)*8<s.rows.length)nav.push(button(s,'نام‌های بعدی','preview','p'+(page+1)));if(nav.length)markup.inline_keyboard.unshift(nav);
  await safePages(ctx,previews,markup);
}
export async function startImport(ctx){
  if(!importAdmin(ctx))return denied(ctx);
  const nonce=crypto.randomUUID().replace(/-/g,'').slice(0,24);
  // Mark the existing conversation router BEFORE receiving any sensitive input.
  await marker(ctx,nonce,Date.now()+SESSION_TTL);
  const s=await backend(ctx,{action:'start',nonce,messageId:ctx.message?.message_id||ctx.callbackQuery?.id});
  if(s.ok)await marker(ctx,s.nonce,s.expiresAt);
  await present(ctx,s,'start');
}
function sensitiveText(text){return /(?:investor|read[ -]?only|master|password|رمز|اینوستور|سرمایه.?گذار|account\s*(?:number|no\.?|#)|\blogin\b|شماره\s*حساب)/i.test(text);}
export function studentImportMiddleware(){return async(ctx,next)=>{
  const text=ctx.message?.text??ctx.message?.caption??'';
  const start=/^\/import_student(?:@[A-Za-z0-9_]+)?(?:\s|$)/.test(text)||text===IMPORT_LABEL;
  const data=ctx.callbackQuery?.data||'',isCallback=data.startsWith('SI:');
  if(!importAdmin(ctx)){
    if(start||isCallback)return denied(ctx);
    // A revoked admin may still be replying to an import prompt. Never let
    // those messages fall through to AI, form storage or broadcast drafts.
    if(ctx.from?.id&&ctx.chat?.type==='private'&&ctx.message){
      try{
        const previous=await getUserState(ctx.env,ctx.from.id);
        if(previous?.current_flow===IMPORT_FLOW){
          if(/^\/(?:start|help)(?:@[A-Za-z0-9_]+)?\s*$/.test(text)){await forget(ctx);return next();}
          return denied(ctx);
        }
      }catch{await denied(ctx);return;}
    }
    return next();
  }
  // Exact public navigation commands leave this temporary conversation.
  let state;
  try{
    if(start){await answer(ctx);await startImport(ctx);return;}
    state=await getUserState(ctx.env,ctx.from.id);
    const active=state?.current_flow===IMPORT_FLOW;
    if(!isCallback&&!active&&!sensitiveText(text))return next();
    if(!isCallback&&!active){await sendImport(ctx,'برای آماده‌سازی اطلاعات حساب از /import_student شروع کنید. این پیام به بخش‌های دیگر ربات فرستاده نشد.');return;}
    if(active&&/^\/(?:start|help)(?:@[A-Za-z0-9_]+)?\s*$/.test(text)&&!isCallback){
      await backend(ctx,{action:'cancel',nonce:state.temp_data?.nonce}).catch(()=>{});await forget(ctx);return next();
    }
    const meta=state?.temp_data;
    if(!active||!meta||meta.chat!==String(ctx.chat.id)){await answer(ctx,safeErrors.forbidden);return;}
    if(Number(meta.expiresAt)<=Date.now()){
      await backend(ctx,{action:'cancel',nonce:meta.nonce}).catch(()=>{});await forget(ctx);await answer(ctx,safeErrors.expired);await sendImport(ctx,safeErrors.expired);return;
    }
    const member=await checkChannelMembership(ctx.env,ctx.from.id);
    if(!member.member){await answer(ctx);await sendMembershipPrompt(ctx,member);return;}
    let body;
    if(isCallback){
      const match=/^SI:([a-f0-9]{24}):(\d+):(finish|undo|cancel|export|issues|edit|select|back|new|page|preview)(?::([a-z0-9]+))?$/.exec(data);
      if(!match||match[1]!==meta.nonce){await answer(ctx,safeErrors.forbidden);return;}
      if(String(ctx.callbackQuery.message?.chat?.id)!==String(ctx.chat.id)||String(ctx.chat.id)!==String(ctx.from.id)){await answer(ctx,safeErrors.forbidden);return;}
      const action=match[3];
      if(action==='new'){
        const live=await backend(ctx,{action:'peek',nonce:meta.nonce});
        if(!live.ok||live.revision!==Number(match[2])){await answer(ctx,safeErrors.stale);return;}
        await answer(ctx);await startImport(ctx);return;
      }
      body={action,nonce:meta.nonce,revision:Number(match[2]),row:match[4],page:match[4]?.startsWith('p')?Number(match[4].slice(1)):0};
    }else{
      if(!text){await sendImport(ctx,'فقط متن یا کپشن متنی را فوروارد یا کپی کنید. فایل‌ها دریافت یا ذخیره نمی‌شوند.');return;}
      body={action:'ingest',nonce:meta.nonce,text,messageId:ctx.message?.message_id};
    }
    const s=await backend(ctx,body);await answer(ctx,s.ok?undefined:safeErrors[s.error]);
    if(s.cancelled||s.error==='expired')await forget(ctx);
    else if(s.ok)await marker(ctx,s.nonce,s.expiresAt);
    await present(ctx,s,body.action);
  }catch{
    // No exception text, ctx, request body or API payload may be logged here.
    await answer(ctx,'عملیات موقتاً انجام نشد.');
    await sendImport(ctx,'آماده‌سازی موقتاً در دسترس نیست. اطلاعات به بخش دیگری ارسال یا در دیتابیس ذخیره نشد. دوباره امتحان کنید یا /import_student را بزنید.');
  }
};}
