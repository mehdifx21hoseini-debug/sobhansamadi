/** Pure parser: never returns source text, generic passwords, or master passwords. */
const digits = s => String(s).replace(/[۰-۹٠-٩]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.includes(c) ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(c) : '٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const clean = s => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
const norm = s => clean(s).toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c_-]+/g,' ');
const labels = {
  name: ['نام و نام خانوادگی','نام خانوادگی و نام','full name','نام کامل','name','نام'],
  latin: ['نام انگلیسی','نام لاتین','english name','latin name'],
  platform: ['پلتفرم','platform','نسخه متاتریدر','متاتریدر','metatrader'],
  login: ['شماره حساب','شماره‌حساب','account number','account no.','account no','account','login','لاگین'],
  server: ['نام سرور','server name','server','سرور'],
  investor: ['investor password','read-only password','read only password','رمز سرمایه‌گذار','رمز سرمایه گذار','رمز اینوستور','پسورد اینوستور'],
  master: ['master','رمز Master','master password','رمز مستر','رمز اصلی','پسورد مستر','trading password','رمز معامله گر','رمز معامله‌گر'],
  generic: ['password','پسورد','رمز'],
  type: ['account type','نوع حساب'],
};
const escapeRE = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/[ \u200c]+/g,'[ \\t\\u200c]+').replace(/[یي]/g,'[یي]').replace(/[کك]/g,'[کك]');
const entries = Object.entries(labels).flatMap(([kind,names]) => names.map(label => ({kind,label}))).sort((a,b)=>b.label.length-a.label.length);
const labelAlternation=entries.map(e=>escapeRE(e.label)).join('|');
const noColonAlternation=entries.filter(e=>norm(e.label)!=='master').map(e=>escapeRE(e.label)).join('|');
const labelRE = new RegExp('(^|[\\s|؛;،,\\p{Extended_Pictographic}\\uFE0F])('+labelAlternation+')[ \\t]*[:：=]|^[ \\t]*(?:[\\p{Extended_Pictographic}\\uFE0F]\\s*)?('+noColonAlternation+')[ \\t]+', 'gimu');
const labelKind = label => entries.find(e=>norm(e.label)===norm(label))?.kind;
const I = {
  name:'نام کامل مشخص یا بدون ابهام نیست.', platform:'نسخه پلتفرم مشخص نیست؛ MT4 یا MT5 را مشخص کنید.',
  login:'شماره‌حساب صریح، کامل و قابل خواندن نیست.', server:'نام کامل سرور مشخص نیست.',
  password:'نوع رمز مشخص نیست؛ Investor Password را مشخص کنید.',
  master:'پیام دارای رمز Master است؛ پیام را فقط با رمز Investor دوباره بفرستید.',
  association:'تعلق فیلدها به حساب‌ها مشخص نیست؛ هر حساب را در یک پیام کامل دوباره بفرستید.',
  servers:'دو سرور متفاوت ثبت شده‌اند.', type:'نوع حساب با سرور تناقض دارد.',
  conflict:'مشخصات متناقض برای این حساب ثبت شده‌اند؛ اطلاعات صحیح را دوباره بفرستید.',
};
function tokens(text) {
  const barePlatformRE=/^[ \t]*(MT\s*[45]|Meta\s*Trader\s*[45]|متاتریدر\s*[۴۵٤٥45])[ \t]*$/iu;
  const candidates = [...text.matchAll(labelRE)].filter(m=> {
    const kind=labelKind(m[2]||m[3]);
    if(m[3] && kind==='platform' && barePlatformRE.test(text.slice(m.index).split(/\r?\n/)[0])) return false;
    if(kind==='login') {
      const lineStart=text.lastIndexOf('\n',m.index-1)+1;
      const prefix=norm(text.slice(lineStart,m.index));
      // Account/Login inside a metadata label is not a trading account label.
      if(/(?:^|\s)(?:telegram|ticket|phone|mobile|telephone|تلگرام|تیکت|تلفن|موبایل)(?:\s+(?:id|number|no\.?))?[\s:_-]*$/iu.test(prefix)) return false;
    }
    return true;
  });
  // Password text owns the remainder of its line, even if it contains labels.
  const matches=[]; let protectedUntil=-1;
  for(const m of candidates) {
    if(m.index<protectedUntil) continue;
    matches.push(m);
    if(['investor','master','generic'].includes(labelKind(m[2]||m[3]))) {
      const bodyStart=m.index+m[0].length;
      const end=text.indexOf('\n',bodyStart);
      protectedUntil=end<0?text.length:end;
      if(end>=0 && !text.slice(bodyStart,end).trim()) {
        const following=/[^\r\n]*\S[^\r\n]*/.exec(text.slice(end+1));
        if(following) {
          const lineStart=end+1+following.index;
          const leading=following[0].match(/^[ \t]*/)[0].length;
          const beginsLabel=candidates.some(c=>c!==m && c.index>=bodyStart && c.index<=lineStart+leading);
          if(!beginsLabel) protectedUntil=lineStart+following[0].length;
        }
      }
    }
  }
  const consumedValueLines=[];
  const result=matches.map((m,i)=> {
    const kind=labelKind(m[2]||m[3]);
    const bodyStart=m.index+m[0].length;
    const body=text.slice(bodyStart,matches[i+1]?.index??text.length);
    const lines=[];let offset=bodyStart;
    for(const line of body.split('\n')) {
      if(line.trim()) lines.push({text:line.replace(/\r$/,''),start:offset,end:offset+line.length});
      offset+=line.length+1;
    }
    const chosen=lines[0];
    if(chosen) consumedValueLines.push({start:chosen.start,end:chosen.end});
    const isPassword=['investor','master','generic'].includes(kind);
    // Bare platform declarations after a password value are independent fields.
    // Other nonempty continuation lines make a multiline password ambiguous.
    const continuation=lines.slice(1).filter(line=>!barePlatformRE.test(line.text));
    const value=!chosen || (isPassword && continuation.length) ? '' : chosen.text;
    return {kind,value:isPassword?value.trim():clean(value).replace(/[ \t|؛;،,]+$/g,''),start:m.index};
  });
  // Bare platform lines remain fields except when used as a labelled value.
  for(const m of text.matchAll(/^(?:[ \t]*)(MT\s*[45]|Meta\s*Trader\s*[45]|متاتریدر\s*[۴۵٤٥45])[ \t]*$/gimu)) {
    if(!consumedValueLines.some(line=>m.index>=line.start&&m.index<line.end) && !result.some(t=>t.start===m.index)) result.push({kind:'platform',value:m[1],start:m.index});
  }
  return result.sort((a,b)=>a.start-b.start);
}
const commonNames = { 'علی':'Ali','رضایی':'Rezaei','رضائی':'Rezaei','محمد':'Mohammad','حسین':'Hossein','حسن':'Hasan','مهدی':'Mehdi','رضا':'Reza','احمد':'Ahmad','فاطمه':'Fatemeh','زهرا':'Zahra','سارا':'Sara','مریم':'Maryam','امیر':'Amir','سعید':'Saeed','سمیرا':'Samira','نرگس':'Narges','محمدرضا':'Mohammadreza','کریمی':'Karimi','احمدی':'Ahmadi','حسینی':'Hosseini','محمدی':'Mohammadi','جعفری':'Jafari','اکبری':'Akbari','صادقی':'Sadeghi','نوری':'Noori' };
const letters = {'ا':'a','آ':'a','ب':'b','پ':'p','ت':'t','ث':'s','ج':'j','چ':'ch','ح':'h','خ':'kh','د':'d','ذ':'z','ر':'r','ز':'z','ژ':'zh','س':'s','ش':'sh','ص':'s','ض':'z','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'gh','ک':'k','گ':'g','ل':'l','م':'m','ن':'n','و':'v','ه':'h','ی':'i','ء':'','ئ':'i','ؤ':'o','أ':'a','إ':'a'};
export function transliterateName(name) {
  return clean(name).replace(/ي/g,'ی').replace(/ك/g,'ک').split(/[\s\u200c]+/).map(word => commonNames[word] || word.split('').map(c=>letters[c]??c).join('').replace(/^./, c=>c.toUpperCase())).join(' ');
}
const fullName = s => /^[\p{L}][\p{L}'’ .\-\u200c]*$/u.test(s) && s.split(/[\s\u200c]+/).filter(Boolean).length>=2;
const latinName = s => fullName(s) && /^[A-Za-zÀ-ž'’ .-]+$/.test(s);
function unique(values) { return [...new Set(values.filter(Boolean))]; }
function single(values) { const u=unique(values); return u.length===1 ? u[0] : ''; }
function platform(value) {
  const v=digits(value); const found=[...v.matchAll(/(?:\bMT\s*|Meta\s*Trader\s*|متاتریدر\s*)([45])\b/gi)].map(m=>'MT'+m[1]);
  if (/^[45]$/.test(v)) found.push('MT'+v);
  return single(found);
}
function validLogin(s) { return /^\d{4,20}$/.test(s) && !/^(?:09\d{9}|989\d{9})$/.test(s); }
const brokerOnlyNames = new Set([
  'icmarkets','icmarketsglobal','icmarketssc','wmmarkets','wmmarket','pepperstone','pepperstonegroup',
  'exness','exnesslimited','fxpro','fxprocom','alpari','alpariinternational','xm','xmglobal',
  'fxtm','forextime','fbs','fbsmarkets','roboforex','tickmill','tickmilluk','tickmillltd',
  'admirals','admiralmarkets','avatrade','vantage','vantagemarkets','fpmarkets','blackbullmarkets',
  'dukascopy','swissquote','hfm','hotforex','thinkmarkets','eightcap','axi','axitrader',
  'broker','demo','real','live',
]);
function fullServer(s) {
  if(!/^[\p{L}\p{N}][\p{L}\p{N} ._()\-]*$/u.test(s) || s.length>150 || !/[\p{L}]/u.test(s)) return false;
  const compact=s.toLowerCase().replace(/[\s._()\-]/g,'');
  if(brokerOnlyNames.has(compact)) return false;
  // Delimited full names need no prescribed suffix; never rewrite their value.
  if(/[\p{L}\p{N}][-_.]+[\p{L}\p{N}]/u.test(s)) return true;
  // Whitespace alone is weak evidence: require an explicit instance component.
  return /\s(?:(?:demo|real|live|server|trade|mt[45])(?:\d+)?|\d+)(?:$|\s|[()])/i.test(s);
}
function record(ts,index,master,ambiguous=false) {
  const get=k=>ts.filter(t=>t.kind===k).map(t=>t.value);
  const issues=[];
  const names=get('name'); const explicitLatin=get('latin');
  const english=unique([...explicitLatin,...names.filter(latinName)]);
  const rawName=single(names.filter(n=>!latinName(n))) || single(names) || '';
  const originalName=/^[\p{L}][\p{L}'’ .\-\u200c]*$/u.test(rawName)?rawName:'';
  const proposed=single(english) || (fullName(originalName) ? transliterateName(originalName):'');
  const latin=english.length>1 ? '' : proposed;
  if (!fullName(originalName || latin) || !latinName(latin) || unique(names.filter(n=>!latinName(n))).length>1 || explicitLatin.some(n=>!latinName(n))) issues.push(I.name);
  const platforms=unique(get('platform').map(platform));
  const p=single(platforms); if (!p || get('platform').some(v=>!platform(v))) issues.push(I.platform);
  const accounts=get('login').map(digits); const candidateLogin=single(accounts); const login=validLogin(candidateLogin)?candidateLogin:'';
  if (!validLogin(login)) issues.push(I.login);
  const servers=unique(get('server')); const server=single(servers);
  if (servers.length>1) issues.push(I.servers); else if (!fullServer(server)) issues.push(I.server);
  const types=unique(get('type').map(norm));
  if (types.some(t=>/demo|دمو|آزمایشی/.test(t)) && /real|live/i.test(server) || types.some(t=>/real|live|واقعی/.test(t)) && /demo/i.test(server)) issues.push(I.type);
  const passwords=unique(get('investor'));
  const investorPassword=(!master && !ambiguous && passwords.length===1 && !get('investor').some(v=>!v) && !get('generic').length) ? passwords[0] : '';
  if(master) issues.push(I.master); else if(!investorPassword) issues.push(I.password);
  if(ambiguous) issues.push(I.association);
  if(investorPassword && escapeHTML(investorPassword).length>3000) issues.push('طول اطلاعات حساب بیشتر از ظرفیت یک پیام است؛ اطلاعات را اصلاح کنید.');
  return {messageIndex:index,originalName,latinName:latin,platform:p,login,server,investorPassword,issues:unique(issues)};
}
export function parseStudentMessage(text,messageIndex=1) {
  if(typeof text!=='string') text='';
  const ts=tokens(text);
  // Security takes precedence over password-line ownership: an explicit Master
  // declaration anywhere in the message makes every credential unusable.
  const master=[...text.matchAll(labelRE)].some(m=>labelKind(m[2]||m[3])==='master');
  // Repeated names before the next login are safe boundaries. Otherwise only
  // separate complete paragraphs; never distribute shared passwords by position.
  const accounts=ts.filter(t=>t.kind==='login');
  if(accounts.length<=1) return [record(ts,messageIndex,master)];
  const paragraphs=text.split(/\r?\n[ \t]*\r?\n/).filter(p=>p.trim());
  const groups=paragraphs.map(tokens);
  if(groups.length>1 && groups.every(g=>g.filter(t=>t.kind==='login').length===1 && g.some(t=>t.kind==='name'||t.kind==='latin'))) return groups.map(g=>record(g,messageIndex,master));
  const starts=[0];
  for(let i=1;i<accounts.length;i++) {
    const prev=accounts[i-1].start,next=accounts[i].start;
    const candidates=ts.filter(t=>t.start>prev && t.start<next && t.kind==='name');
    if(candidates.length!==1) return accounts.map(a=>record([a],messageIndex,master,true));
    starts.push(candidates[0].start);
  }
  const segments=starts.map((s,i)=>ts.filter(t=>t.start>=s && t.start<(starts[i+1]??Infinity)));
  if(segments.some(g=>g.filter(t=>t.kind==='login').length!==1)) return accounts.map(a=>record([a],messageIndex,master,true));
  const completeStructure = g => ['login','server','platform'].every(k=>g.some(t=>t.kind===k)) && g.some(t=>t.kind==='name'||t.kind==='latin') && g.some(t=>['investor','generic','master'].includes(t.kind));
  if(segments.some(g=>!completeStructure(g))) return accounts.map(a=>record([a],messageIndex,master,true));
  return segments.map(g=>record(g,messageIndex,master));
}
export function reviewRecords(records) {
  const rows=records.map(r=>({...r,issues:unique(r.issues||[])}));
  // Revalidate safe fields, including records edited by the caller.
  for(const r of rows) {
    if(!latinName(r.latinName||'') || !fullName(r.originalName||r.latinName||'')) r.issues.push(I.name);
    if(!['MT4','MT5'].includes(r.platform)) r.issues.push(I.platform);
    if(!validLogin(r.login||'')) r.issues.push(I.login);
    if(!fullServer(r.server||'')) r.issues.push(I.server);
    if(!r.investorPassword || /[\r\n]/.test(r.investorPassword) || escapeHTML(r.investorPassword).length>3000) r.issues.push(I.password);
    const outputLength=escapeHTML(`Name: ${r.latinName||''}\nPlatform: ${r.platform||''}\nAccount Number: ${r.login||''}\nServer: ${r.server||''}\nInvestor Password: ${r.investorPassword||''}`).length+11;
    if(outputLength>3800) r.issues.push('طول اطلاعات حساب بیشتر از ظرفیت یک پیام است؛ اطلاعات را اصلاح کنید.');
  }
  const byLogin=new Map();
  for(const r of rows) if(r.login) { const g=byLogin.get(r.login)||[];g.push(r);byLogin.set(r.login,g); }
  for(const group of byLogin.values()) {
    for(const a of group) for(const b of group) {
      if(a===b || !a.platform || a.platform!==b.platform) continue;
      if(a.server && b.server && a.server!==b.server) { a.issues.push(I.servers);b.issues.push(I.servers); }
      // An older incomplete parse is not contradictory evidence. Compare only
      // values known on both records; actual name/password differences still block both.
      const nameConflict=latinName(a.latinName||'')&&latinName(b.latinName||'')&&a.latinName!==b.latinName;
      const passwordConflict=!!a.investorPassword&&!!b.investorPassword&&a.investorPassword!==b.investorPassword;
      if(a.server && a.server===b.server && (nameConflict||passwordConflict)) {a.issues.push(I.conflict);b.issues.push(I.conflict);}
    }
  }
  const seen=new Set(),ready=[];
  for(const r of rows) {
    r.issues=unique(r.issues); r.ready=r.issues.length===0;
    if(r.ready) {const key=JSON.stringify([r.platform,r.login,r.server]); if(!seen.has(key)){seen.add(key);ready.push(r);} }
  }
  const issues=rows.filter(r=>!r.ready).map(r=>({messageIndex:r.messageIndex,login:r.login,originalName:r.originalName,issues:[...r.issues]}));
  return {rows,ready,issues};
}
export const escapeHTML = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export function rawBlock(r) {
  if(!r || !latinName(r.latinName||'') || !['MT4','MT5'].includes(r.platform) || !validLogin(r.login||'') || !fullServer(r.server||'') || !r.investorPassword || [r.latinName,r.server,r.investorPassword].some(v=>/[\r\n]/.test(v)) || r.issues?.length) throw new Error('Student account is not ready');
  return `Name: ${r.latinName}\nPlatform: ${r.platform}\nAccount Number: ${r.login}\nServer: ${r.server}\nInvestor Password: ${r.investorPassword}`;
}
export function formatBlocks(ready) {
  const chunks=[];let current='';
  for(const r of ready) {
    const block=escapeHTML(rawBlock(r));
    if(block.length+11>3800) throw new Error('Student account exceeds output size limit');
    if(current.length+block.length+(current?2:0)+11>3800) {chunks.push(`<pre>${current}</pre>`);current='';}
    current+=(current?'\n\n':'')+block;
  }
  if(current) chunks.push(`<pre>${current}</pre>`);
  return chunks;
}
