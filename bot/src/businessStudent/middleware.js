import {isInvestorAdminId,archivePrivateAdmin} from '../studentImport/archiveAccess.js';
import {businessAccess,telegram,availableDestinations,selectedDestination,saveDestination,groupAccess} from './access.js';
import {checkChannelMembership,memberFetch} from '../channelMembership.js';
import {ensureAdminCommands,INVESTOR_COMMANDS} from '../commands/registry.js';
import {isOwner} from '../owner.js';
const LABEL='فرم دانشجو در پیوی منتور';
async function answer(ctx,text){try{if(ctx.callbackQuery)await ctx.answerCallbackQuery({text:text||'دریافت شد'});}catch{}}
async function tell(ctx,text,reply_markup){
 if(!archivePrivateAdmin(ctx)||!await checkChannelMembership(ctx.env,ctx.from.id).then(x=>x.member))return;
 try{await memberFetch(ctx.env,`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:ctx.chat.id,text,...(reply_markup?{reply_markup}:{})})});}catch{}
}
const instructions='فرم دانشجو در پیوی منتور\n\n۱. در BotFather قابلیت اتصال ربات به حساب / Business Mode را فعال کنید.\n۲. در تنظیمات تلگرام حساب منتور، بخش اتصال ربات به حساب (Telegram Business / Chatbots یا دستیار حساب)، همین ربات را وصل کنید و دسترسی را فقط به گفت‌وگوهای مورد نظر بدهید؛ مجوز پاسخ‌دادن لازم است.\n۳. در همان پیوی دانشجو /student_form را بفرستید. فرم مرحله‌ای همان‌جا نمایش داده می‌شود؛ آیدی یا لینک لازم نیست.\n۴. دانشجو مراحل را تکمیل و تأیید نهایی می‌کند. خروجی به همان اکسل Investor اضافه می‌شود.\n\nبرای لغو فرم در همان پیوی /student_cancel را بفرستید.\nفقط حساب منتورِ ثبت‌شده مجاز است. دانشجو و منتور باید عضو کانال باشند. برای پاسخ‌گویی اتصال حساب، دانشجو باید در ۲۴ ساعت اخیر پیام داده باشد. فرم پس از ۳۰ دقیقه منقضی می‌شود. دسترسی حذف پیام‌های ارسالی و دریافتی برای پاک‌سازی فرم لازم است؛ پس از ثبت موفق فقط خروجی نهایی می‌ماند. رمز Master دریافت نمی‌شود.';
async function setup(ctx){
 if(!archivePrivateAdmin(ctx))return answer(ctx,'فقط مدیر ثبت‌شده در پیوی ربات مجاز است.');
 await ensureAdminCommands(ctx,isOwner(ctx)?undefined:INVESTOR_COMMANDS);
 const groups=await availableDestinations(ctx.env,ctx.from.id);
 if(!groups.length)return tell(ctx,'ابتدا آرشیو Investor را با /investor_excel در گروه خصوصی فعال کنید.');
 if(groups.length===1){await saveDestination(ctx.env,ctx.from.id,groups[0]);return tell(ctx,instructions);}
 await tell(ctx,'آرشیو مقصد فرم‌های این منتور را انتخاب کنید.',{inline_keyboard:groups.map(g=>[{text:'آرشیو '+g.groupId,callback_data:`BFS:${ctx.from.id}:${g.groupId}:${g.nonce}`}])});
}
export function businessStudentMiddleware(){return async(ctx,next)=>{
 const u=ctx.update||{},data=ctx.callbackQuery?.data||'',msg=u.business_message,edited=u.edited_business_message,deleted=u.deleted_business_messages;
 const privateSetup=ctx.chat?.type==='private'&&!msg&&!edited&&!deleted&&(/^\/student_form(?:@\w+)?\s*$/.test(ctx.message?.text||'')||ctx.message?.text===LABEL||data.startsWith('BFS:'));
 if(privateSetup){try{
  if(!archivePrivateAdmin(ctx)){await answer(ctx,'فقط مدیر ثبت‌شده مجاز است.');return;}
  if(data.startsWith('BFS:')){
   const m=/^BFS:([1-9]\d{0,15}):(-[1-9]\d{0,15}):([a-f0-9]{16})$/.exec(data);
   if(!m||m[1]!==String(ctx.from.id)||String(ctx.callbackQuery.message?.chat?.id)!==String(ctx.from.id)||!await groupAccess(ctx.env,ctx.from.id,m[2],m[3]))return answer(ctx,'این دکمه معتبر نیست.');
   await saveDestination(ctx.env,ctx.from.id,{groupId:m[2],nonce:m[3]});await answer(ctx);await tell(ctx,instructions);return;
  }
  await setup(ctx);
 }catch{await tell(ctx,'تنظیم فرم موقتاً انجام نشد؛ دوباره /student_form را بفرستید.');}return;}
 // Business chats are isolated from private CRM, AI, broadcasts and raw-text logs.
 if(u.business_connection)return;
 const callback=ctx.callbackQuery,message=callback?.message;
 const connectionId=msg?.business_connection_id||edited?.business_connection_id||deleted?.business_connection_id||message?.business_connection_id;
 if(!connectionId){if(data.startsWith('BF:')||data.startsWith('BFS:')){await answer(ctx,'این دکمه فقط در پیوی اصلی دانشجو و منتور کار می‌کند.');return;}return next();}
 try{
  if(edited)return; // Editing a Telegram answer cannot silently mutate a confirmed or draft field.
  const chat=msg?.chat||deleted?.chat||message?.chat;
  if(chat?.type!=='private'||!Number.isSafeInteger(chat.id)||chat.id<=0||msg?.sender_business_bot||msg?.from?.is_bot)return;
  const result=await telegram(ctx.env,'getBusinessConnection',{business_connection_id:connectionId}),c=result.result;
  if(!result.ok||!c?.is_enabled||!isInvestorAdminId(c.user?.id))return;
  const owner=String(c.user.id),student=String(chat.id),caller=String(callback?.from?.id||msg?.from?.id||student);
  if(!await businessAccess(ctx.env,{connectionId,owner,student}))return;
  let action='text',nonce,revision;
  if(msg&&caller===owner){
   if(msg.text==='/student_form')action='start';else if(msg.text==='/student_cancel')action='owner_cancel';else return;
   if(action==='start'&&!await selectedDestination(ctx.env,owner)){
    const groups=await availableDestinations(ctx.env,owner);if(groups.length===1)await saveDestination(ctx.env,owner,groups[0]);else {await telegram(ctx.env,'sendMessage',{business_connection_id:connectionId,chat_id:student,text:'منتور باید ابتدا در پیوی ربات /student_form را بفرستد و آرشیو مقصد را انتخاب کند.'});return;}
   }
  }else if(callback){
   const m=/^BF:([a-f0-9]{16}):([0-9a-z]+):([a-zA-Z0-9_]+)$/.exec(data);
   if(!m||caller!==student&&!(['cleanup','delete_receipt'].includes(m[3])&&caller===owner)){await answer(ctx,'این دکمه برای دانشجوی همین گفت‌وگو است.');return;}
   nonce=m[1];revision=parseInt(m[2],36);action=m[3];if(!['cleanup','delete_receipt'].includes(action))await answer(ctx);
  }else if(deleted)action='deleted';
  else if(caller!==student||msg?.forward_origin||typeof msg?.text!=='string')return;
  const ns=ctx.env.STUDENT_IMPORT_SESSIONS;if(!ns)return;
  const actor=ns.get(ns.idFromName('business:'+connectionId+':'+student));
  const response=await actor.fetch(new Request('https://student-import.internal/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'business',connectionId,owner,student,caller,action,updateId:u.update_id,messageId:msg?.message_id||message?.message_id||deleted?.message_ids?.[0],date:msg?.date,callback:!!callback,nonce,revision,text:msg?.text,replyToMessageId:msg?.reply_to_message?.message_id,deletedIds:deleted?.message_ids})}));
  const out=await response.json();
  if(callback&&['cleanup','delete_receipt'].includes(action))await answer(ctx,out.ok?(out.deleted?'پیام حذف شد.':'پیام‌های فرم پاک شدند.'):out.error==='cleanup_permissions'?'منتور باید دسترسی حذف پیام‌های ارسالی و دریافتی را فعال کند.':'حذف کامل نشد؛ دوباره امتحان کنید.');
  if(!out.ok&&action==='start')await telegram(ctx.env,'sendMessage',{business_connection_id:connectionId,chat_id:student,text:out.error==='cleanup_permissions'?'منتور باید در Chat Automation دسترسی Delete Sent Messages و Delete Received Messages را فعال کند؛ سپس فرم را دوباره شروع کند.':out.error==='membership'?'پس از عضویت در کانال، منتور دوباره فرم را شروع می‌کند.':out.error==='pending_commit'?'ثبت قبلی هنوز در حال بررسی است؛ دوباره دکمهٔ تأیید نهایی را بزنید.':'شروع فرم انجام نشد. منتور تنظیمات را در پیوی ربات با /student_form بررسی کند.'});
 }catch{await answer(ctx,'عملیات انجام نشد؛ دوباره امتحان کنید.');}
};}
