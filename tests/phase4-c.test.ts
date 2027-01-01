import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {encrypt} from '../lib/server/auth/crypto';
import {getPool,withTransaction} from '../lib/server/db';
import {enqueueCommunication,drainCommunications,reviewCommunication,readCommunicationState,pruneScrubbedLocalMail} from '../lib/server/phase4/communications';
import {requestPrivacy,verifyPrivacy,listPrivacyRequests,retentionDetail,closePrivacyRequest,mutateRetention,purgeUnverified} from '../lib/server/phase4/retention';
import {retentionHooks,runCommunicationLocal,validateScheduledForward} from '../lib/server/phase4/runtime';
const pool=getPool();after(()=>pool.end());
const past=new Date('2001-01-01T00:00:00Z');const fake='phase4-c-fixture@example.invalid';
function input(key:string,purpose:'booking_reminder'|'booking_status'='booking_status'){return {key,purpose,recipient:fake,locale:'en' as const,subject:'Synthetic test fixture',text:'No external email. Test only.',recordId:randomUUID(),recordVersion:1,dueAt:past};}
test('Phase4 C dedup, lease concurrency, stale reminder, uncertainty reconciliation, definite failure bounded retry',async()=>{
 const v=input(randomUUID());const a=await withTransaction(tx=>enqueueCommunication(tx,v)),b=await withTransaction(tx=>enqueueCommunication(tx,v));assert.deepEqual(a,b);
 await assert.rejects(withTransaction(tx=>enqueueCommunication(tx,{...v,text:'Different body'})));
 const raw=(await pool.query('SELECT payload_cipher,dedup_key FROM portfolio.communication_outbox WHERE id=$1',[a.id])).rows[0];assert.ok(!raw.payload_cipher.includes(fake));assert.notEqual(raw.dedup_key,v.key);
 let calls=0;await Promise.all([drainCommunications({limit:1,check:async()=>true,sender:async(_p,id)=>{assert.equal(id,a.id);calls++;return {state:'accepted',mode:'local'}}}),drainCommunications({limit:0,check:async()=>true,sender:async()=>{throw Error('not called')}})]);assert.equal(calls,1);assert.equal((await withTransaction(tx=>readCommunicationState(tx,a.id))).state,'accepted');
 const stale=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID(),'booking_reminder')));
 await drainCommunications({limit:1,check:async()=>false,sender:async()=>{throw Error('must not send stale')}});
 const staleRow=(await pool.query('SELECT state,disposition FROM portfolio.communication_outbox WHERE id=$1',[stale.id])).rows[0];assert.deepEqual(staleRow,{state:'failed',disposition:'stale'});
 const unknown=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID())));await drainCommunications({limit:1,check:async()=>true,sender:async()=>({state:'unknown',mode:'gmail'})});
 const unknownRow=(await pool.query('SELECT version,state FROM portfolio.communication_outbox WHERE id=$1',[unknown.id])).rows[0];assert.equal(unknownRow.state,'unknown');
 await assert.rejects(withTransaction(tx=>reviewCommunication(tx,{id:unknown.id,version:unknownRow.version,action:'retry'},async()=>true)));
 await withTransaction(tx=>reviewCommunication(tx,{id:unknown.id,version:unknownRow.version,action:'reconcile-accepted'},async()=>true));assert.equal((await withTransaction(tx=>readCommunicationState(tx,unknown.id))).state,'accepted');
 const definite=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID())));
 await drainCommunications({limit:1,check:async()=>true,sender:async()=>({state:'failed',mode:'gmail',retryable:true})});assert.equal((await withTransaction(tx=>readCommunicationState(tx,definite.id))).state,'queued');
 await pool.query("UPDATE portfolio.communication_outbox SET due_at=$2 WHERE id=$1",[definite.id,past]);
 await drainCommunications({limit:1,check:async()=>true,sender:async()=>({state:'failed',mode:'gmail',retryable:true})});
 await pool.query("UPDATE portfolio.communication_outbox SET due_at=$2 WHERE id=$1",[definite.id,past]);
 await drainCommunications({limit:1,check:async()=>true,sender:async()=>({state:'failed',mode:'gmail',retryable:true})});
 const f=(await pool.query('SELECT attempts,state FROM portfolio.communication_outbox WHERE id=$1',[definite.id])).rows[0];assert.deepEqual(f,{attempts:3,state:'failed'});
});
// Earlier independent integration suites intentionally leave queued synthetic
// booking/contact events in this shared test DB. The actual worker processes
// bounded batches (25); keep running it until this exact privacy event reaches
// its terminal state, then assert provider-local acceptance and receipt bytes.
async function drainPrivacy(id:string){
 for(let cycle=0;cycle<12;cycle++){
  const out=(await pool.query("SELECT id,state,disposition FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose='privacy_verify'",[id])).rows[0];
  assert.ok(out,'Privacy verification event exists');
  if(out.state!=='queued')return out;
  await runCommunicationLocal(false);
 }
 const out=(await pool.query("SELECT id,state,disposition FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose='privacy_verify'",[id])).rows[0];
 assert.notEqual(out.state,'queued','Target local verification must finish within bounded worker cycles');
 return out;
}
test('Phase4 C real local sink verification, no replay, individual retention extension and tombstone',async()=>{
 await requestPrivacy({email:fake,locale:'en',kind:'access',details:'Synthetic private test'});
 const req=(await pool.query("SELECT id,token_digest FROM portfolio.privacy_requests ORDER BY created_at DESC LIMIT 1")).rows[0];assert.ok(req.token_digest);assert.equal((await listPrivacyRequests()).items.some(v=>v.id===req.id),false);
 const out=await drainPrivacy(req.id);
 assert.equal(out.state,'accepted');assert.equal(out.disposition,'local');const file=path.join(process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!,out.id+'.json');const receipt=JSON.parse(await readFile(file,'utf8'));assert.equal(receipt.mode,'local');const token=receipt.text.match(/#token=([A-Za-z0-9_-]{43})/)[1];assert.notEqual(req.token_digest,token);
 await verifyPrivacy(token);await assert.rejects(verifyPrivacy(token));const list=await listPrivacyRequests();const request=list.items.find(r=>r.id===req.id)!;assert.equal('email' in request,false);assert.equal('details' in request,false);assert.equal((await retentionDetail(req.id)).request?.email,fake);
 await withTransaction(tx=>closePrivacyRequest(tx,req.id,request.version));const record=(await retentionDetail(req.id)).record!;assert.equal(record.eligible,false);
 await assert.rejects(withTransaction(tx=>mutateRetention(tx,{id:req.id,kind:'privacy_request',version:record.version,action:'purge'},retentionHooks)));
 // Isolated fixture only: age closure by 13 months.
 await pool.query("UPDATE portfolio.privacy_requests SET closed_at=now()-interval '13 months' WHERE id=$1",[req.id]);
 const due=(await retentionDetail(req.id)).record!;assert.equal(due.eligible,true);
 await withTransaction(tx=>mutateRetention(tx,{id:req.id,kind:'privacy_request',version:due.version,action:'extend',days:30,reason:'Active synthetic work'},retentionHooks));
 const extended=(await retentionDetail(req.id)).record!;assert.ok(extended.extension);assert.equal(extended.eligible,false);
 await assert.rejects(withTransaction(tx=>mutateRetention(tx,{id:req.id,kind:'privacy_request',version:extended.version,action:'purge'},retentionHooks)));
 const secondEmail='phase4-c-delete@example.invalid';await requestPrivacy({email:secondEmail,locale:'fa',kind:'delete',details:'synthetic'});
 const p=(await pool.query("SELECT id FROM portfolio.privacy_requests WHERE state='unverified' ORDER BY created_at DESC LIMIT 1")).rows[0];
 const mail=await drainPrivacy(p.id);assert.equal(mail.state,'accepted');assert.equal(mail.disposition,'local');
 const pFile=path.join(process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!,mail.id+'.json');const pToken=JSON.parse(await readFile(pFile,'utf8')).text.match(/#token=([A-Za-z0-9_-]{43})/)[1];await verifyPrivacy(pToken);
 const ver=(await retentionDetail(p.id)).request!.version;await withTransaction(tx=>closePrivacyRequest(tx,p.id,ver));await pool.query("UPDATE portfolio.privacy_requests SET closed_at=now()-interval '13 months' WHERE id=$1",[p.id]);
 const target=(await retentionDetail(p.id)).record!;await withTransaction(tx=>mutateRetention(tx,{id:p.id,kind:'privacy_request',version:target.version,action:'purge'},retentionHooks));
 const saved=(await pool.query('SELECT private_cipher,token_digest,email_digest FROM portfolio.privacy_requests WHERE id=$1',[p.id])).rows[0];assert.equal(saved.private_cipher,null);assert.equal(saved.token_digest,null);assert.equal(saved.email_digest,'0'.repeat(64));
 assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.retention_ledger WHERE record_id=$1 AND action='purge'",[p.id])).rows[0].n,1);
 await pruneScrubbedLocalMail();await assert.rejects(readFile(pFile,'utf8'));await assert.rejects(retentionDetail(p.id));
 await requestPrivacy({email:'phase4-c-expired@example.invalid',locale:'en',kind:'correction',details:''});const unverified=(await pool.query("SELECT id FROM portfolio.privacy_requests WHERE state='unverified' ORDER BY created_at DESC LIMIT 1")).rows[0];await pool.query("UPDATE portfolio.privacy_requests SET created_at=now()-interval '25 hours' WHERE id=$1",[unverified.id]);await withTransaction(tx=>purgeUnverified(tx,retentionHooks));assert.equal((await pool.query("SELECT state FROM portfolio.privacy_requests WHERE id=$1",[unverified.id])).rows[0].state,'expired');
});
test('Phase4 C scheduled forward fails closed unless exact approved dev slot and signature',()=>{
 const keys=['PORTFOLIO_RUNTIME_ENV','PORTFOLIO_NEON_JOBS_DEV_APPROVED','PORTFOLIO_HOSTED_DEV_APPROVED','PORTFOLIO_NEON_JOB_SECRET'] as const;const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));const date='2026-12-29T12:07:00.000Z',id='synthetic-test',secret='x'.repeat(48),body={scheduledAt:date,invocationId:id};const sig=createHmac('sha256',secret).update(date+'\n'+id).digest('hex');
 const request=new Request('https://dev.example.invalid/api/internal/communications/schedule',{method:'POST',headers:{'x-portfolio-job-signature':sig}});
 assert.throws(()=>validateScheduledForward(request,body,+new Date(date)));
 try{process.env.PORTFOLIO_RUNTIME_ENV='development';process.env.PORTFOLIO_NEON_JOBS_DEV_APPROVED='true';process.env.PORTFOLIO_HOSTED_DEV_APPROVED='true';process.env.PORTFOLIO_NEON_JOB_SECRET=secret;assert.equal(validateScheduledForward(request,body,+new Date(date)).toISOString(),date);assert.throws(()=>validateScheduledForward(new Request(request.url),body,+new Date(date)));assert.throws(()=>validateScheduledForward(request,body,+new Date(date)+60*60*1000));}finally{for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}}
});

