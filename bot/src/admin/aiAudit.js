// Authenticated by the existing /admin/ai gate. Raw conversations never leave
// this handler in plaintext, including when operations run through public logs.
export async function encryptedAiAudit(env, params, now=Date.now()) {
  const keyBytes=Uint8Array.from(atob((params.get('public_key')||'').replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const publicKey=await crypto.subtle.importKey('spki',keyBytes,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const hours=Math.min(168,Math.max(1,Number(params.get('hours'))||100));
  const since=new Date(now-hours*3600000).toISOString(),until=new Date(now).toISOString();
  const {results}=await env.DB.prepare(`SELECT id,question,answer,needs_human,reason,intent,confidence,vote,created_at
    FROM ai_log WHERE created_at >= ? AND created_at <= ? ORDER BY id LIMIT 1001`).bind(since,until).all();
  const payload={since,until,truncated:results.length>1000,rows:results.slice(0,1000)};
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(payload)));
  const wrapped=await crypto.subtle.encrypt('RSA-OAEP',publicKey,await crypto.subtle.exportKey('raw',key));
  const b64=bytes=>btoa(Array.from(new Uint8Array(bytes),n=>String.fromCharCode(n)).join(''));
  return {ok:true,algorithm:'RSA-OAEP-SHA256+A256GCM',iv:b64(iv),key:b64(wrapped),ciphertext:b64(ciphertext).match(/.{1,4096}/g)};
}
