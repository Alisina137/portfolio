import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {withTransaction,checkDatabase} from '../db';
import {AppError} from '../http';
import {digest,encrypt,decrypt,randomToken} from '../auth/crypto';
import {runtimeEnvironment} from '../config';
import {ownerFromHeaders,requireFreshOwner,type OwnerSession} from '../owner-auth';
import {exportIntentSchema,exportFields,filtersSchema,type ExportIntent,type SafeIntent,type ExportReview,type ExportSummary,type ExportFilters} from '@/lib/shared/phase5/exports';
import {detailsSchema} from '@/lib/shared/phase4/consultations';
const invalid=()=>new AppError('INVALID_INPUT','exports.invalid');
const changed=()=>new AppError('CONFLICT','exports.changed');
const missing=()=>new AppError('NOT_FOUND','exports.notFound');
const expired=()=>new AppError('EXPIRED','exports.expired');
const scopeKey=(owner:OwnerSession)=>digest('export-session',owner.sessionScope);
const purposeKey=(id:string)=>runtimeEnvironment()+':export-purpose:'+id;
const artifactKey=(id:string)=>runtimeEnvironment()+':export-artifact:'+id;
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
type Row={id:string;owner_id:string;review_id:string;intent:SafeIntent;purpose_cipher:string|null;snapshot_digest:string;record_ids:string[];row_count:number;state:ExportSummary['state'];version:number;artifact_cipher:string|null;artifact_hash:string|null;byte_size:number|null;safe_code:string|null;created_at:Date;expires_at:Date;downloaded_at:Date|null};
type Review={id:string;owner_id:string;session_digest:string;intent:SafeIntent;purpose_cipher:string|null;snapshot_digest:string;expires_at:Date;consumed_at:Date|null};
type Snapshot={hash:string;payload:string;ids:string[];count:number};
function asIso(v:Date){return v.toISOString()}
function summarize(r:Row):ExportSummary{return {id:r.id,intent:r.intent,count:r.row_count,state:r.state,version:r.version,createdAt:asIso(r.created_at),expiresAt:asIso(r.expires_at),downloadedAt:r.downloaded_at?asIso(r.downloaded_at):null,hash:r.artifact_hash,bytes:r.byte_size,reason:r.safe_code};}
function normalize(input:unknown):ExportIntent{const result=exportIntentSchema.safeParse(input);if(!result.success)throw new AppError('INVALID_INPUT','exports.invalid',{fieldErrors:Object.fromEntries(result.error.issues.map(v=>[v.path.join('.')||'form',v.message]))});const v=result.data;return {...v,fields:exportFields[v.scope].filter(k=>v.fields.includes(k))};}
const safe=(v:ExportIntent):SafeIntent=>({scope:v.scope,from:v.from,to:v.to,fields:v.fields});
function projectFields(row:Record<string,unknown>,fields:string[]){return Object.fromEntries(fields.map(k=>[k,row[k]??null]));}
/** Strict single-statement read per scope; published projections only, private domains independently selected.
 * The review hash covers actual selected data, source versions, filters, and documented purpose. */
