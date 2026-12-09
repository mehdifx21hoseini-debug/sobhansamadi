import {resolveAccountNames} from './archiveNames.js';
import {archivePortfolio} from './archivePortfolio.js';
import { reviewRecords, escapeHTML } from './parser.js';
import { buildWorkbook } from '../xlsx.js';

// The controller supplies only verified sender metadata. Never inspect forward_origin.
function displayName(value, fallback = 'نام نامشخص') {
  if (typeof value !== 'string') return fallback;
  const name = value.trim().replace(/ +/g, ' ');
  return name.length > 0 && name.length <= 160 && /\p{L}/u.test(name)
    && /^[\p{L}\p{M} .(),'’\-\u200c]+$/u.test(name) ? name : fallback;
}
function mentorOf(row) {
  const m = row.mentor || {};
  const id = /^(?:[1-9]\d{0,19})$/.test(String(m.id ?? '')) ? String(m.id) : '';
  const username = typeof m.username === 'string' ? m.username.replace(/^@/, '') : '';
  const name = typeof m.name==='string' ? m.name.replace(/[\r\n\u0000-\u001f]/g,' ').trim().slice(0,160) : '';
  return { id, name: id?(name||'منتور نامشخص'):'منتور نامشخص', username: id&&/^[A-Za-z0-9_]{1,32}$/.test(username) ? username : '' };
}
function mentorLabel(mentor) {
  const m = mentorOf({ mentor });
  const identity = [m.username ? '@' + m.username : '', m.id ? 'ID ' + m.id : ''].filter(Boolean).join(' / ');
  return m.name + (identity ? ' (' + identity + ')' : '');
}
function position(row) {
  const parts = String(row.id ?? '').split('.');
  const message = String(row.sourceMessageId ?? parts[0] ?? '');
  const number = String(row.rowNo ?? parts[1] ?? '0');
  return [/^\d+$/.test(message) ? BigInt(message) : 0n, /^\d+$/.test(number) ? BigInt(number) : 0n];
}
function compare(a, b) {
  const x = position(a), y = position(b);
  return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0;
}

/** Review the entire supplied relationship set, then restrict results to this page.
 * related must include all records sharing account identities, including earlier pages.
 * No source record is mutated and no Telegram lookup or persistence occurs here.
 */
export function buildArchiveView(page) {
  const pageRows = page.rows || [];
  const pageIds = new Set(pageRows.map(row => row.id));
  const combined = new Map((page.related || []).map(row => [row.id, row]));
  for (const row of pageRows) combined.set(row.id, row);
  const resolved=resolveAccountNames([...combined.values()].sort(compare));
  const reviewed = reviewRecords(resolved.accounts);
  const portfolio=archivePortfolio(resolved.accounts,reviewed.ready);
  const rows = reviewed.rows.filter(row => pageIds.has(row.id));
  const waiting=new Set(portfolio.accounts.filter(row=>row.status!=='ready').map(row=>JSON.stringify([row.platform,row.login,row.server])));
  const ready = reviewed.ready.filter(row => pageIds.has(row.id)&&!waiting.has(JSON.stringify([row.platform,row.login,row.server])));
  const visibleKeys=new Set(pageRows.filter(r=>r.kind!=='name').map(r=>r.login?JSON.stringify([r.platform,r.login,r.server]):'unknown:'+r.id));
  const errorRows=portfolio.accounts.filter(row=>row.status!=='ready'&&visibleKeys.has(row.identity));
  const errors = [...errorRows,...resolved.unlinked.filter(row=>pageIds.has(row.id))].map(row => ({
    name: displayName(row.originalName || row.latinName),
    login: typeof row.login === 'string' && /^\d{1,32}$/.test(row.login) ? row.login : '',
    mentor: mentorOf(row),
  }));
  return { rows, ready, errors, accounts:portfolio.accounts,imports:portfolio.imports,candidateAccounts:portfolio.candidateAccounts,summary:{accounts:portfolio.accounts.length,ready:portfolio.accounts.filter(r=>r.status==='ready').length,passwordTests:portfolio.candidateAccounts.length,review:portfolio.accounts.filter(r=>r.status==='review').length,unlinkedNames:resolved.unlinked.length}, nextCursor: page.nextCursor, totalRows: page.totalRows, totalMessages: page.totalMessages };
}

export function errorPages(view) {
  const pages = [];
  let lines = [], length = 11; // <pre></pre>
  for (const error of view.errors) {
    const login = typeof error.login === 'string' && /^\d{1,32}$/.test(error.login) ? error.login : 'نامشخص';
    const line = escapeHTML(`Account ${login} · ${displayName(error.name)} · منتور: ${mentorLabel(error.mentor)}`);
    if (length + line.length + (lines.length ? 1 : 0) > 3500 && lines.length) {
      pages.push('<pre>' + lines.join('\n') + '</pre>');
      lines = []; length = 11;
    }
    lines.push(line); length += line.length + (lines.length > 1 ? 1 : 0);
  }
  if (lines.length) pages.push('<pre>' + lines.join('\n') + '</pre>');
  return pages;
}

export function buildArchiveWorkbook(view) {
  return buildWorkbook([
    { name: 'Students', headers: ['Name','Platform','Login','Server','Investor','Folder','Mode','Master'],
      rows: view.ready.map(r => [r.latinName,r.platform,r.login,r.server,r.investorPassword,'','investor','']),
      freezeRows: 1, freezeColumns: 2, autoFilter: true },
    { name: 'Review', headers: ['Name','Login','Mentor'],
      rows: view.errors.map(r => [displayName(r.name), /^\d{1,32}$/.test(r.login) ? r.login : '', mentorLabel(r.mentor)]),
      freezeRows: 1, autoFilter: true },
    { name: 'Sources', headers: ['Name','Login','Mentor'],
      rows: (view.accounts||view.rows).map(r => [displayName(r.originalName || r.latinName), typeof r.login === 'string' && /^\d{1,32}$/.test(r.login) ? r.login : '', mentorLabel(r.mentor)]),
      freezeRows: 1, autoFilter: true },
    {name:'Accounts',headers:['Name','Platform','Login','Server','Status','Mentor','PasswordCandidates'],rows:(view.accounts||[]).map(r=>[displayName(r.originalName||r.latinName),r.platform,r.login,r.server,r.status,mentorLabel(r.mentor),String(r.candidateCount||0)]),freezeRows:1,autoFilter:true},
    {name:'MetaFactory',headers:['Name','Platform','Login','Server','Investor','Folder','Mode','Master','InvestorAlternatives','OriginalName','Broker','AccountType','StudentTelegramId'],rows:(view.imports||[]).map(r=>[r.latinName,r.platform,r.login,r.server,r.investorPassword,'','investor','',JSON.stringify(r.investorCandidates||[r.investorPassword]),r.originalName||'',r.broker||'',r.accountType||'',r.studentTelegramId||'']),freezeRows:1,autoFilter:true},
    { name: 'Guide', headers: ['راهنما'], rightToLeft: true, widths: [100], rows: [
      ['Students: حساب‌های تک‌رمزی آمادهٔ قالب. MetaFactory: همه موارد قابل آزمون، یک ردیف برای هر حساب و گزینه‌های رمز در InvestorAlternatives؛ فقط با نسخهٔ سازگار برنامه وارد شود.'],
      ['Accounts: همه حساب‌های یکتا؛ password-test یعنی رمزها هنوز با ورود واقعی آزموده نشده‌اند. review یعنی اطلاعات ناقص یا متناقض است.'],
      ['Sources: مشخصات منتور ارسال‌کننده برای همه حساب‌های این آرشیو؛ فقط برای پیگیری و نه ورود به MetaFactory.'],
      ['Review: فقط نام دانشجو، شماره‌حساب و مشخصات منتور ارسال‌کننده.'],
      ['Folder و Master خالی؛ Mode برابر investor. فایل حاوی اطلاعات محرمانه است.'],
    ] },
  ]);
}
