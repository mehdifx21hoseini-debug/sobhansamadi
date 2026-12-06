import {isInvestorAdmin} from './archiveAccess.js';
import {OWNER_IDS} from '../owner.js';
import {readConfig,ensureConfig} from '../content/channel.js';
import {checkChannelMembership} from '../channelMembership.js';
import {SESSION_TTL} from './session.js';

const GROUP_TYPES=['group','supergroup'];
const key=id=>'student_group_'+id;
const numericOwner=ctx=>!!ctx.from&&!ctx.from.is_bot&&OWNER_IDS.includes(String(ctx.from.id));
const json=(body,status=200)=>Response.json(body,{status});
async function telegram(env,method,body){
  const response=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});
  return response.json();
}
async function answer(ctx,text){try{if(ctx.callbackQuery)await ctx.answerCallbackQuery(text?{text}:undefined);}catch{}}
async function groupAuth(ctx,archive=false){
  if(!GROUP_TYPES.includes(ctx.chat?.type)||!(archive?isInvestorAdmin(ctx):numericOwner(ctx))||ctx.message?.sender_chat)return false;
  const chat=await telegram(ctx.env,'getChat',{chat_id:ctx.chat.id});
  if(!chat.ok||!GROUP_TYPES.includes(chat.result?.type)||chat.result.username||chat.result.active_usernames?.length)return false;
  const botId=ctx.me?.id;
  if(!botId)return false;
  const [user,bot,channel]=await Promise.all([
    telegram(ctx.env,'getChatMember',{chat_id:ctx.chat.id,user_id:ctx.from.id}),
    telegram(ctx.env,'getChatMember',{chat_id:ctx.chat.id,user_id:botId}),
    checkChannelMembership(ctx.env,ctx.from.id),
  ]);
  return user.ok&&['creator','administrator'].includes(user.result?.status)&&bot.ok&&bot.result?.status==='administrator'&&channel.member;
}
async function tell(ctx,text,reply_markup,archive=false){
  // Group delivery is a narrow authorized path. The ordinary private-chat
  // membership transformer stays unchanged for every other bot capability.
  if(!await groupAuth(ctx,archive))return false;
  try{
    const thread=ctx.message?.message_thread_id||ctx.callbackQuery?.message?.message_thread_id;
    const result=await telegram(ctx.env,'sendMessage',{chat_id:ctx.chat.id,text,...(thread?{message_thread_id:thread}:{}),...(reply_markup?{reply_markup}:{})});return result.ok===true;
  }catch{return false;}
}
async function metadata(env,id){const raw=await readConfig(env,key(id));let value=null;try{value=JSON.parse(raw||'null');}catch{}return{raw,value};}
async function markStart(ctx,previous,nonce){
  await ensureConfig(ctx.env);
  const value=JSON.stringify({enabled:true,owner:String(ctx.from.id),nonce,generation:(Number(previous.value?.generation)||0)+1,lastMessageId:Math.max(Number(previous.value?.lastMessageId)||0,ctx.callbackQuery?0:Number(ctx.message?.message_id)||0),startMessage:String(ctx.message?.message_id||ctx.callbackQuery?.id),expiresAt:Date.now()+SESSION_TTL});
  const result=await ctx.env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE bot_config.value=?`)
    .bind(key(ctx.chat.id),value,new Date().toISOString(),previous.raw).run();
  return Number(result.meta?.changes)>0?JSON.parse(value):null;
}
async function expiry(ctx,nonce,expiresAt){
  await ctx.env.DB.prepare(`UPDATE bot_config SET value=json_set(value,'$.expiresAt',?,'$.lastMessageId',MAX(COALESCE(CAST(json_extract(value,'$.lastMessageId') AS INTEGER),0),?)),updated_at=? WHERE key=? AND json_extract(value,'$.nonce')=?`)
    .bind(expiresAt,ctx.callbackQuery?0:Number(ctx.message?.message_id)||0,new Date().toISOString(),key(ctx.chat.id),nonce).run();
}
async function call(ctx,meta,body){
  const binding=ctx.env.STUDENT_IMPORT_SESSIONS;if(!binding)throw new Error('Unavailable');
  const response=await binding.get(binding.idFromName('group:'+ctx.chat.id)).fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,owner:String(meta.owner),caller:String(ctx.from.id),chat:String(ctx.chat.id),scope:'group',groupAuthorized:true,bindingKey:key(ctx.chat.id),generation:Number(meta.generation)||1,nonce:meta.nonce})}));
  if(response.ok&&response.headers.get('Content-Type')?.includes('spreadsheetml'))return{ok:true,bytes:new Uint8Array(await response.arrayBuffer()),expiresAt:Number(response.headers.get('X-Session-Expires'))};
  return response.json();
}
const button=(s,text,action)=>({text,callback_data:`SG:${s.nonce}:${s.revision}:${action}`});
const keyboard=s=>({inline_keyboard:s.phase==='confirm'
  ?[[button(s,'شروع دریافت اینوستور','confirm')],[button(s,'انصراف','cancel')]]
  :[[button(s,'دریافت اکسل','excel')],[button(s,'حذف آخرین پیام','undo')],[button(s,'شروع جدید','new'),button(s,'پایان و پاک‌کردن','cancel')]]});
async function show(ctx,s,initial=false){
  if(!s.ok){const error={expired:'دسته منقضی یا حافظه پاک شده است. دوباره /import_student را بفرستید.',stale:'این دکمه قدیمی است؛ از دکمهٔ آخرین پیام استفاده کنید.',empty:'هنوز اطلاعاتی دریافت نشده است.',consent:'ابتدا شروع دریافت اینوستور را تأیید کنید.',batch_limit:'حد هر دسته ۵۰ پیام و ۱۰۰ حساب است. اکسل را بگیرید و دستهٔ جدید بسازید.',forbidden:'کنترل این دسته فقط در اختیار مدیر شروع‌کننده است.'};return tell(ctx,error[s.error]||'عملیات انجام نشد. از آخرین دکمه دوباره امتحان کنید.');}
  if(s.cancelled)return tell(ctx,'دسته پایان یافت و حافظهٔ موقت پاک شد. پیام‌ها و فایل‌های قبلی در تاریخچهٔ گروه باقی می‌مانند.');
  if(s.phase==='confirm')return tell(ctx,'این گروه خصوصی برای دریافت اطلاعات دانشجو آماده است. با «شروع دریافت اینوستور» تأیید می‌کنید رمزهای بدون برچسب یا با عنوان «رمز» در این دسته، Investor هستند؛ رمز Master نفرستید.\n\nبعد از آن پیام‌ها را یکی‌یکی فوروارد یا کپی کنید و «دریافت اکسل» را بزنید. متن خام و رمز در دیتابیس ذخیره نمی‌شوند؛ حافظه پس از ۱۵ دقیقه بی‌فعالیتی، حداکثر یک ساعت یا راه‌اندازی مجدد پاک می‌شود. پیام‌ها و اکسل در تاریخچهٔ گروه می‌مانند.',keyboard(s));
  return tell(ctx,initial?'دریافت شروع شد. پیام دانشجوها را فوروارد یا کپی کنید؛ در پایان «دریافت اکسل» را بزنید.':`${s.received} پیام دریافت شد · ${s.readyCount} حساب آماده · ${s.needsFix} برای بررسی در برگهٔ Review${s.duplicates?' · '+s.duplicates+' تکراری':''}`,keyboard(s));
}
async function start(ctx,previous){
  const current=previous.value;
  if(current?.nonce&&current.expiresAt>Date.now()&&current.owner!==String(ctx.from.id)&&OWNER_IDS.includes(String(current.owner)))return tell(ctx,'یک دسته در حال دریافت است. فقط مدیر شروع‌کننده می‌تواند آن را پایان دهد یا شروع جدید بزند.');
  const messageId=String(ctx.message?.message_id||ctx.callbackQuery?.id);
  if(current?.startMessage===messageId&&current.owner===String(ctx.from.id)){
    if(!current.nonce||current.expiresAt<=Date.now())return tell(ctx,'این فرمان قدیمی منقضی شده است. /import_student را به‌عنوان پیام جدید بفرستید.');
    const existing=await call(ctx,current,{action:'start',messageId:ctx.message?.message_id||ctx.callbackQuery?.id});
    return show(ctx,existing);
  }
  if(!ctx.callbackQuery&&Number(ctx.message?.message_id)<Number(current?.lastMessageId||0))return tell(ctx,'این فرمان قدیمی است و دستهٔ فعلی را تغییر نمی‌دهد. برای شروع جدید از آخرین دکمه استفاده کنید.');
  const nonce=crypto.randomUUID().replace(/-/g,'').slice(0,24),meta=await markStart(ctx,previous,nonce);
  if(!meta)return tell(ctx,'وضعیت گروه تغییر کرده است. دوباره /import_student را بفرستید.');
  const s=await call(ctx,meta,{action:'start',messageId:ctx.message?.message_id||ctx.callbackQuery?.id});
  if(s.ok)await expiry(ctx,s.nonce,s.expiresAt);await show(ctx,s,true);
}
async function document(ctx,bytes,options={},archive=false){
  if(!await groupAuth(ctx,archive))return false;
  const data=new FormData(),name=options.filename||'MetaFactory-'+new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date())+'.xlsx';
  data.set('chat_id',String(ctx.chat.id));data.set('document',new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name);
  data.set('caption',options.caption||'Students: حساب‌های آماده · Review: موارد نیازمند اصلاح · فقط برگهٔ Students را وارد MetaFactory کنید. ستون Master خالی است.');
  const thread=ctx.message?.message_thread_id||ctx.callbackQuery?.message?.message_thread_id;if(thread)data.set('message_thread_id',String(thread));
  try{const response=await fetch(`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendDocument`,{method:'POST',body:data,signal:AbortSignal.timeout(20000)});return (await response.json()).ok===true;}catch{return false;}
}
export function groupImportMiddleware(){return async(ctx,next)=>{
  const data=ctx.callbackQuery?.data||'',isButton=data.startsWith('SG:');
  if(!GROUP_TYPES.includes(ctx.chat?.type)){if(isButton){await answer(ctx,'این دکمه فقط در گروه خصوصی شروع‌کننده کار می‌کند.');return;}return next();}
  const text=ctx.message?.text??ctx.message?.caption??'',command=/^\/import_student(?:@[A-Za-z0-9_]+)?\s*$/.test(text);
  try{
    const previous=await metadata(ctx.env,ctx.chat.id),meta=previous.value;
    if(!command&&!isButton&&!meta?.enabled)return next();
    // Every configured-group update is consumed, including unauthorized/expired
    // input, so it cannot become library content, AI input or persisted forms.
    if(!await groupAuth(ctx)){
      const message='راه‌اندازی انجام نشد: گروه باید خصوصی، مدیر ارسال‌کننده دارای شناسهٔ ثبت‌شده و ادمین گروه باشد؛ ربات هم باید ادمین باشد و عضویت کانال مدیر برقرار باشد. ارسال با هویت ناشناس پشتیبانی نمی‌شود.';
      await answer(ctx,message);
      if(command&&numericOwner(ctx))await telegram(ctx.env,'sendMessage',{chat_id:ctx.chat.id,text:message}).catch(()=>{});
      return;
    }
    if(command)return start(ctx,previous);
    if(!meta?.nonce||meta.expiresAt<=Date.now()){
      if(meta?.nonce)await call(ctx,meta,{action:'cancel'}).catch(()=>{});
      await answer(ctx,'دسته منقضی شده است.');return tell(ctx,'برای شروع دستهٔ جدید، /import_student را در همین گروه بفرستید.');
    }
    let body;
    if(isButton){
      const match=/^SG:([a-f0-9]{24}):(\d+):(confirm|excel|undo|cancel|new)$/.exec(data);
      if(!match||match[1]!==meta.nonce||String(meta.owner)!==String(ctx.from.id)||String(ctx.callbackQuery.message?.chat?.id)!==String(ctx.chat.id)){await answer(ctx,'این دکمه متعلق به این مدیر و گروه نیست.');return;}
      if(match[3]==='new'){
        const live=await call(ctx,meta,{action:'peek'});if(!live.ok||live.revision!==Number(match[2])){await answer(ctx,'این دکمه قدیمی است.');return;}
        await answer(ctx);return start(ctx,previous);
      }
      body={action:match[3],revision:Number(match[2])};
    }else{
      if(!text)return tell(ctx,'فقط پیام متنی یا کپشن متنی را فوروارد کنید. فایل‌ها دریافت یا ذخیره نمی‌شوند.');
      body={action:'ingest',text,messageId:ctx.message.message_id};
    }
    const result=await call(ctx,meta,body);await answer(ctx);
    if(result.bytes){
      await expiry(ctx,meta.nonce,result.expiresAt);
      if(!await document(ctx,result.bytes))await tell(ctx,'ارسال اکسل کامل نشد. دوباره «دریافت اکسل» را بزنید.');return;
    }
    if(result.cancelled||result.error==='expired')await expiry(ctx,meta.nonce,0);
    else if(result.ok)await expiry(ctx,meta.nonce,result.expiresAt);
    await show(ctx,result,body.action==='confirm');
  }catch{
    // Do not log exceptions, payloads, FormData, usernames or credentials.
    await answer(ctx,'عملیات موقتاً انجام نشد.');
    try{await tell(ctx,'دریافت موقتاً در دسترس نیست؛ اطلاعات به بخش دیگری ارسال یا در دیتابیس ذخیره نشد. دوباره امتحان کنید.');}catch{}
  }
};}

export {groupAuth as verifyStudentGroup,tell as studentGroupText,document as studentGroupDocument};

// Archive intake is allowed for identified members of an enrolled private staff
// group. This does not grant them archive controls, exports or other bot features.
export async function verifyArchiveSender(ctx){
  if(!['group','supergroup'].includes(ctx.chat?.type)||!ctx.from?.id||ctx.from.is_bot||!/^\d+$/.test(String(ctx.from.id))||ctx.message?.sender_chat||ctx.editedMessage?.sender_chat)return false;
  const chat=await telegram(ctx.env,'getChat',{chat_id:ctx.chat.id});
  if(!chat.ok||!['group','supergroup'].includes(chat.result?.type)||chat.result.username||chat.result.active_usernames?.length||!ctx.me?.id)return false;
  const [user,bot,channel]=await Promise.all([
    telegram(ctx.env,'getChatMember',{chat_id:ctx.chat.id,user_id:ctx.from.id}),
    telegram(ctx.env,'getChatMember',{chat_id:ctx.chat.id,user_id:ctx.me.id}),
    checkChannelMembership(ctx.env,ctx.from.id),
  ]);
  const member=user.ok&&(['member','administrator','creator'].includes(user.result?.status)||(user.result?.status==='restricted'&&user.result?.is_member===true));
  return !!(member&&bot.ok&&bot.result?.status==='administrator'&&channel.member&&(!user.result.user?.id||String(user.result.user.id)===String(ctx.from.id)));
}

// Separate archive-specific wrappers keep the retired importer owner-only.
export const verifyInvestorGroup=ctx=>groupAuth(ctx,true);
export const investorGroupText=(ctx,text,markup)=>tell(ctx,text,markup,true);
export const investorGroupDocument=(ctx,bytes,options)=>document(ctx,bytes,options,true);
