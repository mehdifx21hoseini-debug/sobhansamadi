import {reserveDelivery,newsPriorityUntil} from '../deliveryCoordinator.js';
import { messagesFor,groupable,initParts,summarize,attemptRecipient } from './bundle.js';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const BROADCAST_SHARDS=8;
export const RECIPIENT_CONCURRENCY=3;

// All shards reserve from the same D1 clock, after membership verification.
export async function deliveryGate(env,job,chunk,cost,intervalMs,h) {
  try {
    const globalUntil=Number(await h.readConfig(env,'econ_telegram_cooldown_until'))||0;
    if(globalUntil>Date.now()) return {ok:false,broadcast_retry_after:Math.ceil((globalUntil-Date.now())/1000)};
    const priority=await newsPriorityUntil(env);
    if(priority>Date.now())return{ok:false,broadcast_deferred:true,retry_after:Math.min(60,Math.ceil((priority-Date.now())/1000))};
    const slot=await reserveDelivery(env,cost,intervalMs);
    const live=await env.DB.prepare(`SELECT j.status,j.cooldown_until FROM telegram_broadcasts j
      JOIN telegram_broadcast_chunks c ON c.broadcast_id=j.id
      WHERE j.id=? AND c.chunk_no=? AND c.lease=? AND c.lease_until>?`)
      .bind(job.id,chunk.chunk_no,job.lease,Date.now()).first();
    if(!live || live.status!=='running')return{ok:false,broadcast_stopped:true};
    if(live.cooldown_until>Date.now())return{ok:false,broadcast_retry_after:Math.ceil((live.cooldown_until-Date.now())/1000)};
    return slot.recheck_membership?{recheck_membership:true}:null;
  } catch {return{ok:false,broadcast_retry_after:5};}
}

