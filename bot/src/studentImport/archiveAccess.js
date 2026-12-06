import {OWNER_IDS} from '../owner.js';
// This permission grants Investor archive controls only. Never add these IDs
// to OWNER_IDS, certificate access, broadcast or other administrative roles.
export const INVESTOR_ONLY_IDS=['6741468260'];
export function isInvestorAdminId(value){
 const id=String(value??'');
 return /^[1-9][0-9]*$/.test(id)&&(OWNER_IDS.includes(id)||INVESTOR_ONLY_IDS.includes(id));
}
export function isInvestorAdmin(ctx){return !!ctx?.from&&!ctx.from.is_bot&&isInvestorAdminId(ctx.from.id);}
export function archivePrivateAdmin(ctx){return isInvestorAdmin(ctx)&&ctx.chat?.type==='private'&&String(ctx.chat.id)===String(ctx.from.id);}
