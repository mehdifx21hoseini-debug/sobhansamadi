import { followupManagers } from "../support/followup.js";
import { memberFetch, checkChannelMembership } from "../channelMembership.js";
import { renderTeamForm } from "./form.js";

// The same high-entropy capability is shared by the whole team. To revoke
// the link, replace only this digest. Never put the link itself in git.
const LINK_DIGEST = "2b16b2144f09976ecfb0369f02868ba9d75fcd3dfd7d7dbc42beb2a5fff137c8";
const HANDLE = "sbhnsmdd";
const LIMIT = 40;
const MAX_BYTES = 16000;

const headers = {
  "Cache-Control":"private, no-store, max-age=0",
  "Referrer-Policy":"no-referrer",
  "X-Content-Type-Options":"nosniff",
  "X-Frame-Options":"DENY",
  "X-Robots-Tag":"noindex, nofollow, noarchive",
  "Permissions-Policy":"camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Resource-Policy":"same-origin"
};
const status = (state, code) => Response.json({state},{status:code,headers});

async function validKey(request,digest) {
  const match = /^Bearer ([0-9a-f]{48})$/.exec(request.headers.get("authorization") || "");
  if (!match) return false;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(match[1]));
  const hash = Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  return hash === digest;
}

async function parseBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BYTES ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json" || !request.body) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let total=0, json="";
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      total+=value.length;
      if (total>MAX_BYTES) { await reader.cancel(); return; }
      json+=decoder.decode(value,{stream:true});
    }
    const input=JSON.parse(json+decoder.decode());
    if (!input || Object.keys(input).length!==1 || typeof input.text!=="string") return;
    const text=input.text.trim();
    if (text.length>2500 || !/[\p{L}\p{N}\p{So}]/u.test(text) ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069]/u.test(text)) return;
    return text;
  } catch { return; }
}

// Store one aggregate counter per time window, no visitor IDs, IPs, message
// text, per-message hashes, or precise send times in application storage.
async function reserve(env) {
  const hour=new Date(Math.floor(Date.now()/3600000)*3600000).toISOString();
  const result=await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at)
    VALUES ('team_inbox_hour','1',?)
    ON CONFLICT(key) DO UPDATE SET
      value=CASE WHEN updated_at<>excluded.updated_at THEN '1' ELSE CAST(value AS INTEGER)+1 END,
      updated_at=excluded.updated_at
    WHERE updated_at<>excluded.updated_at OR CAST(value AS INTEGER)<?`).bind(hour,LIMIT).run();
  return result.meta.changes===1;
}

async function telegram(env,method,body) {
  const res=await memberFetch(env,"https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{
    method:"POST",headers:{"Content-Type":"application/json"},
    signal:AbortSignal.timeout(10000),body:JSON.stringify(body)
  });
  return res.json();
}

// A shared link cannot pick a chat, request forwarding, or route to support.
// Verify the stored numeric manager ID against Telegram before each send.
async function target(env) {
  const manager=(await followupManagers(env)).find(m=>m.username===HANDLE);
  if (!manager) return;
  const id=String(manager.id);
  const {ok,result}=await telegram(env,"getChat",{chat_id:id});
  if (ok && result?.type==="private" && !result.is_bot && String(result.id)===id &&
      result.username?.toLowerCase()===HANDLE) return id;
}

export async function teamInbox(request,env,digest=LINK_DIGEST) {
  const url = new URL(request.url);
  if (url.search) return status("invalid",400);
  if (request.method==="GET" || request.method==="HEAD") {
    const nonce=crypto.randomUUID().replaceAll("-","");
    return new Response(request.method==="HEAD" ? null : renderTeamForm(nonce),{
      headers:{...headers,"Content-Type":"text/html; charset=utf-8",
        "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`}
    });
  }
  if (request.method!=="POST") return status("invalid",405);
  let sending=false;
  try {
    if (request.headers.get("origin")!==url.origin || !await validKey(request,digest)) return status("denied",403);
    // Read-only readiness check for deployment. No Telegram message is sent.
    if (request.headers.get("X-Team-Check")==="ready") {
      const id=await target(env);
      if (!id || !(await checkChannelMembership(env,id)).member) return status("unavailable",503);
      return status("ready",200);
    }
    const text=await parseBody(request);
    if (!text) return status("invalid",400);
    if (!await reserve(env)) return status("limited",429);
    const id=await target(env);
    if (!id) return status("unavailable",503);
    sending=true;
    const {ok,result}=await telegram(env,"sendMessage",{
      chat_id:id,text:"📬 پیام ناشناس تیم\n\n"+text,
      protect_content:true,link_preview_options:{is_disabled:true}
    });
    if (ok===false) return status("unavailable",503);
    if (ok && result?.message_id && result.chat?.type==="private" && String(result.chat.id)===id)
      return status("sent",200);
    return status("uncertain",502);
  } catch {
    // Never log a request, Telegram exception, recipient details or a note.
    return sending ? status("uncertain",502) : status("unavailable",503);
  }
}
