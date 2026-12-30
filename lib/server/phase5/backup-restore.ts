import 'server-only';
import {mkdir,readFile,writeFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createPublicKey,randomUUID,type KeyObject} from 'node:crypto';
import {productionApproved} from '@/lib/shared/production-providers';
import {Client,type PoolClient} from 'pg';
import {getPool,checkDatabase} from '../db';
import {runtimeEnvironment} from '../config';
import {backupArchive,readArchive,verifyArchiveReceipt,type SealedManifest} from './backup';
import {fingerprint,openBackup,sha} from './backup-envelope';
import {rekeyRetainedRecords} from './backup-rekey';
import {backupSchemaHash,backupTableNames,type Row} from './backup-snapshot';
export type RecoveryTarget={migrationURL:string;runtimeURL:string;directory:string;port:number};
const guard=(target:RecoveryTarget,productionVerification=false)=>{
 if(runtimeEnvironment()==='production'){if(!productionVerification||!productionApproved()||process.env.PORTFOLIO_CODE7_RESTORE_VERIFY_APPROVED!=='true')throw new Error('recovery_not_local');}
 else if(productionVerification||process.env.PORTFOLIO_RELEASE_APPROVED==='true'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')throw new Error('recovery_not_local');
 const source=new URL(process.env.PORTFOLIO_DATABASE_URL??''),m=new URL(target.migrationURL),r=new URL(target.runtimeURL),base=path.resolve('.portfolio-dev'),dir=path.resolve(target.directory);
 if(m.hostname!=='127.0.0.1'||r.hostname!=='127.0.0.1'||m.port!==r.port||Number(m.port)!==target.port||source.port===m.port||m.username!=='portfolio_migrator'||r.username!=='portfolio_runtime'||m.pathname!=='/portfolio_test'||r.pathname!=='/portfolio_test'||path.dirname(dir)!==base||!path.basename(dir).startsWith('test-'))throw new Error('recovery_target_rejected');
};
const safeNames=(names:string[])=>new Set(names);
const pointerTables=new Set(['editorial_records','section_records','project_records']);
const derived=new Set(['section_skill_categories','section_skill_memberships']);
const seeds=new Set(['availability_policy','project_curation','analytics_config']);
const ownedTables=['ba_user','ba_account','ba_session','owner_identity','owner_session','owner_factor','owner_challenge','owner_recovery_code','owner_emergency','booking_capabilities','contact_capabilities','contact_reply_reviews','editorial_preview_receipts','section_preview_receipts','project_preview_receipts','email_outbox','public_snapshots','section_public_snapshots','project_public_snapshots','section_public_media_paths','export_jobs','export_reviews','export_download_receipts','analytics_consent_grants','analytics_rate_windows','analytics_event_receipts'];
const canonical=(value:unknown):unknown=>{if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)){return new Date(value).toISOString()}if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value as Row).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));return value};
const rowDigest=(rows:Row[])=>sha(JSON.stringify(rows.map(r=>JSON.stringify(canonical(r))).sort()));
const dateOrder=(rows:Row[])=>rows.sort((a,b)=>String(a.record_id??'').localeCompare(String(b.record_id??''))||Number(a.sequence??0)-Number(b.sequence??0));
async function exists(c:Client,table:string){return !!(await c.query('SELECT to_regclass($1) AS relation',['portfolio.'+table])).rows[0].relation}
async function count(c:Client,table:string){return Number((await c.query('SELECT count(*) AS n FROM portfolio.'+table)).rows[0].n)}
async function insert(c:Client,table:string,rows:Row[]){if(!rows.length)return;
 if(seeds.has(table))await c.query('DELETE FROM portfolio.'+table);
 // All table identifiers come only from the compiled include-list; values are bound JSON not SQL.
 for(let i=0;i<rows.length;i+=1000)await c.query('INSERT INTO portfolio.'+table+' SELECT * FROM jsonb_populate_recordset(NULL::portfolio.'+table+',$1::jsonb)',[JSON.stringify(rows.slice(i,i+1000))]);
}
async function sanitize(tables:Record<string,Row[]>,latest:Row[]){
 const merged=new Map<string,Row>();
 for(const r of [...(tables.retention_ledger??[]),...latest])merged.set(String(r.id),r);
 tables.retention_ledger=[...merged.values()];
 const tombstones=new Set(tables.retention_ledger.filter(r=>r.action==='purge'||r.action==='expired_unverified').map(r=>String(r.record_id)));const keep=(id:unknown)=>!tombstones.has(String(id));
 tables.consultations=tables.consultations.filter(r=>keep(r.id)).map(r=>({...r,...(r.state==='pending'?{state:'expired',hold_expires:null,closed_at:r.closed_at??new Date().toISOString()}:{} )}));
 const bookings=new Set(tables.consultations.map(r=>r.id)),confirmed=new Set(tables.consultations.filter(r=>r.state==='confirmed').map(r=>r.id));tables.consultation_proposals=tables.consultation_proposals.filter(r=>bookings.has(r.booking_id)).map(r=>({...r,...(r.state==='held'?{state:'expired'}:{})}));
 tables.consultation_reservations=tables.consultation_reservations.filter(r=>bookings.has(r.booking_id)).map(r=>({...r,state:r.state==='confirmed'&&r.proposal_id===null&&confirmed.has(r.booking_id)?'confirmed':'released',expires_at:null}));
 tables.booking_events=tables.booking_events.filter(r=>bookings.has(r.booking_id));
 tables.contact_submissions=tables.contact_submissions.filter(r=>keep(r.id));const contacts=new Set(tables.contact_submissions.map(r=>r.id));
 tables.privacy_requests=tables.privacy_requests.filter(r=>keep(r.id)).map(r=>({...r,token_digest:null}));
 tables.communication_outbox=tables.communication_outbox.filter(r=>keep(r.record_id)).map(r=>({...r,payload_cipher:null,lease_id:null,lease_until:null,...(r.state==='queued'||r.state==='unknown'?{state:'failed',disposition:'withdrawn',completed_at:r.completed_at??new Date().toISOString()}:{} )}));
 const outbox=new Set(tables.communication_outbox.map(r=>r.id));tables.communication_events=tables.communication_events.filter(r=>outbox.has(r.communication_id));
 tables.message_replies=tables.message_replies.filter(r=>contacts.has(r.contact_id)&&outbox.has(r.outbox_id)).map(r=>({...r,...(r.state==='queued'||r.state==='unknown'?{state:'failed',completed_at:r.completed_at??new Date().toISOString()}:{} )}));
 tables.availability_policy=tables.availability_policy.map(r=>({...r,enabled:false,version:Number(r.version)+1}));
 tables.project_curation=tables.project_curation.map(r=>({...r,published_flagship_id:null,published_featured_ids:[],published_ordered_ids:[],published_at:null,version:Number(r.version)+1}));
 if(tables.analytics_config)tables.analytics_config=tables.analytics_config.map(r=>({...r,enabled:false,policy_revision:null,activation_environment:null,activated_at:null,version:Number(r.version)+1}));
 return tombstones.size;
}
async function restoreMedia(target:RecoveryTarget,manifest:SealedManifest,privateKey:Buffer|KeyObject){
 const a=backupArchive(),root=path.join(target.directory,'media');await mkdir(root,{recursive:true,mode:0o700});if(await realpath(root)!==root)throw Error('recovery_media_failed');
 const mapped=new Set<string>();for(const m of manifest.mediaObjects){const original=manifest.snapshot.media.find(v=>v.key===m.key&&v.hash===m.hash&&v.size===m.size);if(!original||mapped.has(m.key)||!/^([a-z-]+)\/[0-9a-f-]{36}\/[a-f0-9]{64}\/(full|480|960|1600)\.webp$|^cv-(development|test|production)\/[0-9a-f-]{36}\/[a-f0-9]{64}\/document\.pdf$/.test(m.key))throw Error('recovery_media_failed');
  mapped.add(m.key);const encrypted=await readArchive(a,'objects',m.objectId,m.ciphertextHash);const bytes=openBackup(privateKey,encrypted,'object:'+m.objectId);if(bytes.length!==m.size||sha(bytes)!==m.hash)throw Error('recovery_media_failed');
  const replacement=m.key.replace(/^(cv-)?(development|test|production)\//,(_,cv)=> (cv??'')+'test/');const dst=path.join(root,replacement);if(!dst.startsWith(root+path.sep))throw Error('recovery_media_failed');
  await mkdir(path.dirname(dst),{recursive:true,mode:0o700});if(await realpath(path.dirname(dst))!==path.dirname(dst))throw Error('recovery_media_failed');await writeFile(dst,bytes,{flag:'wx',mode:0o600});if(sha(await readFile(dst))!==m.hash)throw Error('recovery_media_failed');bytes.fill(0);
 }if(mapped.size!==manifest.snapshot.media.length)throw Error('recovery_media_failed');return mapped.size;
}
export async function verifyIsolatedRestore(backupId:string,privateKey:Buffer|KeyObject,target:RecoveryTarget,productionVerification=false){
 guard(target,productionVerification);await checkDatabase();if(!/^[a-f0-9-]{36}$/.test(backupId))throw Error('recovery_invalid_id');const start=performance.now(),source=getPool(),row=(await source.query("SELECT id,manifest_hash,key_fingerprint FROM portfolio.backup_manifests WHERE id=$1 AND state='verified' AND expires_at>now()",[backupId])).rows[0];if(!row)throw Error('recovery_manifest_unavailable');
 const client=new Client({connectionString:target.migrationURL,connectionTimeoutMillis:5000,options:'-c search_path=portfolio,public -c statement_timeout=20000'}),runtime=new Client({connectionString:target.runtimeURL,connectionTimeoutMillis:5000});
 let rowCount=0,mediaCount=0,tombstones=0,permissionChecks=0,code='restore_verification_failed';
 try{
  const a=backupArchive();if(fingerprint(createPublicKey(privateKey))!==row.key_fingerprint)throw Error('recovery_key_mismatch');
  const receipt=await verifyArchiveReceipt(a,row.id,row.manifest_hash,row.key_fingerprint);const encrypted=await readArchive(a,'manifest',row.id,row.manifest_hash);const buffer=openBackup(privateKey,encrypted,'manifest:'+row.id);
  let manifest:SealedManifest;try{manifest=JSON.parse(buffer.toString('utf8'))}finally{buffer.fill(0)}
  if(manifest.format!==1||manifest.snapshot.format!==1||manifest.backupId!==backupId||manifest.keyFingerprint!==row.key_fingerprint||manifest.snapshot.schemaHash!==receipt.schemaHash||manifest.snapshot.checkpointAt!==receipt.checkpointAt||manifest.snapshot.sourceEnvironment!==runtimeEnvironment())throw Error('recovery_manifest_invalid');
  await client.connect();const marker=(await client.query("SELECT environment_kind,current_user AS role,current_database() AS db FROM portfolio.portfolio_environment WHERE singleton")).rows[0];if(marker.environment_kind!=='test'||marker.role!=='portfolio_migrator'||marker.db!=='portfolio_test')throw Error('recovery_target_rejected');
  const names=await backupTableNames(client as unknown as PoolClient),allowed=safeNames(names),provided=Object.keys(manifest.snapshot.tables);if(provided.length!==names.length||provided.some(x=>!allowed.has(x))||manifest.snapshot.schemaHash!==await backupSchemaHash(client as unknown as PoolClient,names))throw Error('recovery_schema_mismatch');
  for(const table of [...names,...ownedTables])if(await exists(client,table)){const expected=seeds.has(table)?1:0;if(await count(client,table)!==expected)throw Error('recovery_target_not_empty');}
  const latest=(await source.query<{data:string}>('SELECT row_to_json(r)::text data FROM portfolio.retention_ledger r')).rows.map(r=>JSON.parse(r.data) as Row);const t=manifest.snapshot.tables;tombstones=await sanitize(t,latest);await rekeyRetainedRecords(manifest.snapshot,target.directory);
  await client.query('BEGIN');
  try{
   for(const table of names){const rows=t[table];if(!Array.isArray(rows))throw Error('recovery_manifest_invalid');if(derived.has(table))continue;
    if(pointerTables.has(table)){await insert(client,table,rows.map(r=>({...r,state:r.state==='archived'?'archived':'draft',draft_revision_id:null,published_revision_id:null})));continue;}
    if(table.endsWith('_revisions'))dateOrder(rows);await insert(client,table,rows);
   }
   for(const table of pointerTables)for(const r of t[table])await client.query('UPDATE portfolio.'+table+' SET draft_revision_id=$2 WHERE id=$1',[r.id,r.draft_revision_id??r.published_revision_id??null]);
   for(const table of names){const actual=(await client.query<{data:string}>('SELECT row_to_json(r)::text data FROM portfolio.'+table+' r')).rows.map(r=>JSON.parse(r.data) as Row);const expected=pointerTables.has(table)?t[table].map(r=>({...r,state:r.state==='archived'?'archived':'draft',draft_revision_id:r.draft_revision_id??r.published_revision_id??null,published_revision_id:null})):t[table];if(actual.length!==expected.length)throw Error('recovery_count_mismatch');if(rowDigest(actual)!==rowDigest(expected))throw Error('recovery_content_mismatch');rowCount+=actual.length;}
   // Recheck current tombstones before committing; no restored subject if its deletion evidence is newer.
   const fresh=(await source.query("SELECT id FROM portfolio.retention_ledger WHERE action IN ('purge','expired_unverified')")).rows;
   if(fresh.some(r=>!t.retention_ledger.some(x=>x.id===r.id)))throw Error('recovery_retention_changed');
   if((await client.query("SELECT to_regprocedure('portfolio.prune_minimized_audit()') AS fn")).rows[0].fn)await client.query('SELECT portfolio.prune_minimized_audit()');
   await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
  mediaCount=await restoreMedia(target,manifest,privateKey);
  await runtime.connect();for(const table of ownedTables)if(await exists(client,table)&&await count(runtime,table)!==0)throw Error('recovery_private_replay');
  const p=(await runtime.query(`SELECT 
    NOT has_schema_privilege(current_user,'portfolio','CREATE') AS schema,
    NOT has_table_privilege(current_user,'portfolio.audit_events','UPDATE') AS audit,
    NOT has_table_privilege(current_user,'portfolio.retention_ledger','DELETE') AS retention,
    NOT has_table_privilege(current_user,'portfolio.portfolio_environment','UPDATE') AS marker,
    NOT has_table_privilege(current_user,'portfolio.backup_restore_tests','UPDATE') AS evidence,
    (SELECT count(*)=0 FROM portfolio.communication_outbox WHERE payload_cipher IS NOT NULL OR state='queued') AS replay,
    (SELECT NOT enabled FROM portfolio.availability_policy WHERE singleton) AS availability,
    (SELECT generation=0 FROM portfolio.publication_generation WHERE singleton) AS publication`)).rows[0];
  if(await exists(client,'analytics_config'))p.consent=(await runtime.query('SELECT NOT enabled AS disabled FROM portfolio.analytics_config WHERE singleton')).rows[0]?.disabled;
  permissionChecks=Object.keys(p).length;if(Object.values(p).some(x=>x!==true))throw Error('recovery_permission_failed');
  code='restore_verified';await source.query(`INSERT INTO portfolio.backup_restore_tests(backup_id,state,duration_ms,row_count,media_count,tombstones_count,permission_checks,safe_code) VALUES($1,'passed',$2,$3,$4,$5,$6,$7)`,[backupId,Math.round(performance.now()-start),rowCount,mediaCount,tombstones,permissionChecks,code]);
  return {passed:true,rows:rowCount,media:mediaCount,tombstones,permissionChecks,durationMs:Math.round(performance.now()-start)};
 }catch(e){code=e instanceof Error&&/^recovery_[a-z_]{1,60}$/.test(e.message)?e.message:'restore_verification_failed';await source.query("INSERT INTO portfolio.backup_restore_tests(backup_id,state,duration_ms,row_count,media_count,tombstones_count,permission_checks,safe_code) VALUES($1,'failed',$2,$3,$4,$5,$6,$7)",[backupId,Math.round(performance.now()-start),rowCount,mediaCount,tombstones,permissionChecks,code]).catch(()=>{});throw Error(code);}
 finally{await runtime.end().catch(()=>{});await client.end().catch(()=>{});}
}
