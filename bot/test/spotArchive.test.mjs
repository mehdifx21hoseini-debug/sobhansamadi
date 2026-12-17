import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { collectSpot, sendSpotVisual, spotStatus, pilotReady } from "../src/spot/archive.js";
import { spotAnswer } from "../src/spot/guide.js";
import { answerQuestion } from "../src/support.js";

const target = {type:"channel", id:-1003927858965};
const source = {type:"channel", id:-1001685729859, username:"spotplayeruserguide"};
const item = id => ({
  chat:target, message_id:1000+id, date:100,
  forward_origin:{type:"channel",chat:source,message_id:id},
  ...(id===120 ? {photo:[{file_id:"thumb"},{file_id:"large"}],caption:"خطای ۶ #ویندوز"} :
    id===188 ? {text:"AnyDesk"} : {video:{file_id:"video"+id}}),
});
function setup() {
  const db=new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql",import.meta.url),"utf8").replace("CREATE TABLE IF NOT EXISTS user_state (","CREATE TABLE IF NOT EXISTS user_state (blocked_at TEXT,"));
  const DB={
    prepare(sql) {
      let args=[];
      return {
        bind(...a){args=a;return this;},
        async run(){return {meta:db.prepare(sql).run(...args)};},
        async first(){return db.prepare(sql).get(...args);},
        async all(){return {results:db.prepare(sql).all(...args)};},
      };
    },
    batch:list=>Promise.all(list.map(s=>s.run())),
  };
  return {db,env:{BOT_TOKEN:"dummy",ADMIN_KEY:"test",DB}};
}
function telegram(t, overrides={}) {
  const sent=[];
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    if (url.startsWith("https://app.spotplayer.ir/") || url.startsWith("https://t.me/") || url.startsWith("https://cdn4.telesco.pe/"))
      return overrides.embed(url,opts);
    const method=url.split("/").at(-1), body=opts.body instanceof FormData ? Object.fromEntries(opts.body) : JSON.parse(opts.body);
    let result;
    if(method==="getMe") result={id:99};
    else if(method==="getChat") result=body.chat_id==="@spotplayeruserguide"?overrides.source||source:overrides.target||target;
    else if(method==="getChatMemberCount") result=overrides.count??3;
    else if(method==="getChatMember") result={status:"administrator",can_post_messages:overrides.canPost??true};
    else if(["sendPhoto","sendVideo","sendMessage"].includes(method)) {
      sent.push(body);
      if (overrides.timeout) throw Error("timeout");
      const id = {sendPhoto:120,sendMessage:188,sendVideo:189}[method];
      result={...item(id),forward_origin:undefined,...(body.text?{text:body.text}:{caption:body.caption})};
    }
    else if(method==="forwardMessage") {
      sent.push(body);
      if(overrides.timeout) throw Error("timeout");
      if(overrides.reject && body.message_id===120)
        return Response.json({ok:false,error_code:400,description:overrides.reject});
      result=item(body.message_id);
    } else throw Error(method);
    return Response.json({ok:true,result});
  });
  return sent;
}

