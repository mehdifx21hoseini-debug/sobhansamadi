import {BusinessStudentSession} from '../businessStudent/actor.js';
import {commitBusinessForm} from '../businessStudent/commit.js';
import {handleArchiveRequest} from './archiveActor.js';
import {readConfig} from '../content/channel.js';
import {parseFlexibleStudentMessage} from './flexible.js';
import {buildStudentWorkbook} from './workbook.js';
import {importIdentity} from './access.js';
import {parseStudentMessage,reviewRecords,formatBlocks} from './parser.js';

export const SESSION_TTL=15*60*1000;
const MAX_LIFETIME=60*60*1000,MAX_MESSAGES=50,MAX_ROWS=100;
const safeReply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const safeRows=rows=>rows.map(r=>({id:r.id,messageIndex:r.messageIndex,login:r.login,originalName:r.originalName,latinName:r.latinName,platform:r.platform,server:r.server,ready:r.ready,issues:r.issues}));

// Private and legacy sessions stay in RAM without Durable Object storage.
// Archive-scope requests use a separate encrypted D1 store, serialized by this
// actor; no raw message or plaintext credential is persisted.
export class StudentImportSession {
  constructor(ctx,env){this.businessForm=new BusinessStudentSession(env);this.env=env;this.groupGeneration=0;this.groupNonce='';this.session=null;this.timer=null;this.queue=Promise.resolve();}
  destroy(){this.businessForm?.destroy();if(this.timer)clearTimeout(this.timer);this.timer=null;this.session=null;}
  arm(){if(this.timer)clearTimeout(this.timer);this.timer=setTimeout(()=>this.destroy(),Math.max(1,this.session.expiresAt-Date.now()));this.timer?.unref?.();}
  fetch(request){const pending=this.queue.then(()=>this.handle(request)).catch(()=>safeReply({ok:false,error:'unavailable'},503));this.queue=pending.then(()=>undefined,()=>undefined);return pending;}
  async handle(request){
    let body;try{body=await request.json();}catch{return safeReply({ok:false,error:'invalid'},400);}
    if(body?.scope==='business')return this.businessForm.handle(body);
    if(body?.scope==='business_commit')return commitBusinessForm(this.env,body);
    if(body?.scope==='archive')return handleArchiveRequest(this.env,body);
    if(!importIdentity(body))return safeReply({ok:false,error:'forbidden'},403);
    if(body.scope==='group'&&body.bindingKey!==undefined){
      if(body.bindingKey!=='student_group_'+body.chat)return safeReply({ok:false,error:'forbidden'},403);
      if(this.env?.DB){
        let binding=null;try{binding=JSON.parse(await readConfig(this.env,body.bindingKey)||'null');}catch{}
        if(!binding?.enabled||binding.owner!==String(body.owner)||binding.nonce!==body.nonce||Number(binding.generation)!==Number(body.generation))return safeReply({ok:false,error:'stale'},409);
        if(body.action!=='cancel'&&Number(binding.expiresAt)<=Date.now())return safeReply({ok:false,error:'expired'},410);
      }
    }
    if(this.session&&Date.now()>=this.session.expiresAt)this.destroy();
    if(body.action==='start'){
      if(body.scope==='group'&&String(body.caller)!==String(body.owner))return safeReply({ok:false,error:'forbidden'},403);
      if(!/^[a-f0-9]{24}$/.test(body.nonce||''))return safeReply({ok:false,error:'invalid'},400);
      if(this.session?.startMessage===body.messageId&&this.session.owner===String(body.owner)&&this.session.chat===String(body.chat)){
        if(body.scope==='group'&&this.session.nonce!==body.nonce)return safeReply({ok:false,error:'stale'},409);
        return safeReply(this.view());
      }
      if(body.scope==='group'){
        const generation=Number(body.generation??body.messageId);
        if(!Number.isSafeInteger(generation)||generation<1||generation<=this.groupGeneration)return safeReply({ok:false,error:'stale'},409);
        this.groupGeneration=generation;this.groupNonce=body.nonce;
      }
      this.destroy();const now=Date.now();
      this.session={owner:String(body.owner),chat:String(body.chat),nonce:body.nonce,createdAt:now,expiresAt:now+SESSION_TTL,revision:0,scope:body.scope==='group'?'group':'private',investorConfirmed:false,phase:body.scope==='group'?'confirm':'receive',messages:[],sequence:0,nextRow:0,seen:[],startMessage:body.messageId};this.arm();return safeReply(this.view());
    }
    const s=this.session;
    if(!s)return safeReply({ok:false,error:'expired'},410);
    if(s.owner!==String(body.owner)||s.chat!==String(body.chat)||s.nonce!==body.nonce||s.scope!==(body.scope==='group'?'group':'private'))return safeReply({ok:false,error:'forbidden'},403);
    if(s.scope==='group'&&String(body.caller)!==s.owner&&!['ingest','peek'].includes(body.action))return safeReply({ok:false,error:'forbidden'},403);
    if(body.revision!==undefined&&Number(body.revision)!==s.revision)return safeReply({ok:false,error:'stale'},409);
    if(body.action==='cancel'){this.destroy();return safeReply({ok:true,cancelled:true});}
    if(body.action==='peek')return safeReply(this.view());
    if(body.action==='confirm'){
      if(s.scope!=='group'||s.phase!=='confirm')return safeReply({ok:false,error:'stale'},409);
      s.investorConfirmed=true;s.phase='receive';s.revision++;s.expiresAt=Math.min(Date.now()+SESSION_TTL,s.createdAt+MAX_LIFETIME);this.arm();return safeReply(this.view());
    }
    if(body.action==='excel'){
      if(s.scope!=='group'||!s.investorConfirmed||s.phase!=='receive')return safeReply({ok:false,error:'consent'},409);
      if(!s.messages.length)return safeReply({ok:false,error:'empty'},400);
      const bytes=buildStudentWorkbook(s.messages.flatMap(m=>m.rows));
      s.expiresAt=Math.min(Date.now()+SESSION_TTL,s.createdAt+MAX_LIFETIME);this.arm();
      return new Response(bytes,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Cache-Control':'no-store','X-Session-Expires':String(s.expiresAt)}});
    }
    if(body.action==='ingest'){
      if(s.seen.includes(String(body.messageId)))return safeReply(this.view());
      if(typeof body.text!=='string'||body.text.length>12000)return safeReply({ok:false,error:'input_limit'},400);
      if(s.phase==='confirm')return safeReply({ok:false,error:'consent'},409);
      if(!['receive','correct'].includes(s.phase))return safeReply({ok:false,error:'finish_first'},409);
      const messageIndex=s.phase==='correct'?s.messages.flatMap(m=>m.rows).find(r=>r.id===s.target)?.messageIndex:++s.sequence;
      const rows=s.scope==='group'?parseFlexibleStudentMessage(body.text,messageIndex||s.sequence,{investorConfirmed:s.investorConfirmed}):parseStudentMessage(body.text,messageIndex||s.sequence);
      if(s.phase==='correct'){
        if(rows.length!==1)return safeReply({ok:false,error:'one_account'},400);
        let replaced=false;
        for(const m of s.messages){const index=m.rows.findIndex(r=>r.id===s.target);if(index>=0){m.rows[index]={...rows[0],id:s.target,messageIndex};replaced=true;break;}}
        if(!replaced)return safeReply({ok:false,error:'invalid_row'},400);
        s.phase='review';delete s.target;
      }else{
        if(s.messages.length>=MAX_MESSAGES||s.messages.reduce((n,m)=>n+m.rows.length,0)+rows.length>MAX_ROWS)return safeReply({ok:false,error:'batch_limit'},400);
        s.messages.push({messageIndex,rows:rows.map(r=>({...r,id:'r'+s.nextRow++}))});
      }
      s.seen.push(String(body.messageId));s.revision++;
    }else if(body.action==='undo'){
      if(s.phase!=='receive')return safeReply({ok:false,error:'stale'},409);
      s.messages.pop();s.revision++;
    }else if(body.action==='finish'){
      if(!s.messages.length)return safeReply({ok:false,error:'empty'},400);
      s.phase='review';delete s.target;s.revision++;
    }else if(body.action==='edit'){
      if(s.phase!=='review')return safeReply({ok:false,error:'stale'},409);
      s.phase='select';s.revision++;
    }else if(body.action==='select'){
      if(s.phase!=='select'||!s.messages.some(m=>m.rows.some(r=>r.id===body.row)))return safeReply({ok:false,error:'invalid_row'},400);
      s.target=body.row;s.phase='correct';s.revision++;
    }else if(body.action==='back'){
      s.phase='review';delete s.target;s.revision++;
    }else if(!['export','issues','page','preview'].includes(body.action))return safeReply({ok:false,error:'invalid'},400);
    if(['export','issues'].includes(body.action)&&s.phase!=='review')return safeReply({ok:false,error:'stale'},409);
    s.expiresAt=Math.min(Date.now()+SESSION_TTL,s.createdAt+MAX_LIFETIME);this.arm();
    const result=this.view();
    if(body.action==='export'){
      const chunks=formatBlocks(reviewRecords(s.messages.flatMap(m=>m.rows)).ready),page=Math.max(0,Math.min(99,Math.trunc(Number(body.page)||0)));
      result.chunks=chunks.slice(page*4,page*4+4);result.hasMore=chunks.length>(page+1)*4;result.outputPage=page;
    }
    if(['page','preview','issues'].includes(body.action))result.page=Math.max(0,Math.min(19,Number(body.page)||0));
    return safeReply(result);
  }
  view(){
    const s=this.session,review=reviewRecords(s.messages.flatMap(m=>m.rows));
    return {ok:true,nonce:s.nonce,revision:s.revision,expiresAt:s.expiresAt,phase:s.phase,target:s.target,
      scope:s.scope,received:s.messages.length,checked:review.rows.length,readyCount:review.ready.length,duplicates:review.rows.filter(r=>r.ready).length-review.ready.length,needsFix:review.rows.filter(r=>!r.ready).length,
      rows:safeRows(review.rows),issues:review.issues};
  }
}
