import {formHelp,isFormQuestion} from './help.js';
import {transliterateName,reviewRecords,escapeHTML,rawBlock} from '../studentImport/parser.js';
export const TTL=30*60*1000;
const digits=value=>value.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
export const CHECKLIST_FIELDS=[['name','نام و نام خانوادگی'],['login','Account Number'],['password','Investor Password'],['broker','Broker Name'],['server','Server (Real / Demo)'],['platform','Platform (MT4 / MT5)']];
const fields=CHECKLIST_FIELDS.map(([key])=>key);
const labels={name:'نام و نام خانوادگی',latin:'نام به حروف لاتین',platform:'متاتریدر',broker:'بروکر',type:'نوع حساب',login:'شماره‌حساب',server:'نام کامل سرور',password:'رمز Investor'};
const names=value=>value.length<=150&&/^[\p{L}\p{M} .()’'\-\u200c]+$/u.test(value)&&value.trim().split(/\s+/).length>=2;
const latin=value=>names(value)&&/^[A-Za-z .()’'\-]+$/.test(value);
export function createDraft(meta,now=Date.now()){return {...meta,nonce:crypto.randomUUID().replaceAll('-','').slice(0,16),revision:0,phase:'home',fields:{},createdAt:now,expiresAt:now+TTL,seen:[]};}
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
  if(s.fields.type==='Demo'&&serverTypes(value).includes('Real')||s.fields.type==='Real'&&serverTypes(value).includes('Demo'))return {error:'سرور با نوع حساب انتخاب‌شده سازگار نیست؛ نوع حساب یا سرور را اصلاح کنید.'};
 }
 if(['password','second'].includes(field)){
  if(/^(?:master(?:\s+password)?|trading\s+password|رمز\s*(?:اصلی|مستر))\s*[:：=]/iu.test(value))return {error:'رمز Master پذیرفته نیست. فقط مقدار رمز Investor / Read-only را بفرستید.',master:true};
  if(/[^\x20-\x7e]/.test(value))return {error:'رمز را با صفحه‌کلید انگلیسی وارد کنید؛ حروف و اعداد فارسی یا ایموجی پذیرفته نیستند. رمز به‌صورت خودکار تغییر نمی‌کند.'};
  if(!value||value.length>256||/[\u0000-\u001f\u007f]/.test(value)||value!==value.trim())return {error:'رمز Investor را در یک خط و بدون فاصله در ابتدا و انتها وارد کنید؛ فاصله‌های داخلی و علائم حفظ می‌شوند.'};
  if(/^(?:password|pass|investor(?:\s+(?:password|pass))?|رمز|پسورد)\s*[:：=]/iu.test(value))return {error:'فقط خود رمز Investor را بدون برچسب و توضیح بفرستید.'};
 }
 return {value};
}
function serverTypes(server){
 const types=[];if(/(?:^|[-_.\s])demo(?:\d+)?(?=$|[-_.\s])/i.test(server||''))types.push('Demo');if(/(?:^|[-_.\s])(?:real|live)(?:\d+)?(?=$|[-_.\s])/i.test(server||''))types.push('Real');return types;
}
export function checklistStatus(s){
 const f=s.fields,status={};
 for(const field of fields)status[field]=typeof f[field]==='string'&&!validateField(field,f[field],s).error;
 status.name=status.name&&typeof f.latin==='string'&&!validateField('latin',f.latin,s).error;
 if(status.name)status.name=reviewRecords([{originalName:f.name,latinName:f.latin,platform:'MT5',login:'00123456',server:'Synthetic-Demo',investorPassword:'Synthetic9!',issues:[]}]).ready.length===1;
 status.server=status.server&&['Demo','Real'].includes(f.type);
 return status;
}
const home=s=>{s.phase='home';delete s.editing;delete s.returning;delete s.editReturn;};
export function advance(s,event){
 const {action,text}=event;
 // Old private buttons may still arrive, but no cancellation or extra fields
 // are offered on the current checklist.
 if(action==='cancel')return {cancelled:true};
 if(['review','edit','invited'].includes(s.phase))home(s);
 if(action==='help'||action==='text'&&isFormQuestion(text)){const help=formHelp(s.phase,text,action==='help');return {help,unrelated:help.startsWith('برای این سؤال')};}
 if(action==='back'){
  if(s.phase==='type')s.phase='server';else if(s.phase!=='home')home(s);else return {error:'یکی از موارد فرم را انتخاب کنید.',unrelated:true};
  s.revision++;return {};
 }
 if(['edit','review'].includes(action)){home(s);s.revision++;return {};}
 if(action==='begin'&&s.phase==='home'){s.phase='name';s.revision++;return {};}
 if(action?.startsWith('field_')&&s.phase==='home'&&fields.includes(action.slice(6))){s.phase=action.slice(6);s.revision++;return {};}
 if(action==='confirm'&&s.phase==='home'){
  const status=checklistStatus(s),missing=CHECKLIST_FIELDS.filter(([key])=>!status[key]).map(([,label])=>label);
  if(missing.length)return {error:'این موارد را کامل کنید: '+missing.join('، ')};
  const record=formRecord(s);if(!reviewRecords([record]).ready.length)return {error:'اطلاعات کامل یا سازگار نیست؛ مورد نادرست را اصلاح کنید.'};return {commit:true,record};
 }
 if(s.phase==='home')return {error:'یکی از موارد فرم را انتخاب کنید.',unrelated:true};
 let value=text;
 if(['MT4','MT5'].includes(action)&&s.phase==='platform')value=action;
 else if(['Demo','Real'].includes(action)&&s.phase==='type')value=action;
 else if(action&&action!=='text')return {error:'از دکمه‌های همین بخش استفاده کنید.'};
 if(![...fields,'type'].includes(s.phase))return {error:'یکی از موارد فرم را انتخاب کنید.',unrelated:true};
 const field=s.phase,probe=field==='server'?{fields:{...s.fields,type:''}}:s;
 const checked=validateField(field,value,probe);
 if(checked.error){if(checked.master){delete s.fields.password;delete s.fields.second;s.revision++;}return checked;}
 if(field==='type'){
  const serverCheck=validateField('server',s.fields.server,{fields:{...s.fields,type:checked.value}});
  if(serverCheck.error)return {error:serverCheck.error};s.fields.type=checked.value;home(s);
 }else{
  s.fields[field]=checked.value;
  if(field==='name')s.fields.latin=latin(checked.value)?checked.value:transliterateName(checked.value.replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/gu,'').replace(/ى/g,'ی').replace(/ة/g,'ه'));
  if(field==='server'){const types=serverTypes(checked.value);if(types.length===1){s.fields.type=types[0];home(s);}else{delete s.fields.type;s.phase='type';}}
  else home(s);
 }
 s.revision++;return {};
}
export function prompt(s){
 const rows=[],button=(text,action)=>({text,callback_data:`BF:${s.nonce}:${s.revision.toString(36)}:${action}`});
 let text;
 if(s.phase==='home'||['review','edit','invited'].includes(s.phase)){
  text='اطلاعات حساب خود را تکمیل کنید.\nهر مورد را انتخاب کنید؛ پس از تکمیل، تیک می‌خورد.';
  const status=checklistStatus(s);for(const [key,label]of CHECKLIST_FIELDS)rows.push([button((status[key]?'✅ ':'⬜️ ')+label,'field_'+key)]);
  rows.push([button('تأیید نهایی','confirm')]);
 }else{
  text={name:'نام و نام خانوادگی خودتان را بنویسید.',login:'شماره‌حساب خودتان را از محل فلش «شماره حساب» بنویسید.',password:'رمز Investor / Read-only را بفرستید؛ رمز اصلی حساب را نفرستید.',broker:'نام بروکر حسابتان را فارسی یا انگلیسی بنویسید.',server:'نام سرور حساب خودتان را از محل مشخص‌شده در تصویر بنویسید.',type:'این حساب آزمایشی است یا واقعی؟',platform:'حسابتان در MT4 است یا MT5؟'}[s.phase]||'یکی از موارد فرم را انتخاب کنید.';
  const current=s.fields[s.phase];if(current)text+='\nمقدار فعلی: '+(['password','second'].includes(s.phase)?'••••••••':current);
  if(s.phase==='platform')rows.push([button('MT4','MT4'),button('MT5','MT5')]);
  if(s.phase==='type')rows.push([button('آزمایشی (Demo)','Demo'),button('واقعی (Real)','Real')]);
  rows.push([button('مرحله قبل','back')]);
 }
 return {text,reply_markup:{inline_keyboard:rows}};
}

// The copy block is produced only after a successful save, in the same bound chat.
export function accountReceipt(s){
 const block=rawBlock(formRecord(s));
 return {text:'ثبت شد. متن زیر را کپی و همین‌جا ارسال کنید.\n\n<pre>'+escapeHTML(block)+'</pre>',parse_mode:'HTML',block};
}
