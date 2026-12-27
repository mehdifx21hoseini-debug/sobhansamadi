import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {teamInbox} from "../src/team/inbox.js";
import {memory} from "./labMemory.mjs";
import {writeConfig} from "../src/content/channel.js";
import {FOLLOWUP_MANAGERS_KEY} from "../src/support/followup.js";

const key = "bc".repeat(24);
const hash = createHash("sha256").update(key).digest("hex");
const origin = "https://example.test";
const manager = {id:"880001", username:"sbhnsmdd", verified_at:"2026-01-03"};
const chat = {type:"private", id:Number(manager.id), username:manager.username};
const request=(input={text:"درخواست تیم"},extra={})=>new Request(origin+"/team",{
  method:"POST",body:JSON.stringify(input),
  headers:{origin,"content-type":"application/json","authorization":"Bearer "+key,...extra}
});
async function fixture(t) {
  const {db,env}=memory(process.cwd());
  t.after(()=>db.close());
  env.BOT_TOKEN="fake";
  await writeConfig(env,FOLLOWUP_MANAGERS_KEY,JSON.stringify([manager,{...manager,id:"880002",username:"samadiforex1"}]));
  const calls=[];
  const options={result:chat};
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const method=url.split("/").pop();
    const body=JSON.parse(init.body);
    calls.push({method,body});
    if (method==="getChat")return Response.json({ok:true,result:options.result});
    if (method==="getChatMember")return Response.json({ok:true,result:{status:"member"}});
    if (method!=="sendMessage")throw Error("unexpected method");
    if (options.fail)throw Error("delivery uncertain");
    return Response.json({ok:true,result:{message_id:4,chat}});
  });
  return {calls,db,options,call:r=>teamInbox(r,env,hash),env};
}
test("shared page needs no login, no third-party assets and does not embed credentials",async t=>{
  const {call,calls}=await fixture(t);
  const page=await call(new Request(origin+"/team"));
  const body=await page.text();
  assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  assert.match(page.headers.get("cache-control"),/no-store/);
  assert.equal(page.headers.get("set-cookie"),null);
  assert.match(body,/<h1>پیام ناشناس به سبحان صمدی<\/h1>/);
  assert.doesNotMatch(body,/سبحان(?! صمدی)/);
  assert.ok(!body.includes(key) && !body.includes(hash));
  assert.doesNotMatch(body,/https?:\/\/|localStorage|sessionStorage|document\.cookie|Telegram\.WebApp/);
  assert.equal(calls.length,0);
});
test("six users, one shared link, only plain text goes to one verified manager",async t=>{
  const {call,calls,db}=await fixture(t);
  const results=await Promise.all(Array.from({length:6},(_,i)=>call(request({text:"پیشنهاد خصوصی "+i},{
    "cf-connecting-ip":"192.0.2."+i, "user-agent":"HiddenAgent"+i, "cookie":"hidden=1"}))));
  for (const res of results)assert.deepEqual(await res.json(),{state:"sent"});
  const sent=calls.filter(c=>c.method==="sendMessage");
  assert.equal(sent.length,6);
  assert.deepEqual(sent.map(c=>c.body.text).sort(),Array.from({length:6},(_,i)=>"📬 پیام ناشناس تیم\n\nپیشنهاد خصوصی "+i));
  for (const {body} of sent) {
    assert.equal(body.chat_id,manager.id);
    assert.ok(body.protect_content && body.link_preview_options.is_disabled);
    assert.deepEqual(Object.keys(body).sort(),["chat_id","link_preview_options","protect_content","text"]);
  }
  assert.doesNotMatch(JSON.stringify(calls),/HiddenAgent|192\.0\.2\.|hidden=1/);
  const stored=db.prepare("SELECT * FROM bot_config WHERE key GLOB 'team_*'").all();
  assert.equal(stored.length,1);
  assert.equal(stored[0].value,"6");
  assert.doesNotMatch(JSON.stringify(stored),/پیشنهاد خصوصی|HiddenAgent|192\.0\.2\.|hidden=1/);
});
test("invalid inputs, missing link and attempted destination override never reach Telegram",async t=>{
  const {call,calls}=await fixture(t);
  for(const input of [{},{text:" "},{text:"x".repeat(2501)},{text:"test",chat_id:12},{text:"\u202Esecret"}])
    assert.equal((await call(request(input))).status,400);
  for(const headers of [{authorization:""}, {authorization:"Bearer "+"a".repeat(48)},{origin:"https://another.test"}])
    assert.equal((await call(request(undefined,headers))).status,403);
  assert.equal(calls.length,0);
});
test("link preflight is read-only and identity changes never reroute messages",async t=>{
  const {call,calls,options,env}=await fixture(t);
  assert.deepEqual(await (await call(request(undefined,{"X-Team-Check":"ready"}))).json(),{state:"ready"});
  for(const change of [{username:"other"}, {type:"channel"},{id:1},{is_bot:true}]) {
    options.result={...chat,...change};
    assert.equal((await call(request())).status,503);
  }
  await writeConfig(env,FOLLOWUP_MANAGERS_KEY,"[]");
  assert.equal((await call(request())).status,503);
  assert.ok(!calls.some(c=>c.method==="sendMessage"));
});
test("an uncertain delivery is not retried and the hourly limit is shared",async t=>{
  const {call,calls,options,db}=await fixture(t);
  options.fail=true;
  assert.equal((await call(request())).status,502);
  db.prepare("UPDATE bot_config SET value='40' WHERE key='team_inbox_hour'").run();
  assert.equal((await call(request())).status,429);
  assert.equal(calls.filter(c=>c.method==="sendMessage").length,1);
});
