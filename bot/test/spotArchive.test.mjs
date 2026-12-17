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
    const method=url.split("/").at(-1), body=JSON.parse(opts.body);
    let result;
    if(method==="getMe") result={id:99};
    else if(method==="getChat") result=body.chat_id==="@spotplayeruserguide"?overrides.source||source:overrides.target||target;
    else if(method==="getChatMemberCount") result=3;
    else if(method==="getChatMember") result={status:"administrator",can_post_messages:overrides.canPost??true};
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
  assert.equal(spotAnswer("اسپات‌پلیر روی آیفون نصب میشه؟").media,137);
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
