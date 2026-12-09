import {formHelp,isFormQuestion} from './help.js';
import {transliterateName,reviewRecords,escapeHTML,rawBlock} from '../studentImport/parser.js';
export const TTL=30*60*1000;
const digits=value=>value.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const fields=['name','platform','broker','type','login','server','password'];
const labels={name:'نام و نام خانوادگی',latin:'نام به حروف لاتین',platform:'متاتریدر',broker:'بروکر',type:'نوع حساب',login:'شماره‌حساب',server:'نام کامل سرور',password:'رمز Investor'};
const names=value=>value.length<=150&&/^[\p{L}\p{M} .()’'\-\u200c]+$/u.test(value)&&value.trim().split(/\s+/).length>=2;
const latin=value=>names(value)&&/^[A-Za-z .()’'\-]+$/.test(value);
export function createDraft(meta,now=Date.now()){return {...meta,nonce:crypto.randomUUID().replaceAll('-','').slice(0,16),revision:0,phase:'invited',fields:{},createdAt:now,expiresAt:now+TTL,seen:[]};}
export function formRecord(s){const f=s.fields;return {originalName:f.name,latinName:f.latin,platform:f.platform,login:f.login,server:f.server,investorPassword:f.password,investorCandidates:[f.password,...(f.second?[f.second]:[])],passwordSource:'explicit-investor',issues:[]};}
export function validateField(field,input,s){
 if(typeof input!=='string'||input.length>3000)return {error:'لطفاً فقط مقدار همان مرحله را به‌صورت متن بفرستید.'};
 const value=field==='password'||field==='second'?input:input.trim();
 if(field==='name'&&!names(value))return {error:'نام و نام خانوادگی کامل را بدون توضیح اضافه وارد کنید.'};
 if(field==='latin'&&!latin(value))return {error:'نام و نام خانوادگی را با حروف لاتین وارد کنید.'};
 if(field==='platform'&&!['MT4','MT5'].includes(value))return {error:'MT4 یا MT5 را از دکمه‌ها انتخاب کنید.'};
 if(field==='broker'&&(!/^[\p{L}\p{N} .()\-]{2,100}$/u.test(value)||/\r|\n/.test(value)))return {error:'نام بروکر را در یک خط بنویسید.'};
 if(field==='type'&&!['Demo','Real'].includes(value))return {error:'Demo یا Real را از دکمه‌ها انتخاب کنید.'};
 if(field==='login'){const login=digits(value);if(!/^\d{4,20}$/.test(login)||/^0+$/.test(login)||/^(?:09\d{9}|989\d{9})$/.test(login))return {error:'شماره‌حساب معاملاتی را فقط با رقم وارد کنید؛ شماره موبایل پذیرفته نیست.'};return {value:login};}
 if(field==='server'){
  const sample={originalName:'Synthetic Student',latinName:'Synthetic Student',platform:'MT5',login:'00123456',server:value,investorPassword:'Synthetic9!',issues:[]};
  if(!reviewRecords([sample]).ready.length)return {error:'نام کامل سرور را عیناً از متاتریدر کپی کنید؛ Demo، Real یا نام بروکر به‌تنهایی کافی نیست.'};
  if(s.fields.type==='Demo'&&/real|live/i.test(value)||s.fields.type==='Real'&&/demo/i.test(value))return {error:'سرور با نوع حساب انتخاب‌شده سازگار نیست؛ نوع حساب یا سرور را اصلاح کنید.'};
 }
 if(['password','second'].includes(field)){
  if(/^(?:master(?:\s+password)?|trading\s+password|رمز\s*(?:اصلی|مستر))\s*[:：=]/iu.test(value))return {error:'رمز Master پذیرفته نیست. فقط مقدار رمز Investor / Read-only را بفرستید.',master:true};
  if(/[^\x20-\x7e]/.test(value))return {error:'رمز را با صفحه‌کلید انگلیسی وارد کنید؛ حروف و اعداد فارسی یا ایموجی پذیرفته نیستند. رمز به‌صورت خودکار تغییر نمی‌کند.'};
  if(!value||value.length>256||/[\u0000-\u001f\u007f]/.test(value)||value!==value.trim())return {error:'رمز Investor را در یک خط و بدون فاصله در ابتدا و انتها وارد کنید؛ فاصله‌های داخلی و علائم حفظ می‌شوند.'};
  if(/^(?:password|pass|investor(?:\s+(?:password|pass))?|رمز|پسورد)\s*[:：=]/iu.test(value))return {error:'فقط خود رمز Investor را بدون برچسب و توضیح بفرستید.'};
 }
 return {value};
}
export function advance(s,event){
 const {action,text}=event;
 if(action==='cancel')return {cancelled:true};
 if(action==='help'||action==='text'&&isFormQuestion(text)){const help=formHelp(s.phase,text,action==='help');return {help,unrelated:help.startsWith('برای این سؤال')};}
 if(action==='back'){
  if(s.phase==='edit'){s.phase='review';delete s.editing;delete s.returning;}
  else if(s.editing||s.phase==='second'){s.phase=s.editReturn||'edit';delete s.editing;delete s.returning;delete s.editReturn;}
  else if(s.phase==='review'){s.phase='password';s.returning=true;}
  else if(fields.includes(s.phase)){const index=fields.indexOf(s.phase);s.phase=index?fields[index-1]:'invited';s.returning=index>0;}
  else return {error:'از دکمه‌های همین مرحله استفاده کنید.'};
  s.revision++;return {};
 }
 if(action==='clear_second'){
  if(!['review','edit','second'].includes(s.phase)||!s.fields.second)return {error:'رمز جایگزینی برای حذف وجود ندارد.'};
  delete s.fields.second;delete s.editing;delete s.editReturn;delete s.returning;s.phase='review';s.revision++;return {};
 }
 if(action==='begin'&&s.phase==='invited'){s.phase='name';delete s.returning;s.revision++;return {};}
 if(action==='edit'&&s.phase==='review'){s.phase='edit';s.revision++;return {};}
 if(action?.startsWith('field_')&&s.phase==='edit'&&fields.includes(action.slice(6))){s.phase=action.slice(6);s.editing=true;s.editReturn='edit';delete s.returning;s.revision++;return {};}
 if(action==='review'&&['edit','secondOffer'].includes(s.phase)){s.phase='review';s.revision++;return {};}
 if(action==='second'&&['review','edit'].includes(s.phase)){s.editReturn=s.phase;s.phase='second';s.editing=true;delete s.returning;s.revision++;return {};}
 if(action==='confirm'&&s.phase==='review'){
  const record=formRecord(s);if(!reviewRecords([record]).ready.length||!s.fields.broker||!s.fields.type||s.fields.type==='Demo'&&/real|live/i.test(record.server)||s.fields.type==='Real'&&/demo/i.test(record.server))return {error:'اطلاعات کامل یا سازگار نیست؛ از اصلاح اطلاعات استفاده کنید.'};return {commit:true,record};
 }
 let value=text;
 if(action==='keep'&&s.returning&&fields.includes(s.phase))value=s.fields[s.phase];
 else if(['MT4','MT5'].includes(action)&&s.phase==='platform')value=action;

 else if(['Demo','Real'].includes(action)&&s.phase==='type')value=action;
 else if(action&&action!=='text')return {error:'از دکمه‌های همین مرحله استفاده کنید.'};
 if(![...fields,'second'].includes(s.phase))return {error:'از دکمه‌های همین مرحله استفاده کنید.'};
 const checked=validateField(s.phase,value,s);if(checked.error){if(checked.master){delete s.fields.password;delete s.fields.second;s.phase='password';s.editing=true;s.revision++;}return checked;}
 delete s.returning;delete s.editReturn;const field=s.phase;s.fields[field]=checked.value;
 if(field==='name'){s.fields.latin=latin(checked.value)?checked.value:transliterateName(checked.value.replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/gu,'').replace(/ى/g,'ی').replace(/ة/g,'ه'));s.phase=s.editing?'review':'platform';delete s.editing;}
 else if(s.editing){s.phase='review';delete s.editing;}
 else s.phase=fields[fields.indexOf(field)+1]||'review';
 s.revision++;return {};
}
export function prompt(s){
 const rows=[],button=(text,action)=>({text,callback_data:`BF:${s.nonce}:${s.revision.toString(36)}:${action}`});
 let text='';
 if(s.phase==='invited'){text='اطلاعات حساب معاملاتی خود را در ۷ مرحله وارد کنید؛ در پایان می‌توانید آن را بررسی و اصلاح کنید.';rows.push([button('شروع تکمیل اطلاعات','begin')]);}
 else if(s.phase==='review'){
  const f=s.fields;text=`بررسی نهایی اطلاعات\nنام: ${f.name}\nپلتفرم: ${f.platform}\nبروکر: ${f.broker}\nنوع حساب: ${f.type}\nشماره‌حساب: ${f.login}\nسرور: ${f.server}\nرمز Investor: ••••••••${f.second?'\nرمز جایگزین: ثبت شده':''}`;
  rows.push([button('تأیید نهایی','confirm')],[button('اصلاح اطلاعات','edit')]);
 }else if(s.phase==='edit'){text='کدام قسمت را اصلاح می‌کنید؟';for(const field of fields)rows.push([button(labels[field],'field_'+field)]);rows.push([button(s.fields.second?'تغییر رمز جایگزین':'رمز دوم هم دارم','second')]);if(s.fields.second)rows.push([button('حذف رمز جایگزین','clear_second')]);}
 else{
  text={name:'۱ از ۷ — نام کامل\nنام و نام خانوادگی خودتان را بنویسید.',platform:'۲ از ۷ — نسخهٔ متاتریدر\nحسابتان در MT4 است یا MT5؟',broker:'۳ از ۷ — بروکر\nنام بروکر حسابتان را فارسی یا انگلیسی بنویسید.',type:'۴ از ۷ — نوع حساب\nحسابتان آزمایشی است یا واقعی؟',login:'۵ از ۷ — شماره‌حساب\nشماره‌حساب خودتان را از محل فلش «شماره حساب» بنویسید.',server:'۶ از ۷ — سرور\nنام سرور حساب خودتان را از محل مشخص‌شده در تصویر بنویسید.',password:'۷ از ۷ — رمز مشاهده\nرمز Investor / Read-only را بفرستید؛ رمز اصلی حساب را نفرستید.',second:'رمز Investor جایگزین را بفرستید.'}[s.phase]||'دوباره شروع کنید.';
  if(s.phase==='platform')rows.push([button('MT4','MT4'),button('MT5','MT5')]);
  if(s.phase==='type')rows.push([button('آزمایشی (Demo)','Demo'),button('واقعی (Real)','Real')]);
 }
 if(s.returning&&fields.includes(s.phase)&&s.fields[s.phase]&&!validateField(s.phase,s.fields[s.phase],s).error){
  if(s.phase!=='password')text+='\nمقدار فعلی: '+s.fields[s.phase];
  rows.push([button(s.phase==='password'?'استفاده از رمز قبلی':'بدون تغییر، ادامه','keep')]);
 }
 if(s.phase==='second'&&s.fields.second)rows.push([button('حذف رمز جایگزین','clear_second')]);
 const navigation=[];if(s.phase!=='invited')navigation.push(button('بازگشت','back'));navigation.push(button('انصراف و حذف فرم','cancel'));rows.push(navigation);return {text,reply_markup:{inline_keyboard:rows}};
}

// The copy block is produced only after a successful save, in the same bound chat.
export function accountReceipt(s){
 const block=rawBlock(formRecord(s));
 return {text:'اطلاعات حساب ثبت شد ✅\n\n<pre>'+escapeHTML(block)+'</pre>'+(s.fields.second?'\nرمز جایگزین هم ثبت شد.':''),parse_mode:'HTML'};
}
