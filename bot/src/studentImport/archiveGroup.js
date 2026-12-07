import {parseNameNote} from './archiveNames.js';
import {isInvestorAdmin,isInvestorAdminId} from './archiveAccess.js';
import {readConfig} from '../content/channel.js';
import {verifyInvestorGroup as verifyStudentGroup,verifyArchiveSender,investorGroupText as studentGroupText,investorGroupDocument as studentGroupDocument} from './group.js';
import {investorArchiveRows} from './archiveFilter.js';
import {readArchiveConfig,ensureArchiveConfig,claimArchiveNotice,hasArchiveKey} from './archiveConfig.js';
const TYPES=['group','supergroup'];
const currentMessage=ctx=>ctx.message||ctx.editedMessage||ctx.update?.edited_message;
const authorizedId=isInvestorAdmin;
const clean=value=>String(value||'').trim().slice(0,200);
const esc=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
async function answer(ctx,text){try{if(ctx.callbackQuery)await ctx.answerCallbackQuery(text?{text}:undefined);}catch{}}
export async function archiveRpc(ctx,config,body){
 const namespace=ctx.env.STUDENT_IMPORT_SESSIONS;if(!namespace)throw Error('Archive unavailable');
 const response=await namespace.get(namespace.idFromName('archive:'+ctx.chat.id)).fetch(new Request('https://student-import.internal/archive',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,scope:'archive',groupId:String(ctx.chat.id),caller:String(ctx.from.id),nonce:config.nonce,groupAuthorized:true,senderVerified:['ingest','withdraw'].includes(body.action)})}));
 if(response.ok&&response.headers.get('Content-Type')?.includes('spreadsheetml'))return{ok:true,bytes:new Uint8Array(await response.arrayBuffer()),nextCursor:response.headers.get('X-Archive-Next')||'',totalRows:Number(response.headers.get('X-Archive-Total'))||0,generatedAt:response.headers.get('X-Archive-Generated-At')||'',summary:JSON.parse(response.headers.get('X-Archive-Summary')||'{}')};
 return response.json();
}
const button=(ctx,c,text,action,cursor='')=>({text,callback_data:`SA:${c.nonce}:${ctx.from.id}:${action}${cursor?':'+cursor:''}`});
function keyboard(ctx,c,receive){return{inline_keyboard:[
 [button(ctx,c,'دریافت اکسل','excel')],
 [button(ctx,c,'موارد نیاز به اصلاح','issues')],
 [button(ctx,c,receive?'توقف دریافت خودکار':'فعال‌کردن دریافت خودکار Investor',receive?'off':'on')],
 ]};}
