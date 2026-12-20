// Authenticated by the existing /admin/ai gate. Raw conversations never leave
// this handler in plaintext, including when operations run through public logs.
export async function encryptedAiAudit(env, params, now=Date.now()) {
  const hours=Math.min(168,Math.max(1,Number(params.get('hours'))||100));
  const since=new Date(now-hours*3600000).toISOString(),until=new Date(now).toISOString();
  const {results}=await env.DB.prepare(`SELECT id,telegram_user_id,question,answer,needs_human,reason,intent,confidence,vote,created_at
    FROM ai_log WHERE created_at >= ? AND created_at <= ? ORDER BY id LIMIT 1001`).bind(since,until).all();
  const payload={since,until,truncated:results.length>1000,rows:results.slice(0,1000)};
  if (params.get('support') === '1') {
    const query = async (sql,...args) => {
      try { return {available:true,rows:(await env.DB.prepare(sql).bind(...args).all()).results||[]}; }
      catch { return {available:false,rows:[]}; }
    };
    payload.support={};
    payload.support.legacy=await query(`SELECT ticket_id,telegram_user_id,message,status,created_at FROM support_tickets
      WHERE created_at>=? AND created_at<=? ORDER BY created_at LIMIT 1001`,since,until);
    payload.support.crm=await query(`SELECT ticket_id,telegram_user_id,message,status,assigned_to,created_at,updated_at FROM crm_support_tickets
      WHERE (created_at>=? AND created_at<=?) OR telegram_user_id IN
      (SELECT DISTINCT telegram_user_id FROM ai_log WHERE created_at>=? AND created_at<=? AND needs_human=1)
      ORDER BY created_at DESC LIMIT 2001`,since,until,since,until);
    payload.support.messages=await query(`SELECT id,ticket_id,direction,message,created_at FROM crm_ticket_messages
      WHERE created_at>=? OR ticket_id IN(SELECT ticket_id FROM crm_support_tickets WHERE created_at>=?)
      ORDER BY created_at LIMIT 3001`,since,since);
    payload.support.totals=await query(`SELECT 'tickets' AS kind,COUNT(*) AS n FROM crm_support_tickets
      UNION ALL SELECT 'messages',COUNT(*) FROM crm_ticket_messages
      UNION ALL SELECT 'outbound',COUNT(*) FROM crm_ticket_messages WHERE direction='out'`);
  }
  // A stable reference within this report permits follow-up analysis without exporting identities.
  const refs=new Map();
  for (const rows of [payload.rows,...Object.values(payload.support||{}).map(v=>v.rows)]) {
    for(const row of rows||[]) if ('telegram_user_id' in row) {
      const id=String(row.telegram_user_id);if(!refs.has(id))refs.set(id,'user-'+(refs.size+1));
      row.user_ref=refs.get(id);delete row.telegram_user_id;
    }
  }
  return sealAdminResult(params,payload);
}

export async function sealAdminResult(params,payload) {
  const keyBytes=Uint8Array.from(atob((params.get('public_key')||'').replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const publicKey=await crypto.subtle.importKey('spki',keyBytes,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(payload)));
  const wrapped=await crypto.subtle.encrypt('RSA-OAEP',publicKey,await crypto.subtle.exportKey('raw',key));
  const b64=bytes=>btoa(Array.from(new Uint8Array(bytes),n=>String.fromCharCode(n)).join(''));
  return {ok:true,algorithm:'RSA-OAEP-SHA256+A256GCM',iv:b64(iv),key:b64(wrapped),ciphertext:b64(ciphertext).match(/.{1,4096}/g)};
}