test("archive accepts only genuine source forwards in the designated private channel",async()=>{
  const {db,env}=setup();
  const post=item(120);
  for(const chat of [source,{...target,id:-100111},{...target,type:"supergroup"}])
    assert.equal(await collectSpot(env,{...post,chat}),false);
  for(const forward_origin of [undefined,{type:"user"},{...post.forward_origin,chat:{...source,id:123}}])
    assert.equal(await collectSpot(env,{...post,forward_origin}),false);
  await collectSpot(env,{...post,chat:{...target,username:"public"}});
  await collectSpot(env,{...post,has_protected_content:true});
  assert.equal(await pilotReady(env),false);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM spot_archive").get().n,0);
  await Promise.all([post,post,{...post,message_id:9090,date:101}].map(m=>collectSpot(env,m)));
  await collectSpot(env,{...post,edit_date:200,caption:"اصلاح"});
  await collectSpot(env,post);
  const rows=db.prepare("SELECT * FROM spot_archive").all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].body,"اصلاح");
  assert.equal(rows[0].file_id,"large");
  assert.equal(rows[0].topic,"network");
  await collectSpot(env,item(189));
  assert.equal(await pilotReady(env),false);
  await collectSpot(env,item(188));
  assert.ok(await pilotReady(env));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM spot_archive WHERE topic='remote'").get().n,2);
});
test("status and malformed requests cannot start the pilot",async t=>{
  const {env}=setup();
  const sent=telegram(t);
  const request=(method,key,path="")=>worker.fetch(new Request("https://test/admin/spot-archive"+path,
    {method,headers:{"x-admin-key":key}}),env);
  assert.equal((await request("POST","wrong","?confirm=spot-test-120-188-189")).status,401);
  assert.equal((await request("POST","test")).status,405);
  const status=await (await request("GET","test","?confirm=spot-test-120-188-189")).json();
  assert.equal(status.indexed,0);
  assert.equal(status.private_archive,true);
  assert.deepEqual(sent,[]);
});
for(const [name,opts] of Object.entries({
  public:{target:{...target,username:"sobhanforex"}},linked:{target:{...target,linked_chat_id:1}},
  foreign:{source:{...source,id:5}},protected:{source:{...source,has_protected_content:true}},
  noRights:{canPost:false},
})) test("pilot refuses "+name,async t=>{
  const {env}=setup(), sent=telegram(t,opts);
  assert.equal((await spotStatus(env,true)).reason,"preflight");
  assert.deepEqual(sent,[]);
});
test("pilot forwards exactly the fixed samples once to private archive and indexes Bot API replies",async t=>{
  const {env}=setup(), sent=telegram(t);
  assert.equal((await spotStatus(env,true)).ready,true);
  assert.equal((await spotStatus(env,true)).indexed,3);
  assert.deepEqual(sent.map(s=>s.message_id),[120,188,189]);
  assert.ok(sent.every(s=>s.chat_id===String(target.id)&&s.from_chat_id===String(source.id)&&s.disable_notification));
});
test("unknown forward receipt stays locked and never triggers blind retry",async t=>{
  const {env}=setup(), sent=telegram(t,{timeout:true});
  assert.equal((await spotStatus(env,true)).reason,"unconfirmed");
  assert.equal((await spotStatus(env,true)).reason,"pending");
  assert.equal(sent.length,1);
});
test("curated answers separate platforms, feature areas, and account restrictions",()=>{
  assert.equal(spotAnswer("اسپات پلیر خطای ۶").media,120);
  assert.equal(spotAnswer("spotplayer AnyDesk").media,189);
  assert.equal(spotAnswer("اسپات‌پلیر روی آیفون نصب میشه؟").media,null);
  assert.equal(spotAnswer("اسپات پلیر نصب روی مک").media,30);
  assert.equal(spotAnswer("اسپات پلیر تیم ویور ویندوز ۷").media,52);
  const first=spotAnswer("اسپات پلیر تیم ویور");
  assert.equal(spotAnswer("ویندوز ۱۰",first.context).media,53);
  assert.equal(spotAnswer("ویندوز ۱۰",{...first.context,until:1}),null);
  assert.equal(spotAnswer("اسپات پلیر اندروید انتقال فایل").media,59);
  assert.match(spotAnswer("اسپات پلیر خطای ۲۵۲").answer,/@samadiforex/);
  assert.match(spotAnswer("کد لایسنس رو کجا بزنم").url,/register$/);
  for(const q of ["اسپات پلیر شکایت دارم","لایسنس اکسپرت","متاتریدر ارور ۶","ارور 6"])
    assert.equal(spotAnswer(q),null);
});
test("FAQ sends only approved media in private after verification, never forwards arbitrary captions",async()=>{
  const {env,db}=setup(), calls=[];
  const ctx={env,chat:{type:"private",id:12},from:{id:12},message:{message_id:4,text:"اسپات پلیر خطای anydesk"},
    replyWithChatAction:async()=>{},reply:async text=>calls.push(text),
    api:{sendVideo:async (id,file)=>calls.push([id,file])}};
  for(const id of [120,188,189,293])await collectSpot(env,{...item(id),caption:"untrusted"});
  await answerQuestion(ctx,null,false,async()=>assert.fail("must not call model"));
  assert.match(calls[0],/AnyDesk/);
  assert.deepEqual(calls[1],[12,"video189"]);
  assert.ok(!JSON.stringify(calls).includes("untrusted"));
  await sendSpotVisual(ctx,293);
  await sendSpotVisual({...ctx,chat:{type:"group",id:1}},189);
  assert.equal(calls.length,2);
  assert.equal(db.prepare('SELECT intent FROM ai_log').get().intent,"spotplayer");
});

