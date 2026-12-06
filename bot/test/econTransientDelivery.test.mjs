import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {memberReply} from './fixtures/channelMembership.mjs';
import {runDailyDigest,batchProgress,ensureSentSchema,resetSnapshotMemo,digestRef} from '../src/econ/sender.js';
import {ensureSubscriberSchema} from '../src/econ/subscribers.js';
import {writeConfig} from '../src/content/channel.js';
const NOW=new Date('2026-12-07T04:30:00Z');
async function fixture(){resetSnapshotMemo();const raw=new DatabaseSync(':memory:');raw.exec(`CREATE TABLE user_state(telegram_user_id TEXT PRIMARY KEY,current_flow TEXT,current_step TEXT,temp_data TEXT,phone TEXT,intro_progress INTEGER DEFAULT 0,source_first_seen TEXT,last_interaction_at TEXT,blocked_at TEXT)`);const DB={prepare(sql){let args=[];const st={bind(...a){args=a;return st},async run(){return{meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}},async first(){return raw.prepare(sql).get(...args)||null},async all(){return{results:raw.prepare(sql).all(...args)}}};return st;},async batch(items){return Promise.all(items.map(s=>s.run()))}};const env={DB,BOT_TOKEN:'test',deliveryTiming:{intervalMs:0}};await writeConfig(env,'econ_worker_sender','on');await ensureSubscriberSchema(env);await ensureSentSchema(env);for(const id of ['100002','100008','100014'])raw.prepare('INSERT INTO user_state(telegram_user_id) VALUES(?)').run(id);return{env,raw};}
for(const [label,status,body] of [['HTTP503',503,{ok:false,error_code:503}],['wrapped500',200,{ok:false,error_code:500}],['malformed200',200,null]])test(label+' keeps the recipient pending and resumes without duplicates',async(t)=>{
 const {env,raw}=await fixture();t.after(()=>raw.close());const original=globalThis.fetch;t.after(()=>globalThis.fetch=original);let fail=true;const delivered=[];
 globalThis.fetch=async(url,init)=>{const membership=memberReply(url);if(membership)return membership;if(fail){fail=false;return body===null?new Response('not json',{status}):Response.json(body,{status});}delivered.push(String(JSON.parse(init.body).chat_id));return Response.json({ok:true});};
 const first=await runDailyDigest(env,NOW,{of:6,index:0});assert.equal(first.stopped,true);assert.equal(first.failed,0);assert.equal(first.sent,0);assert.equal((await batchProgress(env,'digest',digestRef(NOW))).remaining,3);
 await runDailyDigest(env,NOW,{of:6,index:0});const final=await batchProgress(env,'digest',digestRef(NOW));assert.equal(final.remaining,0);assert.equal(final.sent,3);assert.equal(final.failed,0);assert.deepEqual(delivered,['100002','100008','100014']);
});
