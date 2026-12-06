import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkbook, buildXlsx } from '../src/xlsx.js';
import { buildStudentWorkbook } from '../src/studentImport/workbook.js';
function unzip(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),files={};let p=0;
  while(view.getUint32(p,true)===0x04034b50) {
    assert.equal(view.getUint16(p+8,true),0);
    const size=view.getUint32(p+18,true), n=view.getUint16(p+26,true), e=view.getUint16(p+28,true);
    const name=new TextDecoder().decode(bytes.slice(p+30,p+30+n)); const start=p+30+n+e;
    files[name]=new TextDecoder().decode(bytes.slice(start,start+size));p=start+size;
  }
  return files;
}
const decode=s=>s.replace(/&#13;/g,'\r').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const rows=xml=>[...xml.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map(m=>[...m[1].matchAll(/<t xml:space="preserve">(.*?)<\/t>/gs)].map(c=>decode(c[1])));
const record=(i,extra={})=>({id:String(i),messageIndex:i,originalName:'Synthetic Student',latinName:'Synthetic Student',platform:'MT5',login:'0001234'+i,server:'Synthetic-Demo',investorPassword:'Synthetic<>&9!',issues:[],...extra});
test('three template sheets, exact headers, five ordered ready rows and one review',()=>{
 const input=[1,2,3,4,5].map(i=>record(i));input.push(record(1));input.push(record(6,{server:'Demo'}));
 const bytes=buildStudentWorkbook(input);assert.ok(bytes instanceof Uint8Array);const f=unzip(bytes);
 assert.deepEqual([...f['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map(m=>m[1]),['Students','Review','Guide']);
 const students=rows(f['xl/worksheets/sheet1.xml']);
 assert.deepEqual(students[0],['Name','Platform','Login','Server','Investor','Folder','Mode','Master']);assert.equal(students.length,6);
 assert.deepEqual(students.slice(1).map(r=>r[2]),input.slice(0,5).map(r=>r.login));
 for(const row of students.slice(1)) {assert.equal(row[4],'Synthetic<>&9!');assert.deepEqual(row.slice(5),['','investor','']);}
 const review=rows(f['xl/worksheets/sheet2.xml']);assert.equal(review.length,2);assert.equal(review[1][3],'');assert.match(review[1][8],/^Account 00012346 ·/);
 assert.match(f['xl/worksheets/sheet1.xml'],/xSplit="2" ySplit="1" topLeftCell="C2"/);assert.match(f['xl/worksheets/sheet1.xml'],/<autoFilter ref="A1:H6"/);
 assert.match(f['xl/worksheets/sheet3.xml'],/rightToLeft="1"/);
 assert.ok(!f['xl/worksheets/sheet3.xml'].includes('Synthetic Student'));
});
test('all cells are strings, formulas, scientific notation, whitespace and XML characters survive',()=>{
 const inputs=['00123','1.23E+20','=HYPERLINK("bad")','+1','-1','@SUM(A1)','  x\n y\r\n<>&  ','emoji 😀','a\u0000b'];
 const f=unzip(buildWorkbook([{name:'A"&B',headers:['text'],rows:inputs.map(v=>[v])}]));const xml=f['xl/worksheets/sheet1.xml'];
 assert.deepEqual(rows(xml).slice(1).flat(),inputs.map(v=>v.replace(/\u0000/g,'')));
 assert.ok(!/<f[ >]/.test(xml));assert.equal((xml.match(/t="inlineStr"/g)||[]).length,inputs.length+1);
 assert.match(f['xl/workbook.xml'],/name="A&quot;&amp;B"/);
});
test('review never echoes unknown issues, raw input, generic or master passwords',()=>{
 const secret='SyntheticMasterSecret';
 const f=unzip(buildStudentWorkbook([record(1,{masterPassword:secret,raw:secret,investorPassword:'',issues:[secret]}),record(2,{investorPassword:secret,issues:['پیام دارای رمز Master است؛ پیام را فقط با رمز Investor دوباره بفرستید.']})]));
 const all=Object.values(f).join('');assert.ok(!all.includes(secret));
 for(const row of rows(f['xl/worksheets/sheet2.xml']).slice(1)){assert.equal(row[4],'');assert.equal(row[7],'');}
});
test('invalid sheet names rejected; legacy single sheet supports RTL and wide columns',()=>{
 for(const name of ['','bad/name','a'.repeat(32),"'name",'bad\u0001']) assert.throws(()=>buildWorkbook([{name,headers:['x'],rows:[]}]));
 assert.throws(()=>buildWorkbook([{name:'Test',headers:['x'],rows:[]},{name:'test',headers:['x'],rows:[]}]));
 const f=unzip(buildXlsx({headers:Array.from({length:30},(_,i)=>'h'+i),rows:[['00123']]}));assert.match(f['xl/worksheets/sheet1.xml'],/r="AD1"/);assert.match(f['xl/worksheets/sheet1.xml'],/rightToLeft="1"/);
});
