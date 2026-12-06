import {parseFlexibleStudentMessage} from './flexible.js';
// A numeric login and an explicitly typed Investor credential are mandatory.
// Generic/unlabelled passwords are never treated as Investor in a mixed group.
export function investorArchiveRows(text,messageId=1){
 if(typeof text!=='string'||text.length>12000)return [];
 const investor=/(?:invest(?:or|ot)\s+password|read[ -]only\s+password|رمز\s*(?:اینوستور|سرمایه[‌ ]گذار)|پسورد\s*اینوستور)\s*[:：=]/iu.test(text);
 if(!investor)return [];
 return parseFlexibleStudentMessage(text,messageId,{investorConfirmed:false}).filter(row=>
  !!row.login&&((row.passwordSource==='explicit'&&!!row.investorPassword)||row.issues?.some(issue=>/master|مستر|رمز اصلی/iu.test(issue))));
}
