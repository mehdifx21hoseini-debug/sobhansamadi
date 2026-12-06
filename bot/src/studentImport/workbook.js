import { buildWorkbook } from '../xlsx.js';
import { reviewRecords } from './parser.js';

const HEADERS = ['Name','Platform','Login','Server','Investor','Folder','Mode','Master'];
const BASE = { originalName:'Synthetic Student', latinName:'Synthetic Student', platform:'MT5', login:'00123456', server:'Synthetic-Demo', investorPassword:'SyntheticOnly9!', issues:[] };
const validField = (key, value) => reviewRecords([{...BASE,[key]:value}]).ready.length === 1;
const REASONS = new Set([
  ...reviewRecords([{}]).rows[0].issues,
  'پیام دارای رمز Master است؛ پیام را فقط با رمز Investor دوباره بفرستید.',
  'تعلق فیلدها به حساب‌ها مشخص نیست؛ هر حساب را در یک پیام کامل دوباره بفرستید.',
  'دو سرور متفاوت ثبت شده‌اند.', 'نوع حساب با سرور تناقض دارد.',
  'مشخصات متناقض برای این حساب ثبت شده‌اند؛ اطلاعات صحیح را دوباره بفرستید.',
  'طول اطلاعات حساب بیشتر از ظرفیت یک پیام است؛ اطلاعات را اصلاح کنید.',
]);
function values(row) {
  const safe = key => typeof row[key] === 'string' && validField(key,row[key]) ? row[key] : '';
  const unsafePassword = row.issues.some(issue => /Master|تعلق|متناقض|نوع رمز/.test(issue));
  return [safe('latinName'),safe('platform'),safe('login'),safe('server'),unsafePassword?'':safe('investorPassword'),'','investor',''];
}

/** Records must come from the strict parser or explicitly confirmed correction flow. */
export function buildStudentWorkbook(records) {
  const reviewed = reviewRecords(records);
  const review = reviewed.rows.filter(row=>!row.ready).map(row=> {
    const fields = values(row);
    const prefix = fields[2] ? `Account ${fields[2]}` : `شماره‌حساب نامشخص · ${fields[0]||'نام نامشخص'} · پیام ${Number.isSafeInteger(row.messageIndex)?row.messageIndex:'؟'}`;
    const reasons = row.issues.map(issue=>REASONS.has(issue)?issue:'اطلاعات نیاز به بررسی و اصلاح دارد.');
    return [...fields,`${prefix} · ${[...new Set(reasons)].join(' ')}`];
  });
  return buildWorkbook([
    {name:'Students',headers:HEADERS,rows:reviewed.ready.map(values),widths:[27,14,24,32,28,23,16,28],freezeColumns:2,freezeRows:1,autoFilter:true},
    {name:'Review',headers:[...HEADERS,'Reason'],rows:review,widths:[...HEADERS.map(()=>25),70],freezeRows:1,autoFilter:true},
    {name:'Guide',headers:['راهنمای قالب'],rightToLeft:true,widths:[110],rows:[
      ['Students: فقط حساب‌های آماده، بدون تکرار و به ترتیب دریافت.'],
      ['Name نام لاتین؛ Platform برابر MT4 یا MT5؛ Login شماره‌حساب متنی با حفظ صفر ابتدایی؛ Server نام کامل سرور.'],
      ['Investor فقط رمز اینوستور مشخص یا تأییدشده؛ Folder خالی؛ Mode برابر investor؛ Master همیشه خالی.'],
      ['Review: فیلدهای معتبر موارد نیازمند اصلاح؛ Reason توضیح خطا با شماره‌حساب در ابتدا.'],
      ['همه سلول‌ها متن هستند؛ آماده بودن به معنی تأیید اتصال حساب یا رمز در MetaFactory نیست.'],
      ['فایل شامل اطلاعات محرمانه است. پیام‌های ورودی در تاریخچه تلگرام باقی می‌مانند.'],
    ]},
  ]);
}
