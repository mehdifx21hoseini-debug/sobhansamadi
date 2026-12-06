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
  const reviewed = reviewRecords([...combined.values()].sort(compare));
  const rows = reviewed.rows.filter(row => pageIds.has(row.id));
  const ready = reviewed.ready.filter(row => pageIds.has(row.id));
  const errors = rows.filter(row => !row.ready).map(row => ({
    name: displayName(row.originalName || row.latinName),
    login: typeof row.login === 'string' && /^\d{1,32}$/.test(row.login) ? row.login : '',
    mentor: mentorOf(row),
  }));
  return { rows, ready, errors, nextCursor: page.nextCursor, totalRows: page.totalRows, totalMessages: page.totalMessages };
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
      rows: view.rows.map(r => [displayName(r.originalName || r.latinName), typeof r.login === 'string' && /^\d{1,32}$/.test(r.login) ? r.login : '', mentorLabel(r.mentor)]),
      freezeRows: 1, autoFilter: true },
    { name: 'Guide', headers: ['راهنما'], rightToLeft: true, widths: [100], rows: [
      ['فقط Students برای ورود به MetaFactory است؛ حساب‌های آماده و بدون تکرار همین صفحه. تأیید اتصال در MetaFactory انجام می‌شود.'],
      ['Sources: مشخصات منتور ارسال‌کننده برای همه حساب‌های همین صفحه؛ فقط برای پیگیری و نه ورود به MetaFactory.'],
      ['Review: فقط نام دانشجو، شماره‌حساب و مشخصات منتور ارسال‌کننده.'],
      ['Folder و Master خالی؛ Mode برابر investor. فایل حاوی اطلاعات محرمانه است.'],
    ] },
  ]);
}
