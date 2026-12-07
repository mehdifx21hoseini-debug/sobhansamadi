/** Pure, local flexible import. Never retains source text or Master credentials. */
import { parseStudentMessage } from './parser.js';
const digits = s => s.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
function tidy(s) {
  const line=s.trim();
  const stripped=line.replace(/^[✅✔☑️]+\s*/u,'');
  const label=/^([^:：=]{1,70})\s*[:：=]/u.exec(stripped);
  return label&&kind(label[1])!=='metadata'?stripped:line;
}
const masterRE=/(?:master(?:\s+password)?|trading\s+(?:password|pass)|رمز\s*(?:مستر|اصلی|معامل[هۀ]‌?گر)|پسورد\s*مستر)(?:\s*[:：=]|\s+\S)/iu;
const brokerRE=/^(?:wm\s*markets?|motamed|windsor|ویندزور|بروکر\s*معتمد|معتمد|دبلیو\s*ام\s*مارکت)(?:\s+mt\s*[45])?$/iu;
const platformRE=/(?:\bmt\s*|meta\s*trader\s*|متاتریدر\s*)([45۴۵٤٥])/iu;
const fullServerRE=/^[\p{L}\p{N}][\p{L}\p{N} ._()\-]*[-_.](?:demo|real|live|server|mt[45])(?:[-_.]?\d+)?$/iu;
const nameRE=/^[\p{L}][\p{L}\s'’().\-\u200c]+$/u;
const loginRE=/^\d{4,20}$/;
const phoneRE=/^(?:09\d{9}|989\d{9}|\+\d{10,15})$/;
const association='تعلق فیلدها به حساب‌ها مشخص نیست؛ هر حساب را در یک پیام کامل دوباره بفرستید.';
const uniq=a=>[...new Set(a.filter(Boolean))];
const noise = s => /^(?:به نام خدا|سلام(?:\s|$)|خدمت شما|با تشکر|ممنون|سپاس|اسم (?:حسابم?|ایمیلم?)(?:\s|$))/u.test(s) || /^(?:phone|mobile|telegram|ticket|تلفن|موبایل|تیکت|تلگرام)(?:\s|[:：]|$)/iu.test(s);
function introduction(s) {
  const m=/^(?:من\s+)?([\p{L}\u200c]+(?:\s+[\p{L}\u200c]+){1,2})\s+هستم[.!،]?$/u.exec(s);
  return m ? m[1] : s;
}
function kind(label) {
  const s=label.toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').trim();
  if(/master|trading (?:password|pass)|مستر|رمز اصلی/.test(s)) return 'master';
  if(/^(?:invest(?:or|ot) (?:password|pass)|read[ -]only (?:password|pass)|رمز (?:اینوستور|سرمایه گذار)|پسورد اینوستور)$/.test(s)) return 'investor';
  if(/^(?:password|pass|رمز|پسورد)$/.test(s)) return 'generic';
  if(/^(?:account number|account no\.?|account|login|log|شماره حساب|اکانت|حساب)$/.test(s)) return 'login';
  if(/^(?:first name|firstname|given name|نام کوچک)$/.test(s)) return 'given';
  if(/^(?:last name|lastname|surname|family name)$/.test(s)) return 'family';
  if(/^(?:mt\s*[45۴۵٤٥]|meta\s*trader\s*[45۴۵٤٥]|متاتریدر\s*[45۴۵٤٥])$/iu.test(s)) return 'platformServer';
  if(/^(?:full name|name|نام|نام کامل|نام و نام خانوادگی|نام خانوادگی)$/.test(s)) return 'name';
  if(/^(?:english name|latin name|نام لاتین|نام انگلیسی)$/.test(s)) return 'latin';
  if(/^(?:server(?: name)?(?:\s*\(real\s*\/\s*demo\))?|سرور|نام سرور)$/.test(s)) return 'server';
  if(/^(?:platform(?:\s*\(mt4\s*\/\s*mt5\))?|پلتفرم|متاتریدر)$/.test(s)) return 'platform';
  if(/^(?:broker(?: name)?|بروکر|نام بروکر)$/.test(s)) return 'broker';
  if(/^(?:account type|نوع حساب)$/.test(s)) return 'type';
  return 'metadata';
}
function typeOf(s) { if(/^(?:demo|دمو|آزمایشی)$/iu.test(s))return 'Demo';if(/^(?:real|live|واقعی|ریل)$/iu.test(s))return 'Real';return ''; }
function parseOne(lines,index,confirmed,master) {
  if(master) {
    // Never infer any unlabelled field in a contaminated message. Retain only
    // explicitly labelled identity for correction headers, not credentials.
    const safe=[];let consume=false;let identity='';
    for(const line of lines) {
      if(consume){consume=false;identity='';continue;}
      if(/^(?:master(?: password)?|trading password|رمز (?:مستر|اصلی)|پسورد مستر)\s*[:：=]?$/iu.test(line)){consume=true;identity='';continue;}
      const m=/^([^:：=]{1,70})\s*[:：=]\s*(.*)$/u.exec(line);
      if(m){
        const k=kind(m[1]);identity='';
        if(k==='master'){consume=!m[2].trim();continue;}
        if(k==='name'||k==='login') {
          if(m[2].trim())safe.push(`${k==='name'?'Name':'Account Number'}: ${m[2].trim()}`);
          else identity=k;
        }
      } else if(identity) {
        safe.push(`${identity==='name'?'Name':'Account Number'}: ${line}`);identity='';
      }
    }
    safe.push('Master Password:');
    return parseStudentMessage(safe.join('\n'),index).map(r=>({...r,investorPassword:'',passwordSource:''}));
  }
  const fields={name:[],given:[],family:[],latin:[],login:[],server:[],platform:[],investor:[],generic:[],broker:[],type:[]};
  const bare=[]; let awaiting='';
  for(const line of lines) {
    const m=/^([^:：=]{1,70})\s*[:：=]\s*(.*)$/u.exec(line);
    if(m) {
      const k=kind(m[1]);awaiting='';
      if(k==='master')continue;
      if(k==='metadata')continue;
      if(k==='platformServer'){const platform=m[1].match(platformRE);fields.platform.push('MT'+digits(platform[1]));if(m[2].trim())fields.server.push(m[2].trim());continue;}
      if(m[2]) fields[k].push(m[2].trim());else awaiting=k;
    } else if(awaiting) {fields[awaiting].push(line);awaiting='';}
    else bare.push(line);
  }
  // Join explicitly separate name parts only when their ownership is unique.
  // A full Name plus a contradictory surname must remain a review item.
  let namePartsAmbiguous=false;
  if(fields.family.length){
    const starts=uniq(fields.given.length?fields.given:fields.name),families=uniq(fields.family);
    if(starts.length===1&&families.length===1){
      const first=starts[0],last=families[0];
      const alreadyFull=first.toLocaleLowerCase().endsWith(' '+last.toLocaleLowerCase());
      const canJoin=fields.given.length>0||first.split(/\s+/).length===1;
      if(alreadyFull||canJoin){
        const joined=alreadyFull?first:first+' '+last;
        if(fields.given.length&&fields.name.some(name=>name!==joined&&name!==first))namePartsAmbiguous=true;
        else fields.name=[joined];
      }else namePartsAmbiguous=true;
    }else namePartsAmbiguous=true;
  }else if(fields.given.length){
    if(!fields.name.length)fields.name=fields.given;
    else if(fields.given.some(name=>!fields.name.includes(name)))namePartsAmbiguous=true;
  }
  // حساب: دمو describes account type, never a login.
  fields.login=fields.login.filter(v=>{const t=typeOf(v);if(t){fields.type.push(t);return false;}return true;});
  const remaining=[];
  for(const line of bare) {
    const p=line.match(platformRE);
    if(p && /^(?:mt\s*[45۴۵٤٥]|meta\s*trader\s*[45۴۵٤٥]|متاتریدر\s*[45۴۵٤٥])$/iu.test(line)){fields.platform.push('MT'+digits(p[1]));continue;}
    if(brokerRE.test(line)){fields.broker.push(line);if(p)fields.platform.push('MT'+digits(p[1]));continue;}
    if(typeOf(line)){fields.type.push(typeOf(line));continue;}
    if(fullServerRE.test(line)||/^(?:real|demo)[ -]?\d+\s+wm\s*markets?$/iu.test(line)||/^wm\s*markets?[-_.]/iu.test(line)){fields.server.push(line);continue;}
    remaining.push(line);
  }
  // An explicitly supplied full server can delimit an unfamiliar broker line
  // (e.g. SyntheticPlanet / SyntheticPlanet-mt5) without inventing a server.
  const brand=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const brokerFromServer=line=>/^[\p{L}][\p{L} ]*$/u.test(line)&&fields.server.some(server=>fullServerRE.test(server)&&brand(server.split(/[-_.]/)[0])===brand(line));
  for(let i=remaining.length-1;i>=0;i--)if(brokerFromServer(remaining[i])){fields.broker.push(remaining[i]);remaining.splice(i,1);}
  for(const b of fields.broker){const p=b.match(platformRE);if(p)fields.platform.push('MT'+digits(p[1]));}
  const explicit=fields.login.length>0;
  const accountCandidates=remaining.filter(s=>loginRE.test(digits(s))&&!phoneRE.test(digits(s)));
  if(!explicit && accountCandidates.length===1) fields.login.push(digits(accountCandidates[0]));
  const rest=remaining.filter(s=>!accountCandidates.includes(s)&&!phoneRE.test(digits(s)));
  // A number explicitly followed by its account label is also unambiguous.
  for(const s of rest){const m=/^(\d{4,20})\s+شماره\s*حساب(?:\s+(Real|Demo))?$/iu.exec(digits(s));if(m&&!explicit){fields.login.push(m[1]);if(m[2])fields.type.push(m[2]);}}
  const relevant=rest.filter(s=>!/^\d{4,20}\s+شماره\s*حساب/iu.test(digits(s)));
  const candidates=relevant.filter(s=>!noise(s));
  const names=candidates.filter(s=>!fields.login.some(v=>{const i=lines.findIndex(l=>digits(l)===digits(v));return i>=0&&lines[i+1]===s;})&&nameRE.test(s)&&s.split(/\s+/).length>=2&&!/اسم (?:حساب|ایمیل)|هستم|میاره|توضیح|لطفا|لطفاً/u.test(s));
  if(!fields.name.length && names.length===1)fields.name.push(names[0]);
  const usedNames=new Set(names);
  const loginPosition=lines.findIndex(s=>fields.login.some(v=>digits(s)===digits(v)||new RegExp('^(?:Account(?: Number| No\\.?)?|Login|Log|شماره حساب|اکانت)\\s*[:：=]\\s*'+digits(v)+'$','iu').test(digits(s))||new RegExp('^'+digits(v)+'\\s+شماره\\s*حساب(?:\\s+(?:Real|Demo))?$','iu').test(digits(s))));
  const slot=[]; let bounded=false;
  if(loginPosition>=0) for(const line of lines.slice(loginPosition+1)) {
    if(brokerRE.test(line)||brokerFromServer(line)||typeOf(line)||platformRE.test(line)||/^(?:broker(?: name)?|بروکر|نام بروکر|server|سرور|نوع حساب)\s*[:：=]/iu.test(line)){bounded=true;break;}
    if(!noise(line)) slot.push(line);
  }
  // Free-form passwords require a unique slot with an already identified name.
  const nameBeforeLogin=lines.slice(0,loginPosition).some(s=>fields.name.includes(s)||/^(?:name|full name|نام(?: و نام خانوادگی| خانوادگی)?)\s*[:：=]/iu.test(s));
  const safeSlot=bounded&&nameBeforeLogin&&slot.length===1&&!/[:：=]/u.test(slot[0])&&!phoneRE.test(digits(slot[0]))&&!/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(slot[0]);
  const reordered=candidates.filter(s=>!usedNames.has(s)&&!noise(s)&&!s.includes(':')&&!/^\d{4,20}\s+شماره\s*حساب/iu.test(digits(s))&&!/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(s));
  const safeReordered=fields.server.length===1&&fullServerRE.test(fields.server[0])&&fields.platform.length===1&&fields.login.length===1&&fields.name.length===1&&reordered.length===1&&/[\d\W_]/u.test(reordered[0])&&!phoneRE.test(digits(reordered[0]));
  const passwords=safeSlot?[slot[0]]:safeReordered?[reordered[0]]:[];
  if(confirmed && !fields.investor.length && !fields.generic.length && passwords.length===1) fields.investor.push(passwords[0]);
  if(confirmed && fields.generic.length===1 && !fields.investor.length) fields.investor=fields.generic.splice(0);
  // Preserve provided Latin spelling; normalize parentheses only in the name.
  const normalizedNames=[];
  for(const value of fields.name){const latin=value.match(/[A-Za-z][A-Za-z .'-]*$/u)?.[0]?.trim();const persian=value.replace(/[A-Za-z][A-Za-z .'-]*$/u,'').trim();if(latin&&/[\u0600-\u06ff]/u.test(persian)){fields.latin.push(latin);normalizedNames.push(persian.replace(/[()]/g,' '));}else normalizedNames.push(value.replace(/[()]/g,' ').replace(/\s+/g,' '));}
  fields.name=normalizedNames;
  const platforms=uniq(fields.platform.map(s=>{const p=s.match(platformRE);return p?'MT'+digits(p[1]):s;}));
  const broker=fields.broker.some(s=>brokerRE.test(s));
  const types=uniq([...fields.type,...fields.server.map(typeOf)].map(s=>typeOf(s)||s));
  fields.server=fields.server.map(s=>{const numbered=/^(real|demo)[ -]?(\d+)\s+wm\s*markets?$/iu.exec(s);return numbered?'WMMarkets-'+numbered[1].toUpperCase()+numbered[2]:s;});
  const defaults={MT4:{Demo:'WMMarkets-DEMO',Real:'WMMarkets-REAL'},MT5:{Demo:'WMMarkets-Demo',Real:'WMMarkets-Real1'}};
  if(broker && platforms.length===1 && types.length===1 && (!fields.server.length||fields.server.every(s=>typeOf(s)))) fields.server=[defaults[platforms[0]]?.[types[0]]||''];
  const labels={name:'Name',latin:'English Name',login:'Account Number',server:'Server',platform:'Platform',investor:'Investor Password',generic:'Password',type:'Account Type'};
  const canonical=[];
  for(const [k,label]of Object.entries(labels))for(const value of fields[k])canonical.push(`${label}: ${value}`);
  if(master)canonical.push('Master Password:');
  const result=parseStudentMessage(canonical.join('\n'),index);
  const ambiguous=namePartsAmbiguous||(!explicit&&accountCandidates.length>1)||(!fields.name.length&&names.length>1)||passwords.length>1&& !fields.investor.length;
  for(const r of result){if(!ambiguous&&!master&&fields.investor.length>1&&fields.login.length===1&&!fields.generic.length)r.investorCandidates=uniq(fields.investor);if(ambiguous)r.issues.push(association);r.passwordSource=master?'':fields.investor.length?(confirmed&&!lines.some(s=>/^.*(?:invest(?:or|ot)|read.only|اینوستور|سرمایه).*[:：=]/iu.test(s))?'confirmed':'explicit'):'';}
  return result;
}
export function parseFlexibleStudentMessage(text,messageIndex=1,{investorConfirmed=false}={}) {
  if(typeof text!=='string')text='';
  const lines=text.split(/\r?\n/).map(tidy).filter(Boolean).map(introduction);
  const master=masterRE.test(text)||lines.some(s=>/^(?:master(?: password)?|trading password|رمز (?:مستر|اصلی)|پسورد مستر)\s*[:：=]?$/iu.test(s));
  if(master)return parseOne(lines,messageIndex,investorConfirmed,true);
  const mixedCredential=lines.some(s=>/(?:invest(?:or|ot) (?:password|pass)|read.only (?:password|pass)|رمز اینوستور)\s*[:：=].*(?:password|pass|پسورد|رمز)\s*[:：=]/iu.test(s));
  if(mixedCredential&&!master){return parseStudentMessage('Password:',messageIndex);}
  // Split only at a new name after a platform closes a structurally complete block.
  const groups=[];let current=[],closed=false;
  for(const line of lines){const named=!noise(line)&&(/^(?:full name|first name|firstname|given name|name|نام(?: و نام خانوادگی| خانوادگی| کوچک)?)\s*[:：]/iu.test(line)||nameRE.test(line)&&line.split(/\s+/).length>=2&&!brokerRE.test(line)&&!fullServerRE.test(line)&&!platformRE.test(line)&&!typeOf(line)&&!line.includes(':'));if(closed&&named){groups.push(current);current=[];closed=false;}current.push(line);const label=/^([^:：=]{1,70})\s*[:：=]\s*(.*)$/u.exec(line),labelKind=label?kind(label[1]):'';if((labelKind==='platform'&&platformRE.test(label[2]))||labelKind==='platformServer'||/^(?:mt\s*[45۴۵٤٥]|meta\s*trader\s*[45۴۵٤٥]|متاتریدر\s*[45۴۵٤٥])$/iu.test(line)||brokerRE.test(line)&&platformRE.test(line))closed=true;}
  if(current.length)groups.push(current);
  return (groups.length?groups:[[]]).flatMap(g=>parseOne(g,messageIndex,investorConfirmed,master));
}