async function panel(ctx,c,extra=''){
 const status=await archiveRpc(ctx,c,{action:'status'});if(!status.ok)return failure(ctx,status);
 return studentGroupText(ctx,`${extra}${extra?'\n\n':''}دریافت خودکار: ${status.receive?'فعال':'متوقف'}\n${status.totalMessages||0} پیام · ${status.totalRows||0} ردیف ذخیره‌شده\n\nپیام‌های اعضای این گروه خصوصی دریافت می‌شوند؛ خروجی و کنترل فقط برای مدیران مجاز است. اطلاعاتِ قالب‌بندی‌شده برای خروجی بعدی، رمزگذاری و نگهداری می‌شوند؛ متن خام ذخیره نمی‌شود. قالب‌های آزاد، رمز با عنوان «رمز» و پیام‌های قدیمی مرتبط با حساب معاملاتی هم بررسی می‌شوند؛ اطلاعات قابل تشخیص ثبت و موارد مبهم جدا برای اصلاح نگه داشته می‌شوند. متن و فایل نامرتبط نادیده می‌ماند. Master پذیرفته نمی‌شود. توقف دریافت، آرشیو قبلی را پاک نمی‌کند. پیام‌ها و فایل‌ها در تاریخچهٔ گروه باقی می‌مانند.`,keyboard(ctx,c,status.receive));
}
async function failure(ctx,result){
 const messages={forbidden:'این دکمه برای این مدیر و گروه نیست.',stale:'پنل گروه تغییر کرده است؛ /investor_excel را دوباره بفرستید.',paused:'دریافت خودکار متوقف است؛ از پنل آن را فعال کنید.',key_unavailable:'ذخیرهٔ امن در دسترس نیست؛ اطلاعات ذخیره نشد.',input:'این پیام قابل دریافت نیست. متن کامل حساب را دوباره بفرستید.'};
 return studentGroupText(ctx,messages[result.error]||'عملیات انجام نشد. دریافت یا خروجی را دوباره امتحان کنید؛ اطلاعات ثبت‌شده حذف نشده‌اند.');
}
function identity(ctx,msg){
 const mentor={id:String(ctx.from.id),name:clean([ctx.from.first_name,ctx.from.last_name].filter(Boolean).join(' '))||clean(ctx.from.username)||String(ctx.from.id),username:clean(ctx.from.username)};
 const f=msg.forward_origin;let origin=null;
 if(f?.type==='user')origin={type:'user',id:String(f.sender_user?.id||''),name:clean([f.sender_user?.first_name,f.sender_user?.last_name].filter(Boolean).join(' ')),username:clean(f.sender_user?.username)};
 else if(f?.type==='hidden_user')origin={type:'hidden_user',name:clean(f.sender_user_name)};
 else if(f?.type==='channel'||f?.type==='chat')origin={type:f.type,id:String(f.chat?.id||f.sender_chat?.id||''),name:clean(f.chat?.title||f.sender_chat?.title)};
 return{mentor,origin};
}
export function archiveGroupMiddleware(){return async(ctx,next)=>{
 const data=ctx.callbackQuery?.data||'',isButton=data.startsWith('SA:');
 if(!TYPES.includes(ctx.chat?.type)){if(isButton){await answer(ctx,'این پنل متعلق به گروه خصوصی دیگری است.');return;}return next();}
 const msg=currentMessage(ctx),text=msg?.text??msg?.caption??'';
 const match=/^\/investor_excel(?:@([A-Za-z0-9_]+))?\s*$/.exec(text);
 const edited=!!(ctx.editedMessage||ctx.update?.edited_message);
 const command=!edited&&!!match&&(!match[1]||match[1].toLowerCase()===String(ctx.me?.username||'').toLowerCase());
 const promotion=ctx.myChatMember||ctx.update?.my_chat_member;
 const promoted=!!promotion&&promotion.new_chat_member?.status==='administrator'&&authorizedId(ctx);
 const accountCandidate=!text.startsWith('/')&&investorArchiveRows(text,msg?.message_id||1).length>0;
 const candidate=accountCandidate||!text.startsWith('/')&&!!parseNameNote(text);
 // Mixed-topic groups: unrelated text and files cause no parsing, writes,
 // downloads, acknowledgements or fallback into private bot services.
 if(!isButton&&!data.startsWith('SG:')&&!command&&!promoted&&!edited&&!candidate)return;
 let config;
 try{
  config=await readArchiveConfig(ctx.env,ctx.chat.id);
  let legacy=null;if(!config?.installed){try{legacy=JSON.parse(await readConfig(ctx.env,'student_group_'+ctx.chat.id)||'null');}catch{}}
  if(!config?.installed&&!legacy?.enabled&&!isButton&&!command&&!promoted&&!(accountCandidate&&authorizedId(ctx)))return;
  const controlling=command||promoted||isButton||data.startsWith('SG:');
  const allowed=(controlling||!config?.installed&&!legacy?.enabled)?await verifyStudentGroup(ctx):await verifyArchiveSender(ctx);
  if(!allowed){
    await answer(ctx,'فقط مدیر ثبت‌شده با هویت مشخص، ادمین گروه خصوصی و عضو کانال مجاز است؛ ربات هم باید ادمین باشد.');
    
    return;
  }
  if(!hasArchiveKey(ctx.env))return failure(ctx,{error:'key_unavailable'});
  if(!config?.installed){
    if(legacy?.enabled&&!controlling){
      const owner=String(legacy.owner||'');
      if(!isInvestorAdminId(owner)||!await verifyStudentGroup({env:ctx.env,chat:ctx.chat,me:ctx.me,from:{id:Number(owner),is_bot:false}}))return;
    }
    config=await ensureArchiveConfig(ctx.env,ctx.chat.id,legacy?.owner||ctx.from.id,{receive:true,migrated:!!legacy?.enabled});
  }
  if(promoted)return;
  if(command)return panel(ctx,config,'برای پیام‌های قدیمیِ دریافت‌نشده، آن‌ها را یک بار دوباره به گروه فوروارد کنید؛ ربات به تاریخچهٔ قدیمی دسترسی ندارد.');
  if(data.startsWith('SG:')){await answer(ctx,'پنل قبلی موقت بود؛ از پنل جدید استفاده کنید.');return panel(ctx,config);}
  if(isButton){
    const m=/^SA:([a-f0-9]{16}):([1-9][0-9]{0,15}):(on|off|excel|issues|status)(?::([a-z0-9]+\.[a-z0-9]+))?$/.exec(data);
    if(!m||m[1]!==config.nonce||m[2]!==String(ctx.from.id)||String(ctx.callbackQuery.message?.chat?.id)!==String(ctx.chat.id)){await answer(ctx,'این پنل برای مدیر دیگری است؛ /investor_excel را برای پنل خود بفرستید.');return;}
    await answer(ctx);
    const action=m[3],result=await archiveRpc(ctx,config,{action,cursor:m[4]||''});if(!result.ok)return failure(ctx,result);
    if(action==='on'||action==='off'||action==='status')return panel(ctx,config,action==='on'?'دریافت خودکار و ذخیرهٔ رمزگذاری‌شده فعال شد.':action==='off'?'دریافت پیام جدید متوقف شد؛ آرشیو قبلی برای خروجی باقی است.':'');
    if(action==='excel'){
      if(!await studentGroupDocument(ctx,result.bytes,{filename:'MetaFactory-'+(result.generatedAt||new Date().toISOString()).replace(/[:.]/g,'-')+'.xlsx',caption:`تهیه‌شده: ${result.generatedAt} UTC\nAccounts: ${result.summary?.accounts??result.totalRows} حساب یکتا · MetaFactory: ورود با آزمون گزینه‌های رمز · Students: حساب‌های تک‌رمزی · Review: فقط نام، شماره‌حساب و منتور موارد ناقص. فقط Students وارد برنامه می‌شود.${result.nextCursor?' ادامهٔ آرشیو در بخش بعدی است.':''}`}))return studentGroupText(ctx,'ارسال فایل انجام نشد. دوباره خروجی بگیرید؛ آرشیو پاک نشده است.');
    }else{
      if(!result.errors?.length)await studentGroupText(ctx,'در این بخش، مورد نیازمند اصلاح پیدا نشد.');
      for(const page of result.pages||[]){
        // Preformatted content is escaped by archiveView; use plain text here
        // to avoid HTML interpretation in the shared legacy group transport.
        const plain=page.replace(/^<pre>|<\/pre>$/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
        if(!await studentGroupText(ctx,plain))break;
      }
    }
    if(result.nextCursor)return studentGroupText(ctx,'بخش‌های بعدی آرشیو نیز موجود است.',{inline_keyboard:[[button(ctx,config,action==='excel'?'اکسل بخش بعد':'موارد بخش بعد',action,result.nextCursor)]]});
    return;
  }
  if(!msg)return;
  if(!candidate&&!edited)return;
  const canCapture=(config.captureMembers===true||config.captureMembers===1)||authorizedId(ctx);
  const withdraw=edited&&(!candidate||!config.receive||!canCapture);
  if(!withdraw&&(!candidate||!canCapture||!config.receive))return;
  const source=identity(ctx,msg),messageId=Number(msg.message_id),order=Number(ctx.update?.update_id??msg.edit_date??msg.date??msg.message_id);
  const reply=msg.reply_to_message;const replyRows=reply?investorArchiveRows(reply.text??reply.caption??'',reply.message_id):[];
  const result=await archiveRpc(ctx,config,{action:withdraw?'withdraw':'ingest',text:withdraw?undefined:text,messageId,order,edited,threadId:String(msg.message_thread_id||'0'),receivedAt:Number(msg.date)||Math.floor(Date.now()/1000),replyToMessageId:reply?.message_id,replyLogins:[...new Set(replyRows.map(r=>r.login).filter(Boolean))],...source});
  if(!result.ok)return failure(ctx,result);
  if(result.changed&&await claimArchiveNotice(ctx.env,ctx.chat.id,config.nonce)){
    const notice=`${result.removed?'نسخهٔ قبلی پیام ویرایش‌شده از آرشیو خارج شد':'اطلاعات ثبت شد'} · منتور ارسال‌کننده: ${source.mentor.name}${source.mentor.username?' (@'+source.mentor.username+')':''} · ID ${source.mentor.id}\n${result.totalMessages||0} پیام و ${result.totalRows||0} ردیف در آرشیو.`;
    if(authorizedId(ctx))await studentGroupText(ctx,notice,keyboard(ctx,config,true));
    else if(await verifyArchiveSender(ctx)){
      try{await fetch(`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify({chat_id:ctx.chat.id,text:notice})});}catch{}
    }
  }
 }catch{
  await answer(ctx,'عملیات موقتاً انجام نشد.');
  try{await studentGroupText(ctx,'ثبت یا دریافت خروجی موقتاً انجام نشد. پیام را دوباره فوروارد کنید یا /investor_excel را بفرستید.');}catch{}
 }
};}
