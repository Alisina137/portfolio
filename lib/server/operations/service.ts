import 'server-only';
import {sectionOwnerPath,type SectionKind} from '@/lib/shared/phase2/sections';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {getPool,checkDatabase,withTransaction} from '../db';
import {AppError} from '../http';
import {runtimeEnvironment} from '../config';
import {storage} from '../editorial/storage';
import {communicationMode} from '../phase4/communications';
import {checkBackupHealth} from '../phase5/backup';
import {providerNames,type ProviderName,type ProviderState,type Observation,type OpsAlert,type HealthSummary,type AuditEvent,type Dashboard,type PageResult,alertFilterSchema,auditFilterSchema} from '@/lib/shared/operations';
import {z} from 'zod';
type Check={provider:ProviderName;state:ProviderState;code:string};
type HealthRow={provider:ProviderName;state:ProviderState;safe_code:string;observed_at:Date;last_success_at:Date|null};
const asDate=(v:Date|null)=>v?.toISOString()??null;
const staleLimit=5*60*1000;
const observation=(row:HealthRow):Observation=>({provider:row.provider,state:row.state,code:row.safe_code,observedAt:asDate(row.observed_at),lastSuccessAt:asDate(row.last_success_at),stale:Date.now()-row.observed_at.getTime()>staleLimit});
export async function observations():Promise<Observation[]>{
 await checkDatabase();const rows=(await getPool().query<HealthRow>('SELECT * FROM portfolio.health_observations')).rows;
 return providerNames.map(provider=>{const row=rows.find(x=>x.provider===provider);return row?observation(row):{provider,state:'unknown',code:'not_checked',observedAt:null,lastSuccessAt:null,stale:true}});
}
const significantActions=['auth.password_change','auth.password_reset','auth.factor_change','auth.codes_rotate','auth.email_change','auth.recovery','auth.emergency_recovery','auth.session_revoke'];
export async function syncSecurityAlerts(tx:PoolClient){
 await tx.query(`INSERT INTO portfolio.operational_alerts(category,source_key,safe_code,source_event_id,created_at,last_seen_at)
 SELECT 'security','security:'||event_id::text,'security_event',event_id,occurred_at,occurred_at FROM portfolio.audit_events
 WHERE action=ANY($1::text[]) AND result_code IN ('completed','confirmed','revoked') AND occurred_at>now()-interval '365 days'
 ON CONFLICT DO NOTHING`,[significantActions]);
}
export async function persistHealth(checks:Check[]){
 await withTransaction(async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(85984114)');
  for(const c of checks){
   await tx.query(`INSERT INTO portfolio.health_observations(provider,state,safe_code,observed_at,last_success_at) VALUES($1,$2,$3,now(),CASE WHEN $2='healthy' OR ($1='backup' AND $2='local_only') THEN now() ELSE NULL END)
    ON CONFLICT(provider) DO UPDATE SET state=EXCLUDED.state,safe_code=EXCLUDED.safe_code,observed_at=now(),last_success_at=CASE WHEN EXCLUDED.state='healthy' OR (EXCLUDED.provider='backup' AND EXCLUDED.state='local_only') THEN now() ELSE portfolio.health_observations.last_success_at END`,[c.provider,c.state,c.code]);
   if(c.provider!=='local_ai'&&['unavailable','degraded'].includes(c.state)){
    await tx.query(`INSERT INTO portfolio.operational_alerts(category,source_key,provider,safe_code) VALUES('integration','provider:'||$1,$1,$2)
     ON CONFLICT(source_key) WHERE state<>'resolved' DO UPDATE SET safe_code=EXCLUDED.safe_code,last_seen_at=now(),version=portfolio.operational_alerts.version+1
     WHERE portfolio.operational_alerts.safe_code<>EXCLUDED.safe_code OR portfolio.operational_alerts.last_seen_at<now()-interval '5 minutes'`,[c.provider,c.code]);
   }
  }
  await syncSecurityAlerts(tx);
 });
}
async function outboxCounts(){
 const rows=(await getPool().query<{queued:number;accepted:number;gmail:number;failed:number}>(`SELECT
  ((SELECT count(*) FROM portfolio.email_outbox WHERE state='queued')+(SELECT count(*) FROM portfolio.communication_outbox WHERE state='queued'))::int queued,
  ((SELECT count(*) FROM portfolio.email_outbox WHERE state='accepted' AND NOT $1::boolean)+(SELECT count(*) FROM portfolio.communication_outbox WHERE state='accepted' AND disposition='local'))::int accepted,
  ((SELECT count(*) FROM portfolio.email_outbox WHERE state='accepted' AND $1::boolean)+(SELECT count(*) FROM portfolio.communication_outbox WHERE state='accepted' AND disposition='gmail'))::int gmail,
  ((SELECT count(*) FROM portfolio.email_outbox WHERE state IN ('failed','unknown'))+(SELECT count(*) FROM portfolio.communication_outbox WHERE state='unknown' OR (state='failed' AND disposition='provider_failed')))::int failed`,[runtimeEnvironment()==='production'])).rows[0];
 return rows;
}
async function checkLocalAI():Promise<Check>{
 const provider='local_ai';
 if(runtimeEnvironment()==='production'||process.env.PORTFOLIO_OLLAMA_ENABLED!=='true')return {provider,state:'disabled',code:'local_ai_disabled'};
 const model=process.env.PORTFOLIO_OLLAMA_MODEL;
 if(!model||!/^[a-zA-Z0-9_.:/-]{1,100}$/.test(model))return {provider,state:'unknown',code:'local_ai_model_missing'};
 try{
  const r=await fetch('http://127.0.0.1:11434/api/tags',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(2500)});
  if(!r.ok||!r.body)throw new Error();
  const reader=r.body.getReader();let n=0;const chunks:Uint8Array[]=[];
  try{for(;;){const part=await reader.read();if(part.done)break;n+=part.value.byteLength;if(n>65536){await reader.cancel();throw new Error()}chunks.push(part.value)}}finally{reader.releaseLock()}
  const parsed=JSON.parse(Buffer.concat(chunks,n).toString('utf8'));
  if(!Array.isArray(parsed.models)||!parsed.models.some((m:{name?:string;model?:string})=>m?.name===model||m?.model===model))return {provider,state:'unknown',code:'local_ai_model_missing'};
  return {provider,state:'healthy',code:'local_ai_model_available'};
 }catch{return {provider,state:'unavailable',code:'local_ai_unavailable'}}
}
let pending:Promise<HealthSummary>|null=null;
async function observedSummary():Promise<HealthSummary>{
 const rows=await observations();let counts:Awaited<ReturnType<typeof outboxCounts>>|null=null;try{counts=await outboxCounts()}catch{}
 return {observations:rows,queuedEmail:counts?.queued??null,localAcceptedEmail:counts?.accepted??null,gmailAcceptedEmail:counts?.gmail??null,failedEmail:counts?.failed??null,checkedAt:rows.map(r=>r.observedAt).filter((v):v is string=>!!v).sort().at(-1)??null};
}
export async function refreshHealth(force=false):Promise<HealthSummary>{
 await checkDatabase();
 const previous=await observations();
 if(previous.every(r=>r.observedAt&&Date.now()-new Date(r.observedAt).getTime()<30000))return observedSummary();
 if(!force&&previous.every(r=>r.observedAt&&!r.stale))return observedSummary();
 if(pending)return pending;
 pending=(async()=>{
  const checks:Check[]=[{provider:'database',state:'healthy',code:'database_verified'}];
  const storageCheck=(async():Promise<Check>=>{try{const result=await storage().probe();return {provider:'media',state:result==='local_not_initialized'?'unknown':'healthy',code:result==='neon_access'?'neon_private_access_verified':result==='local_access'?'local_private_access_verified':'local_media_not_initialized'}}catch{return {provider:'media',state:'unavailable',code:'media_access_failed'}}})();
  const emailCheck=(async():Promise<Check>=>{try{const counts=await outboxCounts();if(counts.failed>0)return {provider:'email',state:'degraded',code:'email_outbox_attention'};const mode=communicationMode();const worker=(await getPool().query<{state:string}>('SELECT state FROM portfolio.communication_runtime_health WHERE singleton=true')).rows[0];if(mode==='local'&&worker?.state==='failed')return {provider:'email',state:'degraded',code:'email_local_processing_failed'};return {provider:'email',state:mode==='local'?'local_only':mode==='disabled'?'unavailable':mode==='gmail'&&counts.gmail>0?'healthy':'unknown',code:mode==='local'?'email_local_sink_only':mode==='gmail'&&counts.gmail>0?'email_gmail_accepted':'email_provider_not_configured'}}catch{return {provider:'email',state:'unavailable',code:'email_status_unavailable'}}})();
  checks.push(...await Promise.all([storageCheck,emailCheck,checkLocalAI(),checkBackupHealth()]));
  await persistHealth(checks);return observedSummary();
 })();
 try{return await pending}finally{pending=null}
}
type AlertRow={id:string;source_event_id:string|null;category:OpsAlert['category'];provider:ProviderName|null;safe_code:string;state:OpsAlert['state'];version:number;created_at:Date;last_seen_at:Date;acknowledged_at:Date|null;resolved_at:Date|null;can_resolve:boolean};
const eligibility="((a.category='security' AND a.source_event_id IS NOT NULL) OR (a.category='integration' AND h.state IN ('healthy','local_only') AND h.observed_at>a.last_seen_at))";
const alertSelect=`SELECT a.*,(${eligibility}) IS TRUE AS can_resolve FROM portfolio.operational_alerts a LEFT JOIN portfolio.health_observations h ON h.provider=a.provider`;
const alertDto=(a:AlertRow):OpsAlert=>({id:a.id,category:a.category,provider:a.provider,code:a.safe_code,state:a.state,version:a.version,createdAt:a.created_at.toISOString(),lastSeenAt:a.last_seen_at.toISOString(),acknowledgedAt:asDate(a.acknowledged_at),resolvedAt:asDate(a.resolved_at),canResolve:a.can_resolve&&a.state!=='resolved'});
const pageSize=20;
export async function alerts(filters:z.infer<typeof alertFilterSchema>):Promise<PageResult<OpsAlert>>{
 await checkDatabase();await withTransaction(syncSecurityAlerts);
 const f=alertFilterSchema.parse(filters);
 const rows=(await getPool().query<AlertRow>(alertSelect+" WHERE (($6::uuid IS NOT NULL AND a.id=$6::uuid) OR ($6::uuid IS NULL AND ($1='all' OR a.state=$1) AND ($2='all' OR a.category=$2) AND a.created_at>=now()-($3::int*interval '1 day'))) ORDER BY a.last_seen_at DESC,a.id DESC LIMIT $4 OFFSET $5",[f.status,f.category,f.days,pageSize+1,f.page*pageSize,f.selected??null])).rows;
 return {items:rows.slice(0,pageSize).map(alertDto),page:f.page,hasNext:rows.length>pageSize};
}
export async function transitionAlert(tx:PoolClient,id:string,version:number,action:'acknowledge'|'resolve'){
 const existing=(await tx.query<AlertRow>('SELECT * FROM portfolio.operational_alerts WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!existing)throw new AppError('NOT_FOUND','operations.alertNotFound');
 if(existing.version!==version||existing.state==='resolved'||(action==='acknowledge'&&existing.state!=='open'))throw new AppError('CONFLICT','operations.alertChanged');
 if(action==='resolve'){
  if(existing.category==='integration'){
   const current=(await tx.query<HealthRow>('SELECT * FROM portfolio.health_observations WHERE provider=$1 FOR SHARE',[existing.provider])).rows[0];
   if(!current||!['healthy','local_only'].includes(current.state)||current.observed_at<=existing.last_seen_at)throw new AppError('CONFLICT','operations.recoveryNotVerified');
  }else if(!existing.source_event_id&&existing.category==='security'){throw new AppError('CONFLICT','operations.recoveryNotVerified')}
 }
 const code=action==='acknowledge'?'acknowledged':'resolved';
 await tx.query(`UPDATE portfolio.operational_alerts SET state=$2,version=version+1,acknowledged_at=CASE WHEN $2='acknowledged' THEN now() ELSE acknowledged_at END,resolved_at=CASE WHEN $2='resolved' THEN now() ELSE resolved_at END WHERE id=$1`,[id,code]);
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['operations.alert.'+code,id,randomUUID()]);
 const row=(await tx.query<AlertRow>(alertSelect+' WHERE a.id=$1',[id])).rows[0];return alertDto(row);
}
type AuditRow={event_id:string;actor_scope:string;action:string;result_code:string;correlation_id:string;occurred_at:Date;category:AuditEvent['category'];outcome:AuditEvent['outcome'];record_id:string|null;section_kind:SectionKind|null;section_revision:string|null;project_id:string|null;asset_id:string|null;alert_id:string|null;consultation_id:string|null;contact_id:string|null};
export async function auditHistory(filters:z.infer<typeof auditFilterSchema>):Promise<PageResult<AuditEvent>>{
 await checkDatabase();const f=auditFilterSchema.parse(filters);
 const q=`WITH safe AS (
 SELECT e.*,CASE WHEN action LIKE 'auth.%' THEN 'security' WHEN action LIKE 'content.%' OR action LIKE 'translation.%' OR action LIKE 'media.%' OR action LIKE 'section.%' OR action LIKE 'project.%' OR action LIKE 'curation.%' OR action LIKE 'projects.%' THEN 'publication' WHEN action LIKE 'email.%' OR action LIKE 'communication.%' OR action LIKE 'delivery.%' THEN 'delivery' WHEN action LIKE 'booking.%' OR action LIKE 'consultation.%' OR action LIKE 'availability.%' THEN 'consultation' WHEN action LIKE 'contact.%' OR action LIKE 'message.%' THEN 'message' WHEN action LIKE 'privacy.%' OR action LIKE 'retention.%' OR action LIKE 'export.%' OR action LIKE 'analytics.%' THEN 'privacy' ELSE 'integration' END category,
 CASE WHEN result_code IN ('failed','failure','invalid','denied','error','scope_changed','generation_failed','integrity_failed') THEN 'failure' WHEN result_code IN ('success','completed','verified','confirmed','saved','revoked','accepted','cancelled') THEN 'success' ELSE 'unknown' END outcome
 FROM portfolio.audit_events e WHERE occurred_at>=now()-($3::int*interval '1 day'))
 SELECT s.*,r.record_id,rec.kind AS section_kind,sr.id AS section_revision,pr.record_id AS project_id,a.id AS asset_id,op.id AS alert_id,b.id AS consultation_id,cm.id AS contact_id FROM safe s
 LEFT JOIN portfolio.editorial_revisions r ON s.action LIKE 'content.%' AND r.id=s.subject_reference
 LEFT JOIN portfolio.section_revisions sr ON s.action LIKE 'section.%' AND sr.id=s.subject_reference
 LEFT JOIN portfolio.section_records rec ON rec.id=sr.record_id
 LEFT JOIN portfolio.project_revisions pr ON s.action LIKE 'project.%' AND pr.id=s.subject_reference
 LEFT JOIN portfolio.editorial_assets a ON s.action LIKE 'media.%' AND a.id=s.subject_reference
 LEFT JOIN portfolio.consultations b ON (s.action LIKE 'booking.%' OR s.action LIKE 'consultation.%') AND b.id=s.subject_reference AND b.verified_at IS NOT NULL
 LEFT JOIN portfolio.contact_submissions cm ON (s.action LIKE 'contact.%' OR s.action LIKE 'message.%') AND cm.id=s.subject_reference AND cm.verified_at IS NOT NULL
 LEFT JOIN portfolio.operational_alerts op ON s.action LIKE 'operations.alert.%' AND op.id=s.subject_reference
 WHERE ($1='all' OR s.category=$1) AND ($2='all' OR s.outcome=$2) ORDER BY s.occurred_at DESC,s.event_id DESC LIMIT $4 OFFSET $5`;
 const rows=(await getPool().query<AuditRow>(q,[f.category,f.outcome,f.days,pageSize+1,f.page*pageSize])).rows;
 return {items:rows.slice(0,pageSize).map(r=>({id:r.event_id,category:r.category,action:r.action,actor:r.actor_scope,outcome:r.outcome,result:r.result_code,occurredAt:r.occurred_at.toISOString(),correlation:r.correlation_id,origin:r.record_id?'/admin/revisions/profile/'+r.record_id:r.section_kind&&r.section_revision?sectionOwnerPath(r.section_kind)+'?revision='+r.section_revision:r.project_id?'/admin/projects/'+r.project_id:(r.action.startsWith('curation.')||r.action.startsWith('projects.curation.')||r.action.startsWith('project.curation_'))?'/admin/projects/curation':r.asset_id?'/admin/projects/media/'+r.asset_id:r.alert_id?'/admin/operations/alerts?selected='+r.alert_id:r.consultation_id?'/admin/consultations/'+r.consultation_id:r.contact_id?'/admin/messages/'+r.contact_id:r.action.startsWith('export.')?'/admin/operations/exports':r.action.startsWith('analytics.')?'/admin/website/analytics':r.action.startsWith('backup.')?'/admin/operations/backups':r.category==='consultation'?'/admin/consultations':r.category==='message'?'/admin/messages':r.category==='privacy'?'/admin/operations/privacy':r.category==='delivery'?'/admin/operations/delivery':r.category==='security'?'/admin/settings/security':null})),page:f.page,hasNext:rows.length>pageSize};
}
export async function dashboard():Promise<Dashboard>{
 await checkDatabase();const [draftCount,alertCount,health,bookingCount,messageCount]=await Promise.allSettled([
  getPool().query<{total:number;draft_only:number;published_with_draft:number}>(`SELECT count(*)::int total,count(*) FILTER(WHERE published_revision_id IS NULL)::int draft_only,count(*) FILTER(WHERE published_revision_id IS NOT NULL)::int published_with_draft FROM (SELECT state,draft_revision_id,published_revision_id FROM portfolio.editorial_records UNION ALL SELECT state,draft_revision_id,published_revision_id FROM portfolio.section_records UNION ALL SELECT state,draft_revision_id,published_revision_id FROM portfolio.project_records) content WHERE state<>'archived' AND draft_revision_id IS NOT NULL AND draft_revision_id IS DISTINCT FROM published_revision_id`),
  withTransaction(async tx=>{await syncSecurityAlerts(tx);return (await tx.query<{n:number}>("SELECT count(*)::int n FROM portfolio.operational_alerts WHERE state<>'resolved'")).rows[0].n}),
  observations(),
  getPool().query<{pending:number;upcoming:number;changes:number}>(`SELECT
    (SELECT count(*)::int FROM portfolio.consultations WHERE state='pending' AND hold_expires>now() AND start_at>now()) AS pending,
    (SELECT count(*)::int FROM portfolio.consultations WHERE state='confirmed' AND start_at>now()) AS upcoming,
    (SELECT count(*)::int FROM portfolio.consultation_proposals p JOIN portfolio.consultations b ON b.id=p.booking_id WHERE p.state='held' AND p.expires_at>now() AND b.state='confirmed') AS changes`),
  getPool().query<{unread:number;awaiting:number}>(`SELECT count(*) FILTER(WHERE is_unread AND state<>'archived')::int unread,
    count(*) FILTER(WHERE state IN ('unread','read','awaiting'))::int awaiting
   FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL`)
 ]);
 const d=draftCount.status==='fulfilled'?draftCount.value.rows[0]:null;
 return {drafts:d?{total:d.total,draftOnly:d.draft_only,publishedWithDraft:d.published_with_draft}:null,alerts:alertCount.status==='fulfilled'?alertCount.value:null,observations:health.status==='fulfilled'?health.value:null,consultations:bookingCount.status==='fulfilled'?bookingCount.value.rows[0]:null,messages:messageCount.status==='fulfilled'?messageCount.value.rows[0]:null};
}