async function snapshot(tx:PoolClient,intent:SafeIntent,purpose:string):Promise<Snapshot>{
 const values=[intent.from,intent.to],period=(alias:string,field:string)=>`${alias}.${field} >= $1::date::timestamp AT TIME ZONE 'UTC' AND ${alias}.${field}<($2::date+1)::timestamp AT TIME ZONE 'UTC'`;
 let rows:Record<string,unknown>[]=[],versions:unknown[]=[],ids:string[]=[];
 if(intent.scope==='content'){
  const result=await tx.query(`SELECT * FROM (
   SELECT 'profile'::text kind,p.locale,p.published_at,p.profile content,p.generation::text version,p.locale identity FROM portfolio.public_snapshots p WHERE p.profile IS NOT NULL AND ${period('p','published_at')}
   UNION ALL SELECT s.kind,s.locale,s.published_at,s.projection,s.generation::text,s.kind||':'||s.locale FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.projection IS NOT NULL AND r.state='published' AND r.published_revision_id IS NOT NULL AND ${period('s','published_at')}
   UNION ALL SELECT 'project',p.locale,p.published_at,p.projection,p.generation::text,p.project_id::text||':'||p.locale FROM portfolio.project_public_snapshots p JOIN portfolio.project_records r ON r.id=p.project_id WHERE p.projection IS NOT NULL AND r.state='published' AND r.published_revision_id IS NOT NULL AND ${period('p','published_at')}
  ) s ORDER BY identity LIMIT 501`,values);
  for(const r of result.rows){rows.push({kind:r.kind,locale:r.locale,publishedAt:asIso(r.published_at),content:r.content});versions.push([r.identity,r.version]);}
 }else if(intent.scope==='consultations'){
  const result=await tx.query(`SELECT c.id,c.version,c.private_cipher,c.state,c.verified_at,c.start_at,c.end_at,c.mode FROM portfolio.consultations c
    WHERE c.verified_at IS NOT NULL AND c.state<>'purged' AND c.private_cipher IS NOT NULL AND ${period('c','verified_at')}
    AND NOT EXISTS(SELECT 1 FROM portfolio.retention_ledger l WHERE l.record_kind='consultation' AND l.record_id=c.id AND l.action IN ('purge','expired_unverified')) ORDER BY c.id LIMIT 501`,values);
  for(const r of result.rows){const data=detailsSchema.parse(JSON.parse(decrypt(runtimeEnvironment()+':consultation:'+r.id+':details',r.private_cipher)));rows.push({reference:r.id,status:r.state,receivedAt:asIso(r.verified_at),appointment:{start:asIso(r.start_at),end:asIso(r.end_at),mode:r.mode},name:data.name,email:data.email,phone:data.phone,company:data.company,purpose:data.purpose,budget:data.budget,timeline:data.timeline});ids.push(r.id);versions.push([r.id,r.version]);}
 }else if(intent.scope==='contacts'){
  const result=await tx.query(`SELECT c.id,c.version,c.payload_cipher,c.state,c.verified_at FROM portfolio.contact_submissions c WHERE c.verified_at IS NOT NULL AND ${period('c','verified_at')}
    AND NOT EXISTS(SELECT 1 FROM portfolio.retention_ledger l WHERE l.record_kind='contact' AND l.record_id=c.id AND l.action IN ('purge','expired_unverified')) ORDER BY c.id LIMIT 501`,values);
  for(const r of result.rows){const data=JSON.parse(decrypt('contacts:'+r.id,r.payload_cipher));rows.push({reference:r.id,status:r.state,receivedAt:asIso(r.verified_at),name:data.name,email:data.email,subject:data.subject,message:data.message});ids.push(r.id);versions.push([r.id,r.version]);}
 }else{
  const result=await tx.query(`SELECT p.id,p.version,p.private_cipher,p.state,p.request_kind,p.verified_at FROM portfolio.privacy_requests p WHERE p.verified_at IS NOT NULL AND p.state IN ('verified','closed') AND p.private_cipher IS NOT NULL AND ${period('p','verified_at')}
    AND NOT EXISTS(SELECT 1 FROM portfolio.retention_ledger l WHERE l.record_kind='privacy_request' AND l.record_id=p.id AND l.action IN ('purge','expired_unverified')) ORDER BY p.id LIMIT 501`,values);
  for(const r of result.rows){const data=JSON.parse(decrypt('privacy:'+r.id,r.private_cipher));rows.push({reference:r.id,status:r.state,receivedAt:asIso(r.verified_at),kind:r.request_kind,email:data.email,details:data.details});ids.push(r.id);versions.push([r.id,r.version]);}
 }
 if(rows.length===0)throw new AppError('INVALID_INPUT','exports.emptyScope');
 if(rows.length>500)throw new AppError('PAYLOAD_TOO_LARGE','exports.narrowScope');
 const selected=rows.map(r=>projectFields(r,intent.fields));const payload=canonical({schema:1,scope:intent.scope,dateBasis:'UTC inclusive dates (publication/verification)',from:intent.from,to:intent.to,fields:intent.fields,records:selected});
 if(Buffer.byteLength(payload)>5242880)throw new AppError('PAYLOAD_TOO_LARGE','exports.narrowScope');
 return {payload,ids,count:rows.length,hash:digest('export-snapshot',canonical({intent,purpose,versions,payload}))};
}
async function log(tx:PoolClient,actor:'owner'|'service',action:string,id:string,result='success'){await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES($1,$2,$3,$4,$5)",[actor,'export.'+action,id,result,randomUUID()]);}
/** Runtime maintenance is also invoked before every export operation. Never leave an expired blob eligible. */
export async function pruneExports(tx:PoolClient){
 // Max active artifact lifetime 15 minutes, minimal job metadata 12 months.
 await tx.query("UPDATE portfolio.export_jobs SET state='expired',artifact_cipher=NULL,purpose_cipher=NULL,record_ids='{}',safe_code='expired',version=version+1 WHERE expires_at<=now() AND state IN ('queued','ready','unknown')");
 await tx.query("DELETE FROM portfolio.export_download_receipts WHERE expires_at<=now() OR consumed_at IS NOT NULL OR job_id IN (SELECT id FROM portfolio.export_jobs WHERE state<>'ready')");
 await tx.query("DELETE FROM portfolio.export_reviews WHERE expires_at<=now() OR consumed_at IS NOT NULL");
 await tx.query("DELETE FROM portfolio.export_jobs WHERE created_at<now()-interval '12 months' AND state IN ('expired','failed')");
}
export async function previewExport(request:Request,value:unknown):Promise<ExportReview>{
 const v=normalize(value),intent=safe(v);await checkDatabase();return withTransaction(async tx=>{
  const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);
  const counter=(await tx.query("SELECT count(*)::int n FROM portfolio.export_reviews WHERE owner_id=$1",[owner.userId])).rows[0].n;if(counter>=8)throw new AppError('RATE_LIMITED','exports.tooManyReviews',{retryAfter:60});
  const s=await snapshot(tx,intent,v.purpose),id=randomUUID();
  const expiry=(await tx.query("INSERT INTO portfolio.export_reviews(id,owner_id,session_digest,intent,purpose_cipher,snapshot_digest) VALUES($1,$2,$3,$4,$5,$6) RETURNING expires_at",[id,owner.userId,scopeKey(owner),JSON.stringify(intent),v.scope==='content'?null:encrypt(purposeKey(id),v.purpose),s.hash])).rows[0].expires_at;
  return {reviewId:id,intent,count:s.count,expiresAt:asIso(expiry),scope:'export.create:'+id+':'+s.hash};
 });
}
export async function requestExport(request:Request,id:string,proof:string){
 await checkDatabase();return withTransaction(async tx=>{
  const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);
  const r=(await tx.query<Review>('SELECT * FROM portfolio.export_reviews WHERE id=$1 AND owner_id=$2 AND session_digest=$3 FOR UPDATE',[id,owner.userId,scopeKey(owner)])).rows[0];
  if(!r||r.consumed_at||r.expires_at<=new Date())throw expired();
  const validated=await requireFreshOwner(request,'export.create:'+id+':'+r.snapshot_digest,proof,tx);
  if(validated.sessionId!==owner.sessionId)throw missing();
  const purpose=r.purpose_cipher?decrypt(purposeKey(id),r.purpose_cipher):'',s=await snapshot(tx,r.intent,purpose);
  if(s.hash!==r.snapshot_digest)throw changed();
  const active=(await tx.query("SELECT count(*)::int n FROM portfolio.export_jobs WHERE owner_id=$1 AND state IN ('queued','ready','unknown')",[owner.userId])).rows[0].n;if(active>=3)throw new AppError('RATE_LIMITED','exports.tooManyActive',{retryAfter:60});
  const jobId=randomUUID();
  const out=(await tx.query<Row>('INSERT INTO portfolio.export_jobs(id,owner_id,review_id,intent,purpose_cipher,snapshot_digest,record_ids,row_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[jobId,owner.userId,id,JSON.stringify(r.intent),purpose?encrypt(purposeKey(jobId),purpose):null,s.hash,s.ids,s.count])).rows[0];
  await tx.query('UPDATE portfolio.export_reviews SET consumed_at=now(),purpose_cipher=NULL WHERE id=$1',[id]);await log(tx,'owner','requested',jobId);
  return summarize(out);
 });
}
export async function listExports(request:Request,input:unknown){const parse=filtersSchema.safeParse(input);if(!parse.success)throw invalid();const f:ExportFilters=parse.data;await checkDatabase();return withTransaction(async tx=>{const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);const r=await tx.query<Row>(`SELECT * FROM portfolio.export_jobs WHERE owner_id=$1 AND ($2='all' OR intent->>'scope'=$2) AND ($3='all' OR state=$3) AND created_at>=now()-($4::int*interval '1 day') ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $5`,[owner.userId,f.scope,f.status,f.days,f.page*20]);return {items:r.rows.slice(0,20).map(summarize),hasNext:r.rows.length>20};});}
export async function exportDetail(request:Request,id:string){await checkDatabase();return withTransaction(async tx=>{const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);const r=(await tx.query<Row>('SELECT * FROM portfolio.export_jobs WHERE id=$1 AND owner_id=$2',[id,owner.userId])).rows[0];if(!r)throw missing();return summarize(r);});}
async function generate(tx:PoolClient,job:Row,actor:'owner'|'service'){
 await tx.query('SAVEPOINT export_generate');try{
  const purpose=job.purpose_cipher?decrypt(purposeKey(job.id),job.purpose_cipher):'',s=await snapshot(tx,job.intent,purpose);if(s.hash!==job.snapshot_digest)throw changed();
  const hash=createHash('sha256').update(s.payload).digest('hex');
  const r=(await tx.query<Row>("UPDATE portfolio.export_jobs SET state='ready',artifact_cipher=$2,artifact_hash=$3,byte_size=$4,version=version+1 WHERE id=$1 RETURNING *",[job.id,encrypt(artifactKey(job.id),s.payload),hash,Buffer.byteLength(s.payload)])).rows[0];
  await log(tx,actor,'generated',job.id);await tx.query('RELEASE SAVEPOINT export_generate');return summarize(r);
 }catch(e){await tx.query('ROLLBACK TO SAVEPOINT export_generate');await tx.query('RELEASE SAVEPOINT export_generate');const code=e instanceof AppError&&['CONFLICT','INVALID_INPUT','PAYLOAD_TOO_LARGE'].includes(e.code)?'scope_changed':'generation_failed';const r=(await tx.query<Row>("UPDATE portfolio.export_jobs SET state='failed',artifact_cipher=NULL,purpose_cipher=NULL,record_ids='{}',safe_code=$2,version=version+1 WHERE id=$1 RETURNING *",[job.id,code])).rows[0];await log(tx,actor,'generation_failed',job.id,code);return summarize(r);}
}
/** Worker-only age-bound audit retention capability. No owner route, cutoff or row input. */
export async function pruneAuditRetention(tx:PoolClient){
 const row=(await tx.query<{alerts_removed:number;events_removed:number}>('SELECT * FROM portfolio.prune_minimized_audit()')).rows[0];
 if(row.alerts_removed||row.events_removed)await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,result_code,correlation_id) VALUES('service','audit.retention_pruned','completed',$1)",[randomUUID()]);
 return {alertsRemoved:row.alerts_removed,eventsRemoved:row.events_removed};
}
/** One transaction per job, no external side effects or ambiguous retry. */
export async function processExport(request:Request,id:string){await checkDatabase();return withTransaction(async tx=>{const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);const r=(await tx.query<Row>('SELECT * FROM portfolio.export_jobs WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,owner.userId])).rows[0];if(!r)throw missing();if(r.state!=='queued')return summarize(r);return generate(tx,r,'owner');});}
export async function processQueuedExports(limit=3){await checkDatabase();return withTransaction(async tx=>{await pruneExports(tx);await pruneAuditRetention(tx);const rows=(await tx.query<Row>("SELECT * FROM portfolio.export_jobs WHERE state='queued' AND expires_at>now() ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED",[Math.min(3,Math.max(1,limit))])).rows;for(const r of rows)await generate(tx,r,'service');return rows.length;});}
async function invalidate(tx:PoolClient,r:Row,reason:'scope_changed'|'integrity_failed'){
 await tx.query("UPDATE portfolio.export_jobs SET state='failed',artifact_cipher=NULL,purpose_cipher=NULL,record_ids='{}',safe_code=$2,version=version+1 WHERE id=$1",[r.id,reason]);await tx.query("DELETE FROM portfolio.export_download_receipts WHERE job_id=$1",[r.id]);await log(tx,'owner','download_denied',r.id,reason);
}
export async function issueExportGrant(request:Request,id:string,version:number,proof:string){
 await checkDatabase();const result=await withTransaction(async tx=>{
  const owner=await requireFreshOwner(request,'export.download:'+id+':'+version,proof,tx);await pruneExports(tx);
  const r=(await tx.query<Row>('SELECT * FROM portfolio.export_jobs WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,owner.userId])).rows[0];if(!r)throw missing();if(r.state!=='ready'||r.version!==version)throw expired();
  // Avoid granting any artifact whose original selected scope no longer exists.
  try{const purpose=r.purpose_cipher?decrypt(purposeKey(id),r.purpose_cipher):'';if((await snapshot(tx,r.intent,purpose)).hash!==r.snapshot_digest)throw changed();}catch{await invalidate(tx,r,'scope_changed');return null;}
  const token=randomToken();await tx.query('DELETE FROM portfolio.export_download_receipts WHERE job_id=$1',[id]);const row=(await tx.query("INSERT INTO portfolio.export_download_receipts(digest,job_id,owner_id,session_digest,exact_version,expires_at) VALUES($1,$2,$3,$4,$5,least($6,now()+interval '60 seconds')) RETURNING expires_at",[digest('export-download',token),id,owner.userId,scopeKey(owner),version,r.expires_at])).rows[0];
  return {receipt:token,expiresAt:asIso(row.expires_at)};
 });if(!result)throw changed();return result;
}
export async function consumeExport(request:Request,id:string,receipt:string){
 await checkDatabase();const result=await withTransaction(async tx=>{
  const owner=await ownerFromHeaders(request.headers,tx,true);await pruneExports(tx);
  const r=(await tx.query<Row>('SELECT * FROM portfolio.export_jobs WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,owner.userId])).rows[0];if(!r)throw missing();if(r.state!=='ready'||!r.artifact_cipher||!r.artifact_hash)throw expired();
  const grant=await tx.query("UPDATE portfolio.export_download_receipts SET consumed_at=now() WHERE digest=$1 AND job_id=$2 AND owner_id=$3 AND session_digest=$4 AND exact_version=$5 AND expires_at>now() AND consumed_at IS NULL RETURNING digest",[digest('export-download',receipt),id,owner.userId,scopeKey(owner),r.version]);if(!grant.rowCount)throw expired();
  try{const purpose=r.purpose_cipher?decrypt(purposeKey(id),r.purpose_cipher):'';if((await snapshot(tx,r.intent,purpose)).hash!==r.snapshot_digest)throw changed();}catch{await invalidate(tx,r,'scope_changed');return null;}
  let payload:string;try{payload=decrypt(artifactKey(id),r.artifact_cipher);if(createHash('sha256').update(payload).digest('hex')!==r.artifact_hash||Buffer.byteLength(payload)!==r.byte_size)throw changed();}catch{await invalidate(tx,r,'integrity_failed');return null;}
  await tx.query("UPDATE portfolio.export_jobs SET state='expired',artifact_cipher=NULL,purpose_cipher=NULL,record_ids='{}',safe_code='downloaded',downloaded_at=now(),version=version+1 WHERE id=$1",[id]);
  await tx.query('DELETE FROM portfolio.export_download_receipts WHERE job_id=$1',[id]);await log(tx,'owner','downloaded',id);
  return {payload,hash:r.artifact_hash,filename:'portfolio-'+r.intent.scope+'-'+id.slice(0,8)+'.json'};
 });if(!result)throw changed();return result;
}
