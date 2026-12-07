import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArchiveView, errorPages, buildArchiveWorkbook } from '../src/studentImport/archiveView.js';

const record = (id, extra = {}) => ({ id, originalName: 'Synthetic Student', latinName: 'Synthetic Student',
  login: '00123456', platform: 'MT5', server: 'Synthetic-Demo', investorPassword: 'Synthetic<>&9!', issues: [],
  mentor: { id: 12345, name: 'Synthetic Mentor', username: 'mentor_test' }, ...extra });
const page = (rows, related = []) => ({ rows, related, nextCursor: 'next', totalRows: 88, totalMessages: 77 });
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = {};
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    assert.equal(view.getUint16(p + 8, true), 0);
    const size = view.getUint32(p + 18, true), n = view.getUint16(p + 26, true), e = view.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.slice(p + 30, p + 30 + n)), start = p + 30 + n + e;
    files[name] = new TextDecoder().decode(bytes.slice(start, start + size)); p = start + size;
  }
  return files;
}
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const xmlRows = xml => [...xml.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map(m => [...m[1].matchAll(/<t xml:space="preserve">(.*?)<\/t>/gs)].map(c => decode(c[1])));

test('global duplicate belongs only to numerically earliest message/row, independent of page order', () => {
  const old = record('9.2'), newer = record('10.1'), sameMessage = record('9.10');
  const view = buildArchiveView(page([newer, sameMessage], [old, newer]));
  assert.deepEqual(view.rows.map(r => r.id), ['9.10', '10.1']);
  assert.equal(view.ready.length, 0); assert.equal(view.errors.length, 0);
  assert.deepEqual(buildArchiveView(page([old], [newer, sameMessage])).ready.map(r => r.id), ['9.2']);
  assert.equal(view.nextCursor, 'next'); assert.equal(view.totalRows, 88); assert.equal(view.totalMessages, 77);
});
test('global server and password conflicts mark current page only; source is immutable', () => {
  for (const changed of [{ server: 'Synthetic-Real' }, { investorPassword: 'OtherSynthetic9!' }]) {
    const current = record('20.0', changed), previous = record('2.0');
    const input = page([current], [previous]); const before = structuredClone(input);
    const view = buildArchiveView(input);
    assert.equal(view.ready.length, 0); assert.equal(view.errors.length, 1);
    assert.deepEqual(Object.keys(view.errors[0]).sort(), ['login', 'mentor', 'name']);
    assert.deepEqual(input, before); assert.equal(view.rows.length, 1);
    assert.ok(!JSON.stringify(view.errors).includes('Synthetic-Demo'));
    assert.ok(!JSON.stringify(view.errors).includes('OtherSynthetic9!'));
  }
});
test('safe report uses verified mentor, never the forwarded student origin or raw credentials', () => {
  const view = buildArchiveView(page([record('1.0', { server: 'Demo',
    forward_origin: { sender_user: { id: 99999, first_name: 'Hidden Student' } },
    raw: 'NeverRevealSecret', issues: ['NeverRevealSecret'] })]));
  assert.deepEqual(view.errors, [{ name: 'Synthetic Student', login: '00123456',
    mentor: { id: '12345', name: 'Synthetic Mentor', username: 'mentor_test' } }]);
  assert.equal(errorPages(view)[0], '<pre>Account 00123456 · Synthetic Student · منتور: Synthetic Mentor (@mentor_test / ID 12345)</pre>');
  const text = errorPages(view).join('');
  for (const secret of ['99999', 'Hidden Student', 'NeverRevealSecret', 'Demo', 'MT5', 'Synthetic&lt;']) assert.ok(!text.includes(secret));
});
test('missing or unsafe names, identifiers and multiline injection are sanitized', () => {
  const view = buildArchiveView(page([record('1.0', { login: 'Password: SECRET', originalName: '<secret>\nPassword: SECRET',
    mentor: { id: '999\nSECRET', name: 'Secret: credentials', username: 'bad\nSECRET' } })]));
  assert.equal(errorPages(view)[0], '<pre>Account نامشخص · نام نامشخص · منتور: منتور نامشخص</pre>');
  const noMentor = buildArchiveView(page([record('1.0', { mentor: undefined, server: 'Demo', forward_origin: { id: 88888 } })]));
  assert.equal(noMentor.errors[0].mentor.id, '');
});
test('HTML escaping and pagination stay within 3500 chars and preserve every error line', () => {
  const errors = Array.from({ length: 150 }, (_, i) => ({ name: "O'Neil Student", login: String(i),
    mentor: { id: '12345', name: "O'Neil Mentor", username: 'mentor_test' } }));
  const pages = errorPages({ errors });
  assert.ok(pages.length > 1);
  assert.ok(pages.every(p => p.length <= 3500 && p.startsWith('<pre>') && p.endsWith('</pre>')));
  assert.equal(pages.join('').match(/Account /g).length, 150);
  assert.match(pages[0], /O&#39;Neil/); assert.deepEqual(errorPages({ errors: [] }), []);
});
test('XLSX exact Students contract, Review only three fields, no review credential disclosure', () => {
  const view = buildArchiveView(page([record('1.0'), record('2.0', { login: '00222222', server: 'Demo',
    investorPassword: 'ReviewSecretOnly9!', issues: ['RawReasonSecret'] })]));
  const bytes = buildArchiveWorkbook(view); assert.ok(bytes instanceof Uint8Array);
  const f = unzip(bytes), students = xmlRows(f['xl/worksheets/sheet1.xml']), review = xmlRows(f['xl/worksheets/sheet2.xml']);
  assert.deepEqual(students[0], ['Name','Platform','Login','Server','Investor','Folder','Mode','Master']);
  assert.deepEqual(students[1], ['Synthetic Student','MT5','00123456','Synthetic-Demo','Synthetic<>&9!','','investor','']);
  assert.deepEqual(review, [['Name','Login','Mentor'], ['Synthetic Student','00222222','Synthetic Mentor (@mentor_test / ID 12345)']]);
  const all = Object.values(f).join('');
  for (const secret of ['ReviewSecretOnly9!', 'RawReasonSecret']) assert.ok(!all.includes(secret));
  assert.ok(!f['xl/worksheets/sheet2.xml'].includes('Platform'));
  assert.ok(!f['xl/worksheets/sheet2.xml'].includes('Investor'));
  assert.ok(!f['xl/worksheets/sheet2.xml'].includes('Reason'));
  assert.equal(students.length, 2);
  assert.deepEqual([...f['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]), ['Students','Review','Sources','Accounts','MetaFactory','Guide']);
  const sources = xmlRows(f['xl/worksheets/sheet3.xml']);
  assert.deepEqual(sources, [['Name','Login','Mentor'],
    ['Synthetic Student','00123456','Synthetic Mentor (@mentor_test / ID 12345)'],
    ['Synthetic Student','00222222','Synthetic Mentor (@mentor_test / ID 12345)']]);
  assert.ok(!f['xl/worksheets/sheet3.xml'].includes('Synthetic&lt;'));
  assert.ok(!f['xl/worksheets/sheet3.xml'].includes('ReviewSecretOnly9!'));
  assert.match(f['xl/worksheets/sheet6.xml'], /InvestorAlternatives/);
});
test('sourceMessageId and rowNo override textual IDs for ordering and empty archive builds', () => {
  const later = record('a', { sourceMessageId: 30, rowNo: 0 }), earlier = record('b', { sourceMessageId: 2, rowNo: 1 });
  assert.equal(buildArchiveView(page([later], [earlier])).ready.length, 0);
  const empty = buildArchiveView(page([])); assert.deepEqual(empty.errors, []);
  assert.equal(xmlRows(unzip(buildArchiveWorkbook(empty))['xl/worksheets/sheet1.xml']).length, 1);
});

test('Sources traces every row including duplicates and never uses forward origin as mentor', () => {
  const v = buildArchiveView(page([record('1.0'), record('2.0', {mentor: undefined, forward_origin: {id: 77777, name:'Hidden Student'}})]));
  const f = unzip(buildArchiveWorkbook(v));
  const sources = xmlRows(f['xl/worksheets/sheet3.xml']);
  assert.equal(sources.length, 2);
  assert.match(sources[1][2], /Synthetic Mentor/);
  assert.equal(xmlRows(f['xl/worksheets/sheet1.xml']).length, 2);
  assert.ok(!f['xl/worksheets/sheet3.xml'].includes('77777'));
});
