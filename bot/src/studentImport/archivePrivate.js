import {ensureAdminCommands,INVESTOR_COMMANDS} from '../commands/registry.js';
import {mainMenuKeyboard} from '../menu.js';
import {isOwner} from '../owner.js';
import {archivePrivateAdmin as importAdmin,isInvestorAdminId} from './archiveAccess.js';
import {IMPORT_LABEL} from './access.js';
import {getUserState,clearUserState} from '../db.js';
import {checkChannelMembership,memberFetch} from '../channelMembership.js';
import {verifyInvestorGroup as verifyStudentGroup} from './group.js';
import {readArchiveConfig} from './archiveConfig.js';
import {archiveRpc} from './archiveGroup.js';
import {investorArchiveRows} from './archiveFilter.js';
const LABEL='دریافت اکسل Investor';
const textOf=ctx=>ctx.message?.text??ctx.message?.caption??ctx.editedMessage?.text??ctx.editedMessage?.caption??'';
async function answer(ctx,text){try{if(ctx.callbackQuery)await ctx.answerCallbackQuery(text?{text}:undefined);}catch{}}
async function tell(ctx,text,reply_markup){
 if(!importAdmin(ctx)||!(await checkChannelMembership(ctx.env,ctx.from.id)).member)return;
 try{await memberFetch(ctx.env,`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:ctx.chat.id,text,...(reply_markup?{reply_markup}:{})})});}catch{}
}
function forGroup(ctx,groupId){return {env:ctx.env,from:ctx.from,me:ctx.me,chat:{id:Number(groupId),type:'supergroup'}};}
async function permitted(ctx,groupId){return importAdmin(ctx)&&await verifyStudentGroup(forGroup(ctx,groupId));}
async function deliver(ctx,groupId,nonce,action='excel'){
 const config=await readArchiveConfig(ctx.env,groupId);
 if(!config?.installed||nonce&&config.nonce!==nonce||!await permitted(ctx,groupId)){await answer(ctx,'دسترسی این مدیر به گروه تأیید نشد.');return;}
 const result=await archiveRpc(forGroup(ctx,groupId),config,{action});
 if(!result.ok){await tell(ctx,'دریافت خروجی انجام نشد؛ دوباره امتحان کنید.');return;}
 if(action==='issues'){
  if(!result.errors?.length)await tell(ctx,'مورد نیازمند اصلاح پیدا نشد.');
  for(const page of result.pages||[])await tell(ctx,page.replace(/^<pre>|<\/pre>$/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
  return;
 }
 // Verify again immediately before sending confidential data to this private chat.
 if(!await permitted(ctx,groupId))return;
 const data=new FormData(),stamp=result.generatedAt||new Date().toISOString();
 data.set('chat_id',String(ctx.chat.id));data.set('document',new Blob([result.bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'MetaFactory-'+stamp.replace(/[:.]/g,'-')+'.xlsx');
 data.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:'دریافت مجدد اکسل به‌روز',callback_data:`AX:${groupId}:${config.nonce}:${ctx.from.id}:excel`}],[{text:'موارد نیاز به اصلاح',callback_data:`AX:${groupId}:${config.nonce}:${ctx.from.id}:issues`}]]}));
 data.set('caption',`اکسل کامل آرشیو تا لحظهٔ درخواست · ${stamp} UTC\nAccounts: ${result.summary?.accounts??result.totalRows} حساب یکتا · MetaFactory: آزمون گزینه‌های رمز · Students: تک‌رمزی · Review: نام، شماره‌حساب و منتور موارد ناقص.`);
 try{
  const response=await memberFetch(ctx.env,`https://api.telegram.org/bot${ctx.env.BOT_TOKEN}/sendDocument`,{method:'POST',body:data,signal:AbortSignal.timeout(20000)});
  if(!(await response.json()).ok)await tell(ctx,'ارسال فایل انجام نشد؛ دوباره خروجی بگیرید.');
 }catch{await tell(ctx,'ارسال فایل انجام نشد؛ دوباره خروجی بگیرید.');}
}
export function archivePrivateMiddleware(){return async(ctx,next)=>{
 if(ctx.chat?.type!=='private')return next();
 const data=ctx.callbackQuery?.data||'',text=textOf(ctx),old=/^\/import_student(?:@\w+)?(?:\s|$)/.test(text)||text===IMPORT_LABEL||data.startsWith('SI:')||data.startsWith('SG:');
 const command=/^\/investor_excel(?:@\w+)?\s*$/.test(text)||text===LABEL,isButton=data.startsWith('AX:');
 if(importAdmin(ctx)&&(command||isButton||old))await ensureAdminCommands(ctx,isOwner(ctx)?undefined:INVESTOR_COMMANDS);
 // Retire cached old buttons and prevent Investor credentials from reaching AI,
 // broadcast drafts or persistent private forms. No private intake remains wired.
 let retired=false;
 if(importAdmin(ctx)){const state=await getUserState(ctx.env,ctx.from.id);if(state?.current_flow==='student_import'){await clearUserState(ctx.env,ctx.from.id);retired=true;}}
 if(old||retired&&!command&&!isButton||investorArchiveRows(text).length||/(?:invest(?:or|ot)\s+password|read[ -]only\s+password|رمز\s*(?:اینوستور|سرمایه[‌ ]گذار))\s*[:：=]/iu.test(text)){
  await answer(ctx,'دریافت اطلاعات فقط در گروه انجام می‌شود.');
  if(importAdmin(ctx))await tell(ctx,'ارسال مستقیم اطلاعات دانشجو حذف شده است. اطلاعات Investor را در گروه خصوصی بفرستید؛ برای اکسل به‌روز دستور /investor_excel را بفرستید.',await mainMenuKeyboard(ctx.env,ctx));
  return;
 }
 if(!command&&!isButton)return next();
 if(!importAdmin(ctx)||!isInvestorAdminId(ctx.from.id)){await answer(ctx,'فقط مدیر ثبت‌شده مجاز است.');return;}
 try{
  if(isButton){
   const m=/^AX:(-[1-9]\d{0,15}):([a-f0-9]{16}):([1-9]\d{0,15}):(excel|issues)$/.exec(data);
   if(!m||m[3]!==String(ctx.from.id)||String(ctx.callbackQuery.message?.chat?.id)!==String(ctx.chat.id)){await answer(ctx,'این دکمه متعلق به این مدیر و گفتگو نیست.');return;}
   await answer(ctx);return deliver(ctx,m[1],m[2],m[4]);
  }
  const found=await ctx.env.DB.prepare("SELECT key FROM bot_config WHERE key LIKE 'student_archive_group_-%' ORDER BY key").all(),groups=[];
  for(const row of found.results||[]){const groupId=row.key.replace('student_archive_group_',''),config=await readArchiveConfig(ctx.env,groupId);if(config?.installed&&await permitted(ctx,groupId))groups.push({groupId,config});}
  if(!groups.length)return tell(ctx,'گروه مجازی ثبت نشده است. در سوپرگروه خصوصی که ربات ادمین است، مدیر ثبت‌شده یک بار /investor_excel را بفرستد؛ سپس دریافت خودکار فعال است.');
  if(groups.length===1)return deliver(ctx,groups[0].groupId,groups[0].config.nonce);
  return tell(ctx,'گروه مورد نظر را برای دریافت آخرین اکسل انتخاب کنید.',{inline_keyboard:groups.map(g=>[{text:'اکسل گروه '+g.groupId,callback_data:`AX:${g.groupId}:${g.config.nonce}:${ctx.from.id}:excel`}])});
 }catch{await answer(ctx,'خروجی موقتاً در دسترس نیست.');await tell(ctx,'دریافت خروجی موقتاً انجام نشد؛ دوباره امتحان کنید.');}
};}
