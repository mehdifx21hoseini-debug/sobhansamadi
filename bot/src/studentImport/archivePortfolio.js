import {reviewRecords} from './parser.js';
const key=r=>r.login?JSON.stringify([r.platform,r.login,r.server]):'unknown:'+r.id;
const passwordIssue='نوع رمز مشخص نیست؛ Investor Password را مشخص کنید.';
export function archivePortfolio(rows,ready){
 const groups=new Map();for(const row of rows){const k=key(row);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);}
 const readyKeys=new Set(ready.map(key)),readyByKey=new Map(ready.map(row=>[key(row),row])),readyIds=new Set(ready.map(row=>row.id)),byLogin=new Map();for(const row of rows){const k=JSON.stringify([row.platform,row.login]);if(!byLogin.has(k))byLogin.set(k,[]);byLogin.get(k).push(row);}
 const accounts=[],imports=[],candidateAccounts=[];
 for(const [identity,group]of groups){
  const best=group.find(row=>readyIds.has(row.id))||group.find(row=>row.latinName&&row.login)||group[0];
  const secrets=[...new Set(group.flatMap(row=>[row.investorPassword,...(row.investorCandidates||[])]).filter(Boolean))];
  const sameLogin=byLogin.get(JSON.stringify([best.platform,best.login]))||[];
  const serverConflict=sameLogin.some(row=>row.server&&best.server&&row.server!==best.server);
  const names=[...new Set(group.map(row=>row.latinName).filter(name=>name&&name.trim().split(/\s+/).length>=2))];
  const forbidden=group.some(row=>(row.issues||[]).some(issue=>/master|مستر|تعلق|دو سرور|تناقض/iu.test(issue)));
  let variants=[];
  if(!serverConflict&&!forbidden&&names.length<=1)for(const password of secrets){
   const source=group.find(row=>row.investorPassword===password||row.investorCandidates?.includes(password));
   const candidate={...best,investorPassword:password,issues:(source?.issues||best.issues||[]).filter(issue=>issue!==passwordIssue&&!/مشخصات متناقض/iu.test(issue))};
   // Only the credential ambiguity may be removed; other unresolved fields block import.
   if(reviewRecords([candidate]).ready.length)variants.push(password);
  }
  const status=variants.length>16?'review':variants.length>1?'password-test':readyKeys.has(identity)?'ready':'review';
  const account={...best,status,candidateCount:variants.length,identity};accounts.push(account);
  if(status==='ready'){const source=readyByKey.get(identity);imports.push({...source,investorCandidates:[source.investorPassword]});}
  else if(status==='password-test'){const row={...best,investorPassword:variants[0],investorCandidates:variants};imports.push(row);candidateAccounts.push(row);}
 }
 return {accounts,imports,candidateAccounts};
}