test('Phase4 C maintenance preserves the existing owner-auth private local mail sink',async()=>{
 const id=randomUUID(),payload={recipient:'synthetic-owner@test.invalid',purpose:'password_reset',link:'http://localhost:3000/admin/reset-password#token=synthetic-fixture'};
 await pool.query("INSERT INTO portfolio.email_outbox(id,purpose,payload_cipher) VALUES($1,$2,$3)",[id,payload.purpose,encrypt('outbox:'+id,JSON.stringify(payload))]);
 await runCommunicationLocal(true);
 assert.deepEqual(JSON.parse(await readFile(path.join(process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!,id+'.json'),'utf8')),payload);
 assert.equal((await pool.query('SELECT state FROM portfolio.email_outbox WHERE id=$1',[id])).rows[0].state,'accepted');
});

test('Booking fast delivery claims only its own event and never resends accepted or unknown mail',async()=>{
 const a=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID())));
 const b=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID())));
 const sent:string[]=[];
 const sender=async(_p:unknown,id:string)=>{sent.push(id);return {state:'accepted' as const,mode:'local' as const}};
 await Promise.all([
  drainCommunications({onlyId:b.id,limit:1,check:async()=>true,sender}),
  drainCommunications({onlyId:b.id,limit:1,check:async()=>true,sender})
 ]);
 assert.deepEqual(sent,[b.id]);
 assert.equal((await withTransaction(tx=>readCommunicationState(tx,a.id))).state,'queued');
 assert.equal((await withTransaction(tx=>readCommunicationState(tx,b.id))).state,'accepted');
 const uncertain=await withTransaction(tx=>enqueueCommunication(tx,input(randomUUID())));
 let calls=0;
 const unknown=async()=>{calls++;return {state:'unknown' as const,mode:'gmail' as const}};
 await drainCommunications({onlyId:uncertain.id,limit:1,check:async()=>true,sender:unknown});
 await drainCommunications({onlyId:uncertain.id,limit:1,check:async()=>true,sender:unknown});
 assert.equal(calls,1);
 await assert.rejects(drainCommunications({onlyId:'not-a-uuid',sender}));
});