test("missing single post preserves other successful receipts and strips error detail",async t=>{
  const {env}=setup(), sent=telegram(t,{reject:"Bad Request: message to forward not found SECRET"});
  const result=await spotStatus(env,true);
  assert.deepEqual(result.skipped,[{post:120, category:"missing_post"}]);
  assert.equal(result.ready,false);
  assert.equal(result.samples,2);
  assert.ok(!JSON.stringify(result).includes("SECRET"));
  await spotStatus(env,true);
  assert.deepEqual(sent.map(s=>s.message_id),[120,188,189,120]);
});
test("channel access failure stops immediately with an anonymous category",async t=>{
  const {env}=setup(), sent=telegram(t,{reject:"Bad Request: chat not found SECRET"});
  const result=await spotStatus(env,true);
  assert.equal(result.category,"chat_unavailable");
  assert.equal(result.telegram_code,400);
  assert.ok(!JSON.stringify(result).includes("SECRET"));
  assert.equal(sent.length,1);
});

test("upload fails closed on a changed audience, wrong source, or changed content",async t=>{
  const {env}=setup(), opts={count:3,embed:()=>new Response("unverified")};
  const sent=telegram(t,opts);
  assert.equal((await spotStatus(env,"copy")).reason,"audience_changed");
  opts.count=2;
  assert.equal((await spotStatus(env,"copy")).reason,"identity");
  opts.embed=()=>new Response('<div data-post="spotplayeruserguide/120" data-peer="c1685729859_x"></div>');
  assert.equal((await spotStatus(env,"copy")).reason,"text_changed");
  assert.deepEqual(sent,[]);
});
const embed=(url,opts)=>{
  assert.equal(opts.redirect,"manual");
  if (url.includes("cdn4.telesco.pe")) return new Response(new Uint8Array(url.endsWith("jpg")?14995:5025185));
  const id=Number(url.split("?")[0].split("/").at(-1));
  return new Response(`<div data-post="spotplayeruserguide/${id}" data-peer="c1685729859_x">
    ${id===189?"":'<div class="tgme_widget_message_text js-message_text" dir="auto">'+id+'</div>'}
    <a class="js-message_photo" style="background-image:url('https://cdn4.telesco.pe/file/ssl.jpg')"></a>
    <video src="https://cdn4.telesco.pe/file/example.mp4"></video></div>`);
};
function sampleHashes(t) {
  const sha={
    3:"f2f1b5ff1e44daed30de0947a704a9f5f1ed9002996b580b01803f3ca97bb024",
    188:"3633c08257a567bebfac9072276fdeea34c6874436ecd43746485167f381a636",
    14995:"2f4ce2c42fa7669ef825e67936c8519e1b7a3e55cfc28c9bb2f9cb1ec6fb6272",
    5025185:"552ce1a0b099ac5c2af5bf89afb89c3c2b017c37159c62eab4dc6b23689c453e",
  };
  t.mock.method(crypto.subtle,"digest",async (_,buf)=>Buffer.from(sha[buf.length===3&&buf[1]===56?188:buf.length],"hex"));
}
test("attributed copies use only the pinned private destination, index receipts and answer via cached media",async t=>{
  const {env}=setup(), sent=telegram(t,{count:2,embed});
  sampleHashes(t);
  const request=(method,key)=>worker.fetch(new Request("https://test/admin/spot-archive?confirm=spot-copy-120-188-189",
    {method,headers:{"x-admin-key":key}}),env);
  assert.equal((await request("POST","wrong")).status,401);
  assert.equal((await (await request("GET","test")).json()).indexed,0);
  assert.deepEqual(sent,[]);
  const result=await (await request("POST","test")).json();
  assert.equal(result.ready,true);
  assert.equal((await spotStatus(env,"copy")).indexed,3);
  assert.equal(sent.length,3);
  for(const [i,p] of sent.entries()) {
    assert.equal(p.chat_id,String(target.id));
    assert.ok((p.text||p.caption).endsWith("https://t.me/spotplayeruserguide/"+[120,188,189][i]));
  }
  assert.equal(sent[0].photo.type,"image/jpeg");
  assert.equal(sent[2].video.type,"video/mp4");
  const calls=[];
  for(const question of ["اسپات پلیر خطای ۶","اسپات پلیر AnyDesk"]) {
    const record=async (id,file)=>calls.push([id,file]);
    await answerQuestion({env,chat:{type:"private",id:12},from:{id:12},message:{message_id:calls.length+4,text:question},
      replyWithChatAction:async()=>{},reply:async()=>{},api:{sendPhoto:record,sendVideo:record}},null,false,async()=>assert.fail());
  }
  assert.deepEqual(calls,[[12,"large"],[12,"video189"]]);
});
test("lost upload receipt blocks a second upload or forward",async t=>{
  const {env}=setup(), sent=telegram(t,{count:2,embed,timeout:true});
  sampleHashes(t);
  assert.equal((await spotStatus(env,"copy")).reason,"unconfirmed");
  assert.equal((await spotStatus(env,"copy")).reason,"pending");
  assert.equal((await spotStatus(env,true)).reason,"pending");
  assert.equal(sent.length,1);
});

