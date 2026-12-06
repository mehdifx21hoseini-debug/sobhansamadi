import {parseFlexibleStudentMessage} from './flexible.js';
const typedInvestor=/(?:invest(?:or|ot)\s+(?:password|pass)|read[ -]only\s+(?:password|pass)|رمز\s*(?:اینوستور|سرمایه[‌ ]گذار)|پسورد\s*اینوستور)\s*[:：=]/iu;
const credential=/(?:password|pass|پسورد|رمز|master)\s*[:：=]/iu;
const accountLabel=/(?:account\s*(?:number|no\.?)|log|شماره[‌ ]*حساب|اکانت)\s*[:：=]/iu;
const platform=/(?:\bmt\s*[45۴۵٤٥](?![\p{L}\p{N}])|meta\s*trader\s*[45۴۵٤٥]|متاتریدر\s*[45۴۵٤٥])/iu;
const tradingContext=/(?:wm\s*markets?|دبلیو\s*ام\s*مارکت|ویندزور|windsor|(?:broker(?: name)?|بروکر|server|سرور)\s*[:：=]|[\p{L}\p{N}]+[-_.](?:real|demo|live)[-_.]?\d*)/iu;
const accountLikeLine=/^\s*[✅✔☑️]*\s*[۰-۹٠-٩0-9][۰-۹٠-٩0-9.eE+\-]{2,}(?:\s+شماره\s*حساب(?:\s+(?:Real|Demo))?)?\s*$/imu;
/** Group consent permits structurally identified unlabelled Investor passwords.
 * Related but uncertain messages remain review rows; never guess account/login
 * ownership, retain raw text, or make unrelated group discussion an account.
 */
export function investorArchiveRows(text,messageId=1){
 if(typeof text!=='string'||text.length>12000)return [];
 const typed=typedInvestor.test(text),hasPlatform=platform.test(text),hasContext=tradingContext.test(text);
 const rows=parseFlexibleStudentMessage(text,messageId,{investorConfirmed:true});
 const related=typed || (credential.test(text)&&accountLabel.test(text))
  || (hasPlatform&&(hasContext||accountLabel.test(text))&&(accountLikeLine.test(text)||accountLabel.test(text)))
  || (rows.some(row=>row.login)&&hasPlatform&&(hasContext||credential.test(text)))
  || (hasContext&&accountLikeLine.test(text)&&rows.some(row=>row.login&&(row.originalName||row.latinName)))
  || (hasPlatform&&rows.some(row=>row.login&&(row.originalName||row.latinName)))
  || (credential.test(text)&&hasPlatform&&hasContext)
  || (credential.test(text)&&hasContext&&rows.some(row=>row.login));
 // Once a message is identified as account intake, keep ambiguous rows too.
 // parseFlexibleStudentMessage clears Master credentials and refuses uncertain
 // password slots; reviewRecords prevents every incomplete row from export.
 return related?rows:[];
}
