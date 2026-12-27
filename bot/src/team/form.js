// One self-contained document. No Telegram SDK, fonts from a CDN, storage,
// cookies, analytics, tracking parameters or third-party requests.
export function renderTeamForm(nonce) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>پیام ناشناس به سبحان صمدی</title>
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<link rel="icon" href="data:,">
<style nonce="${nonce}">
*{box-sizing:border-box}
:root{color-scheme:light;--green:#066354;--ink:#123b36;--muted:#496661}
body{margin:0;color:var(--ink);font:16px/1.94 Tahoma,Arial,sans-serif;background:radial-gradient(ellipse at 93% 0%,#d9eee6,transparent 58%),#f5f6ef;display:grid;place-items:center;min-height:100vh;min-height:100svh;padding:28px 16px}
main{width:min(100%,560px)}
header{display:flex;align-items:center;justify-content:space-between;margin:0 6px 16px;color:#33675e;font-size:14px;font-weight:bold}
.brand{display:flex;align-items:center;gap:8px}
.tag{font-size:12px;border:1px solid #accfc3;border-radius:20px;padding:2px 12px;font-weight:normal}
article{position:relative;background:white;border:1px solid #d6e5df;box-shadow:0 12px 50px #294f4310;border-radius:26px;padding:32px}
h1,h2,p{margin:0}
h1,h2{text-wrap:balance;font-size:25px;line-height:1.55;letter-spacing:-.3px}
p{color:var(--muted);font-size:15px}
.intro{margin:10px 0 22px}
label{font-weight:bold;font-size:15px}
textarea{display:block;width:100%;height:174px;resize:vertical;min-height:120px;max-height:62vh;border:1px solid #b1c9c1;background:#fbfdfc;color:var(--ink);border-radius:14px;font:inherit;line-height:1.9;padding:12px 15px;margin-top:8px}
textarea::placeholder{color:#64817c}
textarea:focus,button:focus-visible,summary:focus-visible{outline:3px solid #94d8c6;outline-offset:2px;border-color:var(--green)}
.counter{font-size:12px;color:#57746e;text-align:left;margin:5px 2px 8px}
.hint{background:#fff7e9;border-radius:12px;padding:10px 14px;font-size:13px;color:#704e1d;line-height:1.9;margin-bottom:16px}
button{border:none;background:var(--green);font:inherit;font-weight:bold;border-radius:13px;padding:11px 20px;width:100%;color:white;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer}
button:hover{background:#054c42}
button:disabled{opacity:.68;cursor:default}
#status{color:#a6361e;margin-bottom:12px;font-size:14px}
#status:empty,[hidden]{display:none!important}
details{margin:18px 4px 0;font-size:13px;color:#38645c}
summary{cursor:pointer;width:fit-content}
details p{font-size:13px;margin:6px 0 0}
#done p,#invalid p{margin:10px 0 20px}
@media(max-width:520px){body{padding:18px 12px;align-items:start}article{padding:22px 18px;border-radius:21px}h1{font-size:22px}header{font-size:13px}.intro{font-size:14px;margin-bottom:17px}textarea{height:158px}.tag{padding:1px 9px}}
</style>
</head>
<body>
<main>
<header>
<div class="brand"><svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none"><rect width="32" height="32" rx="10" fill="#066354"/><path d="M7 21l6-8 4 5 8-10M19 8h6v6" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><circle cx="23" cy="23" r="2.5" fill="#f3cb7c"/></svg>آکادمی سبحان صمدی</div>
<span class="tag">ویژه تیم</span>
</header>
<article>
<section id="invalid">
<h1>لینک کامل رو باز کنید</h1>
<p>برای نوشتن پیام، از لینک مشترک تیم با بخش بعد از علامت # استفاده کنید.</p>
<noscript>برای ارسال پیام، جاوااسکریپت مرورگر باید فعال باشه.</noscript>
</section>
<section id="compose" hidden>
<h1>پیام ناشناس به سبحان صمدی</h1>
<p class="intro">درخواست، پیشنهاد یا دغدغه‌تون رو اینجا بنویسید. فقط متن پیام برای سبحان صمدی فرستاده می‌شه. نام و آیدی شما همراهش نیست.</p>
<form id="note" autocomplete="off">
<label for="message">متن پیام شما</label>
<textarea id="message" maxlength="2500" required placeholder="دوست دارید سبحان صمدی چه چیزی رو بدونه؟" autocapitalize="off" autocomplete="off" spellcheck="false" aria-describedby="hint"></textarea>
<div class="counter"><span id="count">۰</span> از ۲٬۵۰۰ نویسه</div>
<p class="hint" id="hint">برای حفظ حریم خصوصی، اسم، شماره تماس یا جزئیاتی که هویتتون رو مشخص می‌کنه ننویسید. زمان و موضوع پیام هم ممکنه در یک تیم کوچک سرنخ بدن.</p>
<p role="alert" id="status"></p>
<button type="submit" id="send"><span>ارسال ناشناس</span><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3L3 10l8 3 3 8 7-18ZM11 13L21 3"/></svg></button>
</form>
</section>
<section id="done" tabindex="-1" hidden>
<h2>پیام شما ارسال شد</h2>
<p>تلگرام ارسال پیام به گفت‌وگوی خصوصی سبحان صمدی رو تأیید کرد. ممنون که نظرتون رو گفتید.</p>
<button id="new" type="button">نوشتن پیام دیگه</button>
</section>
</article>
<details><summary>حریم خصوصی و نحوه ارسال</summary>
<p>ورود به حساب لازم نیست. فرم نام، آیدی تلگرام، شماره تماس یا نشانی اینترنتی شما رو به پیام اضافه نمی‌کنه. پیام یک‌طرفه‌ست و امکان پاسخ مستقیم وجود نداره.</p>
<p>متن در گفت‌وگوی تلگرام سبحان صمدی باقی می‌مونه. خود فرم متن رو در پایگاه داده ذخیره نمی‌کنه. میزبان سایت ممکنه اطلاعات اتصال مثل IP و زمان رو ثبت کنه. ناشناسی مطلق قابل تضمین نیست.</p>
</details>
</main>
<script nonce="${nonce}">
const el=id=>document.getElementById(id);
const key=location.hash.slice(1);
const box=el('message');
const statusLine=el('status');
const send=el('send');
let busy=false;
const update=()=>{el('count').textContent=box.value.length.toLocaleString('fa-IR');};
if(/^[a-f0-9]{48}$/.test(key)){
  el('invalid').hidden=true;
  el('compose').hidden=false;
}
box.addEventListener('input',()=>{update();statusLine.textContent='';});
el('new').addEventListener('click',()=>{
  el('done').hidden=true;el('compose').hidden=false;box.focus();
});
el('note').addEventListener('submit',async e=>{
  e.preventDefault();
  if (busy) return;
  const text=box.value.trim();
  if (!text){statusLine.textContent='لطفاً متن پیام رو بنویسید.';box.focus();return;}
  if (/@[a-z0-9_]{3,}|[0-9۰-۹٠-٩]{10,}/i.test(text) &&
      !confirm('ممکنه داخل پیام آیدی یا شماره تماس باشه. با همین متن ارسال بشه؟')) return;
  busy=true;send.disabled=true;box.readOnly=true;
  statusLine.textContent='';send.firstElementChild.textContent='در حال ارسال…';
  let state='uncertain';
  try {
    const res=await fetch('/team',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({text})});
    const result=await res.json();
    if (res.ok && result.state==='sent') state='sent';
    else if (!res.ok) state=result.state;
  }catch{}
  busy=false;send.disabled=false;box.readOnly=false;send.firstElementChild.textContent='ارسال ناشناس';
  if(state==='sent'){
    box.value='';update();el('compose').hidden=true;el('done').hidden=false;el('done').focus();
    return;
  }
  statusLine.textContent=({
    denied:'این لینک معتبر نیست. لینک کامل و به‌روز تیم رو باز کنید.',
    unavailable:'پیام ارسال نشد. لطفاً کمی بعد دوباره امتحان کنید.',
    limited:'تعداد پیام‌های تیم در این ساعت به سقف رسیده. ساعت بعد دوباره امتحان کنید.',
    invalid:'متن پیام رو بررسی کنید و از نویسه‌های معمول استفاده کنید.'
  })[state] || 'تأیید ارسال رو دریافت نکردیم. ممکنه پیام رسیده باشه. برای جلوگیری از تکرار، فعلاً دوباره ارسال نکنید.';
});
window.addEventListener('pagehide',()=>{box.value='';update();});
</script>
</body></html>`;
}
