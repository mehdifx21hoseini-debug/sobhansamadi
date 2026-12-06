import {OWNER_IDS} from '../owner.js';

export const IMPORT_LABEL='آماده‌سازی اطلاعات دانشجو';
export const IMPORT_FLOW='student_import';
export function importAdmin(ctx) {
  const id=String(ctx?.from?.id||'');
  return /^[1-9][0-9]*$/.test(id)&&OWNER_IDS.includes(id)&&ctx?.chat?.type==='private'&&String(ctx.chat.id)===id;
}
export function importIdentity(body) {
  if(!/^[1-9][0-9]*$/.test(String(body?.owner||''))||!OWNER_IDS.includes(String(body.owner)))return false;
  if(body.scope==='group')return /^-[1-9][0-9]*$/.test(String(body.chat))&&body.groupAuthorized===true&&OWNER_IDS.includes(String(body.caller));
  return String(body.chat)===String(body.owner);
}
