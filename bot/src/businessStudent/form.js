import {transliterateName,reviewRecords} from '../studentImport/parser.js';
export const TTL=30*60*1000;
const digits=value=>value.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const fields=['name','latin','platform','broker','type','login','server','password'];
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
 if(action==='begin'&&s.phase==='invited'){s.phase='name';s.revision++;return {};}
 if(action==='edit'&&s.phase==='review'){s.phase='edit';s.revision++;return {};}
 if(action?.startsWith('field_')&&s.phase==='edit'&&fields.includes(action.slice(6))){s.phase=action.slice(6);s.editing=true;s.revision++;return {};}
 if(action==='review'&&['edit','secondOffer'].includes(s.phase)){s.phase='review';s.revision++;return {};}
 if(action==='second'&&s.phase==='review'){s.phase='second';s.editing=true;s.revision++;return {};}
 if(action==='confirm'&&s.phase==='review'){
  const record=formRecord(s);if(!reviewRecords([record]).ready.length||!s.fields.broker||!s.fields.type||s.fields.type==='Demo'&&/real|live/i.test(record.server)||s.fields.type==='Real'&&/demo/i.test(record.server))return {error:'اطلاعات کامل یا سازگار نیست؛ از اصلاح اطلاعات استفاده کنید.'};return {commit:true,record};
 }
 let value=text;
 if(action==='latin_ok'&&s.phase==='latin')value=s.fields.latin;
 else if(['MT4','MT5'].includes(action)&&s.phase==='platform')value=action;
 else if(action==='trusted'&&s.phase==='broker')value='WM Markets';
 else if(['Demo','Real'].includes(action)&&s.phase==='type')value=action;
 else if(action&&action!=='text')return {error:'از دکمه‌های همین مرحله استفاده کنید.'};
 if(![...fields,'second'].includes(s.phase))return {error:'از دکمه‌های همین مرحله استفاده کنید.'};
 const checked=validateField(s.phase,value,s);if(checked.error){if(checked.master){delete s.fields.password;delete s.fields.second;s.phase='password';s.editing=true;s.revision++;}return checked;}
 const field=s.phase;s.fields[field]=checked.value;
 if(field==='name'){s.fields.latin=latin(checked.value)?checked.value:transliterateName(checked.value);s.phase='latin';}
 else if(s.editing){s.phase='review';delete s.editing;}
 else s.phase=fields[fields.indexOf(field)+1]||'review';
 s.revision++;return {};
}
export function prompt(s){
 const rows=[],button=(text,action)=>({text,callback_data:`BF:${s.nonce}:${s.revision.toString(36)}:${action}`});
 let text='';
 if(s.phase==='invited'){text='برای ثبت اطلاعات حساب معاملاتی، مراحل را همین‌جا تکمیل کنید. فقط رمز Investor / Read-only لازم است؛ رمز Master نفرستید. تا تأیید نهایی امکان اصلاح دارید. پیام‌ها در تاریخچهٔ خصوصی تلگرام باقی می‌مانند.';rows.push([button('شروع تکمیل اطلاعات','begin')]);}
 else if(s.phase==='review'){
  const f=s.fields;text=`پیش‌نمایش اطلاعات\nنام: ${f.name}\nنام لاتین: ${f.latin}\nپلتفرم: ${f.platform}\nبروکر: ${f.broker}\nنوع حساب: ${f.type}\nشماره‌حساب: ${f.login}\nسرور: ${f.server}\nرمز Investor: ••••••••${f.second?'\nرمز جایگزین: ثبت شده':''}\n\nتأیید نهایی یعنی ثبت اطلاعات؛ صحت اتصال بعداً در MetaFactory بررسی می‌شود.`;
  rows.push([button('تأیید نهایی','confirm')],[button('اصلاح اطلاعات','edit'),button('رمز دوم هم دارم','second')]);
 }else if(s.phase==='edit'){text='کدام قسمت را اصلاح می‌کنید؟';for(const field of fields)rows.push([button(labels[field],'field_'+field)]);rows.push([button('بازگشت به پیش‌نمایش','review')]);}
 else{
  text={name:'نام و نام خانوادگی کامل خود را بنویسید.',latin:`نام اصلی: ${s.fields.name}\nنام لاتین پیشنهادی: ${s.fields.latin||'نامشخص'}\nاملای درست انگلیسی را بنویسید یا پیشنهاد را تأیید کنید.`,platform:'پلتفرم حساب شما کدام است؟',broker:'بروکر حساب را انتخاب کنید یا نام آن را بنویسید.',type:'نوع حساب را انتخاب کنید.',login:'شماره‌حساب / Login معاملاتی را بنویسید. صفرهای اول شماره حفظ می‌شوند.',server:'نام کامل سرور را عیناً از قسمت ورود متاتریدر کپی کنید؛ مانند WMMarkets-Demo. فقط Demo یا Real کافی نیست. سرور حدس زده نمی‌شود.',password:'فقط خود رمز Investor / Read-only را بفرستید. رمز Master یا رمز معامله‌گری نفرستید. حروف بزرگ و کوچک، فاصله‌های داخلی و علائم عیناً حفظ می‌شوند.',second:'فقط خود رمز Investor جایگزین را بفرستید؛ هر دو گزینه برای آزمون بعدی نگهداری می‌شوند.'}[s.phase]||'دوباره شروع کنید.';
  if(s.phase==='latin'&&latin(s.fields.latin||''))rows.push([button('تأیید املای لاتین','latin_ok')]);
  if(s.phase==='platform')rows.push([button('MT4','MT4'),button('MT5','MT5')]);
  if(s.phase==='broker')rows.push([button('بروکر معتمد','trusted')]);
  if(s.phase==='type')rows.push([button('Demo','Demo'),button('Real','Real')]);
 }
 rows.push([button('انصراف','cancel')]);return {text,reply_markup:{inline_keyboard:rows}};
}