test("bulk operations require separate authentication, a complete pilot and the original two-member audience",async t=>{
  const {env}=setup(), opts={count:2}, sent=telegram(t,opts);
  const request=(method,key)=>worker.fetch(new Request("https://test/admin/spot-archive?confirm=spot-library-294",
    {method,headers:{"x-admin-key":key}}),env);
  assert.equal((await request("POST","wrong")).status,401);
  assert.equal((await (await request("POST","test")).json()).reason,"preflight");
  for (const id of [120,188,189]) await collectSpot(env,item(id));
  opts.count=3;
  assert.equal((await (await request("POST","test")).json()).reason,"preflight");
  const result=await (await request("GET","test")).json();
  assert.equal(result.verified,3);
  assert.equal(result.todo.length,result.total-3);
  assert.ok(!result.todo.includes(188));
  assert.deepEqual(sent,[]);
});
import { article } from "../src/spot/library.js";
test("web guide stores actual content and linked tutorials, never the navigation",()=>{
  const text=article('<x-main><aside><x-main>menu</x-main></aside><x-main><p>guide</p><video src="/assets/demo.mp4"></video></x-main></x-main>',"https://app.spotplayer.ir/player/help/windows");
  assert.match(text,/guide/);
  assert.match(text,/https:\/\/app.spotplayer.ir\/assets\/demo.mp4/);
  assert.doesNotMatch(text,/menu/);
});

test("academy policy supersedes installation, audio, web and error guidance",()=>{
  for (const q of ["اسپات پلیر روی آیفون صدا نداره","SpotPlayer iOS","دوره روی آیپد","لایسنس تحت وب","لایسنس نسخهٔ وب","لایسنس آی او اس","اسپات پلیر خطای ۵۹۹","اسپات پلیر روی اندروید یا آیفون","Spot Player web","اسپات پلیر روی اوبونتو"]) {
    const a=spotAnswer(q);
    assert.ok(a?.licenseContact,q);
    assert.match(a.answer,/@samadiforex/);
    assert.equal(a.media,null);
    assert.equal(a.url,null);
    assert.doesNotMatch(a.answer,/Safari|Home Screen|https:/i);
  }
  for(const q of ["اسپات پلیر ویندوز","لایسنس مک","لایسنس اندروید","لایسنس مکینتاش"]) {
    const a=spotAnswer(q);
    assert.match(a.answer,/ویندوز، اندروید و مک/);
    assert.ok(!a.licenseContact);
  }
  const install=spotAnswer("اسپات پلیر چجوری نصب کنم");
  for (const q of ["آیفون دارم","من آیفون دارم","تحت وب","توی مرورگر","web","با آیپد چی؟"]) {
    const denied=spotAnswer(q,install.context);
    assert.ok(denied?.licenseContact,q);
    assert.ok(spotAnswer("فیلم نصب",denied.context).licenseContact);
    assert.equal(spotAnswer("مک",denied.context).media,30);
  }
  assert.equal(spotAnswer("متاتریدر آیفون"),null);
  assert.equal(spotAnswer("اکسپرت وب"),null);
  assert.equal(spotAnswer("وب سایت آکادمی"),null);
});
test("private referral works without an archive or model, includes a direct license button, no extra ticket",async()=>{
  const {env}=setup(), calls=[];
  await answerQuestion({env,chat:{type:"private",id:12},from:{id:12},message:{message_id:4,text:"با آیفون دوره رو چطور ببینم؟"},
    replyWithChatAction:async()=>{},reply:async (...args)=>calls.push(args),api:{}},null,false,async()=>assert.fail("no model"));
  assert.equal(calls.length,1);
  assert.match(calls[0][0],/@samadiforex/);
  assert.match(JSON.stringify(calls[0][1]),/https:\/\/t.me\/samadiforex/);
  assert.doesNotMatch(JSON.stringify(calls),/spotplayer\.ir|spotplayeruserguide/);
});
test("visual answers use only existing, reviewed media types",async()=>{
  const {sources}=await import("../src/spot/library.js");
  const {visuals}=await import("../src/spot/guide.js");
  for (const [id,type] of visuals) {
    assert.equal(sources.get(id)?.[1],type,String(id));
    assert.ok(![25,134,135,136,137,152,153,185,186].includes(id));
  }
  for (const [query,id] of [["اسپات پلیر ویندوز اسپیکر",-106],["اسپات پلیر خطای ۶",120],["اسپات پلیر محل ذخیره مک",56],["اسپات پلیر ویندوز ۷ DWM",12],["اسپات پلیر خطای mobsync",43]]) {
    const r=spotAnswer(query);
    assert.ok(r.media===id||r.url?.endsWith("/"+id),query);
  }
});
test("short device questions and the model prompt respect academy restrictions",async()=>{
  for(const q of ["من آیفون دارم چیکار کنم؟","آی او اس پشتیبانی میشه؟","نسخه وب چطور؟","برای آیفون چطوری برنامه رو نصب کنم؟","آیفون دارم","آیفون چی؟","با آیپد چی؟","نسخهٔ وب اسپات پلیر","دوره روی مرورگر"]) {
    assert.equal(spotAnswer(q)?.licenseContact,true,q);
  }
  for(const q of ["تلگرام آیفون رو چطوری نصب کنم","وبینار دارید؟","متاتریدر روی آیفون","وب سایت آکادمی"]) assert.equal(spotAnswer(q),null);
  assert.match(spotAnswer("اسپات پلیر ارور ۰").answer,/آخرین نسخه/);
  const {buildSystemPrompt}=await import("../src/ai/prompt.js");
  const prompt=buildSystemPrompt({upd:{},rows:[],labels:[]}).systemPrompt;
  assert.match(prompt,/فقط برای ویندوز، اندروید و مک/);
  assert.match(prompt,/نسخه وب.*@samadiforex/);
});