export async function drainParallel(env,options,h) {
  await h.ensureBroadcastSchema(env);
  const shards=Math.max(1,Math.min(BROADCAST_SHARDS,Math.trunc(Number(options.shards))||1));
  const shard=Math.max(0,Math.min(shards-1,Math.trunc(Number(options.shard))||0));
  const concurrency=Math.max(1,Math.min(RECIPIENT_CONCURRENCY,Math.trunc(Number(options.concurrency))||1));
  const interval=options.paceMs??50;
  const job=await env.DB.prepare("SELECT * FROM telegram_broadcasts WHERE status='running' ORDER BY created_at LIMIT 1").first();
  if(!job)return{ok:true,idle:true};
  const priority=await newsPriorityUntil(env);
  if(priority>Date.now())return{ok:true,deferred:true,retry_after:Math.min(60,Math.ceil((priority-Date.now())/1000))};
  if(!job.fast_mode)return{ok:true,retry_after:5,handoff:true};
  if(job.lease_until>Date.now())return{ok:true,retry_after:3};
  const globalUntil=Number(await h.readConfig(env,'econ_telegram_cooldown_until'))||0;
  const until=Math.max(globalUntil,job.cooldown_until||0);
  if(until>Date.now())return{ok:true,retry_after:Math.ceil((until-Date.now())/1000)};
  const token=crypto.randomUUID(),now=Date.now();
  const chunk=await env.DB.prepare(`UPDATE telegram_broadcast_chunks SET lease=?,lease_until=?
    WHERE broadcast_id=? AND chunk_no=(SELECT c.chunk_no FROM telegram_broadcast_chunks c
      JOIN telegram_broadcasts j ON j.id=c.broadcast_id WHERE c.broadcast_id=? AND c.done=0
      AND c.chunk_no % ?=? AND c.lease_until<? AND j.status='running' AND j.fast_mode=1 AND j.lease_until<?
      ORDER BY c.chunk_no LIMIT 1) AND lease_until<? RETURNING *`)
    .bind(token,now+300000,job.id,job.id,shards,shard,now,now,now).first();
  if(!chunk) {
    const pending=await env.DB.prepare('SELECT chunk_no FROM telegram_broadcast_chunks WHERE broadcast_id=? AND done=0 AND chunk_no % ?=? LIMIT 1').bind(job.id,shards,shard).first();
    if(pending)return{ok:true,retry_after:1};
    if(h.remaining(job)===0) {
      const finished=await env.DB.prepare("UPDATE telegram_broadcasts SET status='completed' WHERE id=? AND status='running'").bind(job.id).run();
      if(Number(finished.meta?.changes)>0)await h.notify(env,{...job,status:'completed'});
      return{ok:true,done:true,remaining:0,sent:job.sent,messages_sent:job.messages_sent};
    }
    return{ok:true,shard_done:true,remaining:h.remaining(job),sent:job.sent,messages_sent:job.messages_sent};
  }
  const j={...job,lease:token,useChunkLease:true};
  const rows=JSON.parse(chunk.payload);
  let processed=0,stopped=false,transition=false,retryAfter=0;
  let writes=Promise.resolve();
  const persist=()=>{
    const snapshot=JSON.parse(JSON.stringify(rows));
    writes=writes.then(()=>h.persist(env,j,chunk,snapshot));return writes;
  };
  try {
    for(const row of rows)if(row.status==='sending') {
      initParts(row,j);for(const p of row.parts)if(p.status==='pending')p.status='uncertain';summarize(row);
    }
    const n=messagesFor(j).length;
    const cap=groupable(messagesFor(j))||n===1?3:Math.max(1,Math.floor(4/n));
    const selected=rows.filter(r=>r.status==='pending').slice(0,Math.min(cap,options.limit??6));
    for(let offset=0;offset<selected.length && !stopped;offset+=concurrency) {
      const live=await env.DB.prepare('SELECT status FROM telegram_broadcasts WHERE id=?').bind(j.id).first();
      if(live?.status!=='running')break;
      const wave=selected.slice(offset,offset+concurrency);
      for(const row of wave){initParts(row,j);row.status='sending';}
      await persist();
      const tasks=wave.map(async row=>{
        const outcome=await attemptRecipient(env,j,row,{
          isRunning:async()=>!stopped,pace:async()=>{},intervalMs:0,maxRequests:options.requestLimit??Infinity,
          beforeDelivery:cost=>deliveryGate(env,j,chunk,cost,interval,h),
        });
        await persist();processed++;
        if(outcome.deferredAfter){stopped=true;retryAfter=Math.max(retryAfter,outcome.deferredAfter);}
        if(outcome.retryAfter){stopped=true;retryAfter=Math.max(retryAfter,outcome.retryAfter);await h.cooldown(env,j,outcome.retryAfter);}
        if(outcome.pauseReason){
          stopped=true;
          const changed=await env.DB.prepare(`UPDATE telegram_broadcasts SET status='paused',reason=? WHERE id=? AND status='running'`).bind(outcome.pauseReason,j.id).run();
          if(Number(changed.meta?.changes)>0)transition=true;
        }
        if(outcome.stop || row.status==='pending')stopped=true;
      });
      // Await every in-flight outcome even if one database operation fails.
      const settled=await Promise.allSettled(tasks);
      const error=settled.find(r=>r.status==='rejected');if(error)throw error.reason;
    }
    await writes;
    await h.account(env,j,chunk,rows);
    let updated=await h.getBroadcast(env,j.id);
    if(updated.status==='running' && h.remaining(updated)===0) {
      const done=await env.DB.prepare(`UPDATE telegram_broadcasts SET status='completed' WHERE id=? AND status='running'`).bind(j.id).run();
      if(Number(done.meta?.changes)>0)transition=true;
      updated=await h.getBroadcast(env,j.id);
    }
    if(transition)await h.notify(env,updated);
    return{ok:true,processed,done:updated.status==='completed',paused:!['running','completed'].includes(updated.status),
      remaining:h.remaining(updated),sent:updated.sent,messages_sent:updated.messages_sent,blocked:updated.blocked,skipped:updated.skipped,
      failed:updated.failed,uncertain:updated.uncertain,retry_after:Math.max(retryAfter,Math.ceil(((updated.cooldown_until||0)-Date.now())/1000),0)};
  } finally {
    await env.DB.prepare('UPDATE telegram_broadcast_chunks SET lease=NULL,lease_until=0 WHERE broadcast_id=? AND chunk_no=? AND lease=?').bind(j.id,chunk.chunk_no,token).run();
  }
}
