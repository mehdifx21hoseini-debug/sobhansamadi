import test from 'node:test';
import assert from 'node:assert/strict';
import {encryptedAiAudit} from '../src/admin/aiAudit.js';
test('audit query is time-bounded and only the local private key opens conversation data',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
 const pk=Buffer.from(await crypto.subtle.exportKey('spki',pair.publicKey)).toString('base64');
 let bounds,query;const rows=[{id:1,question:'Synthetic question',answer:'Synthetic answer'}];
 const env={DB:{prepare(sql){query=sql;return{bind(...args){bounds=args;return this},async all(){return{results:rows}}}}}};
 const result=await encryptedAiAudit(env,new URLSearchParams({public_key:pk,hours:'100'}),Date.parse('2026-12-15T12:00:00Z'));
 assert.ok(!JSON.stringify(result).includes('Synthetic'));assert.ok(!JSON.stringify(result).includes('telegram_user_id'));
 assert.equal(new Date(bounds[1])-new Date(bounds[0]),100*3600000);
 const raw=await crypto.subtle.decrypt('RSA-OAEP',pair.privateKey,Buffer.from(result.key,'base64'));
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
 const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(result.iv,'base64')},key,Buffer.from(result.ciphertext.join(''),'base64'));
 assert.deepEqual(JSON.parse(new TextDecoder().decode(decoded)).rows,rows);
});
