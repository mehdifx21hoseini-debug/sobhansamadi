// ساختنِ یک فایل اکسل (xlsx) بدون هیچ کتابخانه‌ای.
//
// چرا دست‌ساز: کتابخانه‌های xlsx چند صد کیلوبایت‌اند و پلنِ رایگانِ ورکر ۳
// مگابایت حجمِ کد دارد. فایل xlsx یک zip از چند XMLِ کوچک است؛ zipِ بدون
// فشرده‌سازی (STORE) و CRC32 همین‌قدر کد می‌خواهد و CPUِ فشرده‌سازی را هم
// نمی‌سوزاند.
//
// سلول‌ها همه متن‌اند (inlineStr): شماره‌ی موبایل با صفر شروع می‌شود و
// اکسل صفرِ اول را از «عدد» می‌خورد؛ آیدی‌های ۱۰ رقمیِ تلگرام هم نباید
// به نمادِ علمی تبدیل شوند. برگه راست‌به‌چپ است.

const enc = new TextEncoder();

let CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// zip بدون فشرده‌سازی. تاریخِ ثابت (۱۹۸۰) تا خروجی برای ورودیِ یکسان یکسان باشد.
function zipStore(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new Uint8Array([
      ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0),
    ]);
    chunks.push(local, name, data);
    central.push({ name, crc, size: data.length, offset });
    offset += local.length + name.length + data.length;
  }
  const centralStart = offset;
  for (const c of central) {
    const hdr = new Uint8Array([
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(c.crc), ...u32(c.size), ...u32(c.size), ...u16(c.name.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(c.offset),
    ]);
    chunks.push(hdr, c.name);
    offset += hdr.length + c.name.length;
  }
  const end = new Uint8Array([
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length),
    ...u32(offset - centralStart), ...u32(centralStart), ...u16(0),
  ]);
  chunks.push(end);
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[\uD800-\uDFFF]/gu, "\uFFFD")
    .replace(/[\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/\r/g, "&#13;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// A, B, ... Z, AA ...
function col(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * @param {{sheetName?: string, headers: string[], rows: Array<Array<string|number|null>>, widths?: number[]}} o
 * @returns {Uint8Array}
 */
export function buildXlsx({ sheetName = "Sheet1", headers, rows, widths }) {
  return buildWorkbook([{ name: sheetName, headers, rows, widths, rightToLeft: true, freezeRows: 1 }]);
}

/** Build an in-memory, text-only XLSX. No formulas or external relationships. */
export function buildWorkbook(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new Error("Workbook needs sheets");
  const names = new Set();
  for (const sheet of sheets) {
    const name = sheet.name ?? sheet.sheetName;
    if (typeof name !== 'string' || !name.trim() || name.length > 31 || /[\\/?:*\[\]\u0000-\u001f]/.test(name) || /^'|'$/.test(name) || names.has(name.toLowerCase())) throw new Error("Invalid or duplicate sheet name");
    names.add(name.toLowerCase());
    if (!Array.isArray(sheet.headers) || !sheet.headers.length || !Array.isArray(sheet.rows)) throw new Error("Invalid sheet data");
  }
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const attr = value => esc(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const sheetXml = sheet => {
    const { headers, rows } = sheet;
    const x = sheet.freezeColumns ?? 0, y = sheet.freezeRows ?? 0;
    if (![x,y].every(n => Number.isInteger(n) && n >= 0 && n < 16384)) throw new Error("Invalid freeze settings");
    const pane = x || y ? '<pane' + (x ? ' xSplit="'+x+'"' : '') + (y ? ' ySplit="'+y+'"' : '') + ' topLeftCell="'+col(x)+(y+1)+'" activePane="'+(x && y ? 'bottomRight' : x ? 'topRight' : 'bottomLeft')+'" state="frozen"/>' : '';
    const widths = sheet.widths || headers.map(() => 18);
    if (!widths.every(w => Number.isFinite(w) && w > 0 && w <= 255)) throw new Error("Invalid column width");
    const cell = (r,c,v,style) => '<c r="'+col(c)+r+'" t="inlineStr"'+(style?' s="1"':'')+'><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
    const data = [headers, ...rows].map((row,i) => '<row r="'+(i+1)+'">'+row.map((v,c)=>cell(i+1,c,v,i===0)).join('')+'</row>').join('');
    return declaration+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView rightToLeft="'+(sheet.rightToLeft?1:0)+'" workbookViewId="0">'+pane+'</sheetView></sheetViews><cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+data+'</sheetData>'+(sheet.autoFilter?'<autoFilter ref="A1:'+col(headers.length-1)+(rows.length+1)+'"/>':'')+'</worksheet>';
  };
  const styles =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  const relNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return zipStore([
    { name: '[Content_Types].xml', data: declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>' },
    { name: '_rels/.rels', data: declaration+'<Relationships xmlns="'+relNs+'"><Relationship Id="rId1" Type="'+office+'officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: declaration+'<workbook xmlns="'+ns+'" xmlns:r="'+office.slice(0,-1)+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+attr(s.name??s.sheetName)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: declaration+'<Relationships xmlns="'+relNs+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+office+'worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+office+'styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: styles },
    ...sheets.map((sheet,i)=>({name:'xl/worksheets/sheet'+(i+1)+'.xml',data:sheetXml(sheet)})),
  ]);
}