test("site articles are indexed as text, with no Telegram post or file even on reimport",async t=>{
  const {db,env}=setup();
  const {sources}=await import("../src/spot/library.js");
  await pilotReady(env);
  const add=db.prepare("INSERT INTO spot_archive (source_post,kind,file_id,body) VALUES (?,?,?,?)");
  for (const [id,[,kind]] of sources) if(id!==-1) add.run(id,kind,"fake","source");
  const link="https://app.spotplayer.ir/player/help/android";
  let downloads=0;
  const sent=telegram(t,{count:2,embed:url=>{
    assert.equal(url,link);
    downloads++;
    return new Response("<x-main><h3>نصب نسخه اندروید</h3></x-main>");
  }});
  for(let i=0;i<2;i++){
    const result=await spotStatus(env,"library");
    assert.equal(result.verified,sources.size,JSON.stringify(result.skipped));
  }
  const row=db.prepare("SELECT * FROM spot_archive WHERE source_post=-1").get();
  assert.equal(row.body,"نصب نسخه اندروید\n\n"+link);
  assert.equal(row.archive_post,null);
  assert.equal(row.file_id,null);
  assert.equal(downloads,1);
  assert.deepEqual(sent,[]);
});

test("SpotPlayer answers in chat, with only the matching photo or video when available",async()=>{
  const {env,db}=setup(), calls=[];
  const ctx={env,chat:{type:"private",id:12},from:{id:12},message:{message_id:4},
    replyWithChatAction:async()=>{},reply:async(text,opts)=>calls.push(["text",text,opts]),
    api:{sendPhoto:async(_,f)=>calls.push(["photo",f]),sendVideo:async(_,f)=>calls.push(["video",f])}};
  async function ask(text){
    calls.length=0;
    ctx.message.text=text;
    ctx.message.message_id++;
    await answerQuestion(ctx,null,false,async()=>assert.fail("no model"));
    assert.equal(calls[0][0],"text");
    assert.doesNotMatch(JSON.stringify(calls),/\.txt|secret|sendDocument|forwardMessage/);
  }
  await ask("تنظیمات دانلود شبانه اسپات پلیر");
  assert.equal(calls.length,1);
  assert.match(calls[0][1],/۱\..*\n۲\..*افزودن به لیست دانلود.*\n۳\./);
  assert.doesNotMatch(JSON.stringify(calls),/spotplayer\.ir/);
  for(const id of [120,188,189]) await collectSpot(env,item(id));
  await ask("اسپات پلیر خطای ۶");
  assert.deepEqual(calls.slice(1),[["photo","large"]]);
  await ask("اسپات پلیر میگه برنامه AnyDesk را ببندید");
  assert.deepEqual(calls.slice(1),[["video","video189"]]);
  db.exec("UPDATE spot_archive SET kind='document',file_id='secret' WHERE source_post=120");
  await ask("اسپات پلیر خطای ۶");
  assert.deepEqual(calls.map(c=>c[0]),["text","text"]);
});
