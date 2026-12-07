import {parseStudentMessage} from './parser.js';
const NAME_ISSUE='نام کامل مشخص یا بدون ابهام نیست.';
const sameKey=r=>JSON.stringify([r.platform||'',r.login||'',r.server||'']);
const source=r=>r.origin?.id?'id:'+r.origin.id:r.origin?.name?'name:'+r.origin.name:'';
export function parseNameNote(text){
 if(typeof text!=='string'||text.length>220)return null;
 const explicit=/^(?:name|full name|نام(?: و نام خانوادگی| کامل)?)\s*[:：=]/iu.test(text.trim());
 let name=text.trim().replace(/^(?:name|full name|نام(?: و نام خانوادگی| کامل)?)\s*[:：=]\s*/iu,'').replace(/\s+هستم[.!،]?$/u,'').trim();
 if(/[\r\n\d۰-۹٠-٩@<>:&=]/u.test(name)||!/^[\p{L}\p{M}'’ .\-\u200c]+$/u.test(name)||name.split(/\s+/).length<2||name.split(/\s+/).length>6)return null;
 if(/سلام|ممنون|سپاس|جلسه|فردا|امروز|ارسال|اینوستور|رمز|سرور|خبر|برگزار|می‌شود|می شود|لطفا|لطفاً|thank|hello|password|server|broker|account|platform/iu.test(name))return null;
 const row=parseStudentMessage('Name: '+name)[0];if(row.issues.includes(NAME_ISSUE))return null;
 return {kind:'name',originalName:row.originalName,latinName:row.latinName,issues:[],nameExplicit:explicit};
}
export function nameTargets(note,accounts){
 const sameThread=accounts.filter(row=>String(row.threadId||'0')===String(note.threadId||'0')||(!row.threadId&&(note.replyToMessageId||note.replyLogins?.length)));
 const sameMentor=row=>String(row.mentor?.id||'')===String(note.mentor?.id||'');
 const safe=row=>sameMentor(row)&&(!source(note)||!source(row)||source(note)===source(row));
 let targets=[];
 if(note.replyToMessageId)targets=sameThread.filter(row=>String(row.sourceMessageId||String(row.id||'').split('.')[0])===String(note.replyToMessageId)&&sameMentor(row));
 if(!targets.length&&note.replyLogins?.length===1)targets=sameThread.filter(row=>row.login===note.replyLogins[0]&&sameMentor(row));
 if(!targets.length&&!note.replyToMessageId&&!note.replyLogins?.length){
  const n=Number(note.sourceMessageId||String(note.id||'').split('.')[0]);
  targets=sameThread.filter(row=>{const m=Number(row.sourceMessageId||String(row.id||'').split('.')[0]);return safe(row)&&row.login&&(!row.latinName||row.issues?.includes(NAME_ISSUE))&&n>m&&n-m<=5&&Number(note.receivedAt)>0&&Number(row.receivedAt)>0&&note.receivedAt>=row.receivedAt&&note.receivedAt-row.receivedAt<=300;});
 }
 const identities=new Set(targets.map(sameKey));return identities.size===1?targets:[];
}
export function resolveAccountNames(records){
 const accounts=records.filter(row=>row.kind!=='name').map(row=>({...row,issues:[...(row.issues||[])]})),notes=records.filter(row=>row.kind==='name'),assignments=new Map(),unlinked=[];
 for(const note of notes){const targets=nameTargets(note,accounts);if(!targets.length){unlinked.push(note);continue;}for(const target of targets){const list=assignments.get(target.id)||[];list.push(note);assignments.set(target.id,list);}}
 for(const row of accounts){const notes=assignments.get(row.id)||[];if(!notes.length)continue;const unique=new Set(notes.map(note=>note.latinName));
  if(unique.size!==1||(row.latinName&&!row.issues.includes(NAME_ISSUE)&&row.latinName!==notes[0].latinName)){unlinked.push(...notes);continue;}
  row.originalName=notes[0].originalName;row.latinName=notes[0].latinName;row.issues=row.issues.filter(issue=>issue!==NAME_ISSUE);
 }
 return {accounts,unlinked:[...new Map(unlinked.map(note=>[note.id,note])).values()]};
}
