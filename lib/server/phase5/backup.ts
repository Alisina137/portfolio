import 'server-only';
import {randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,lstat,realpath,writeFile,rename,unlink} from 'node:fs/promises';
import path from 'node:path';
import type {PoolClient} from 'pg';
import {runtimeEnvironment} from '../config';
import {checkDatabase,getPool,withTransaction} from '../db';
import {AppError} from '../http';
import {storage} from '../editorial/storage';
import {encrypt} from '../auth/crypto';
import {backupPublicKey,fingerprint,sealBackup,sha} from './backup-envelope';
import {captureSnapshot,type Snapshot} from './backup-snapshot';
import type {BackupRecord,BackupStatus,RestoreEvidence} from '@/lib/shared/phase5/backup';
const DAY=86400000,LOCK=85984121;
const invalid=()=>new AppError('UNAVAILABLE','backup.unavailable');
const codes=new Set(['backup_key_invalid','backup_quota_full','backup_scope_limit','backup_schema_mismatch','backup_media_integrity_failed','backup_integrity_failed','backup_archive_unavailable','backup_not_configured']);
export const dayKey=()=>new Date().toISOString().slice(0,10);
export type BackupArchive={root:string;quota:number;key:ReturnType<typeof backupPublicKey>;fingerprint:string};
export function backupArchive():BackupArchive{
 if(!['development','test'].includes(runtimeEnvironment())||process.env.PORTFOLIO_RELEASE_APPROVED==='true'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||process.env.PORTFOLIO_MEDIA_MODE!=='local')throw invalid();
 const raw=process.env.PORTFOLIO_BACKUP_DIRECTORY,pem=process.env.PORTFOLIO_BACKUP_PUBLIC_KEY;
 if(!raw||!pem||!path.isAbsolute(raw))throw new Error('backup_not_configured');
 const root=path.resolve(raw),base=path.resolve('.portfolio-dev'),rel=path.relative(base,root);
 const mediaRoot=path.resolve(process.env.PORTFOLIO_DEV_MEDIA_DIRECTORY??'.');
 if(!rel||path.isAbsolute(rel)||rel.startsWith('..')||!/(^|[\\/])(?:archive(?:-[a-z0-9-]+)?)(?:$)/.test(root)||root===mediaRoot||mediaRoot.startsWith(root+path.sep)||root.startsWith(mediaRoot+path.sep))throw new Error('backup_archive_unavailable');
 const quota=Number(process.env.PORTFOLIO_BACKUP_QUOTA_BYTES??128*1024*1024);
 if(!Number.isSafeInteger(quota)||quota<1024||quota>512*1024*1024)throw new Error('backup_archive_unavailable');
 const key=backupPublicKey(pem);return {root,quota,key,fingerprint:fingerprint(key)};
}
async function prepare(a:BackupArchive){await mkdir(a.root,{recursive:true,mode:0o700});if(await realpath(a.root)!==a.root)throw new Error('backup_archive_unavailable');for(const kind of ['manifest','objects']){const d=path.join(a.root,kind);await mkdir(d,{recursive:true,mode:0o700});if(await realpath(d)!==d)throw new Error('backup_archive_unavailable');}}
const file=(a:BackupArchive,kind:'manifest'|'objects',id:string)=>{if(!/^[a-f0-9-]{36,64}$/.test(id))throw new Error('backup_integrity_failed');return path.join(a.root,kind,id+'.pba')};
export async function readArchive(a:BackupArchive,kind:'manifest'|'objects',id:string,expectedHash:string){await prepare(a);const p=file(a,kind,id),info=await lstat(p);if(!info.isFile()||info.size>512*1024*1024||await realpath(p)!==p)throw new Error('backup_integrity_failed');const data=await readFile(p);if(sha(data)!==expectedHash)throw new Error('backup_integrity_failed');return data;}
const receiptFile=(a:BackupArchive,id:string)=>file(a,'manifest',id).replace(/\.pba$/,'.receipt.json');
type ArchiveReceipt={format:1;backupId:string;ciphertextHash:string;keyFingerprint:string;checkpointAt:string;schemaHash:string};
async function removeOwnedFile(p:string){try{if(await realpath(p)!==p)throw new Error('backup_integrity_failed');await unlink(p)}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
async function storeReceipt(a:BackupArchive,r:ArchiveReceipt){const filePath=receiptFile(a,r.backupId),bytes=Buffer.from(JSON.stringify(r)+'\n');if(await archiveBytes(a)+bytes.length>a.quota)throw new Error('backup_quota_full');await writeFile(filePath,bytes,{flag:'wx',mode:0o600});await verifyArchiveReceipt(a,r.backupId,r.ciphertextHash,r.keyFingerprint);return bytes.length;}
export async function verifyArchiveReceipt(a:BackupArchive,id:string,ciphertextHash:string,keyFingerprint:string){const p=receiptFile(a,id),info=await lstat(p);if(!info.isFile()||info.size>4096||await realpath(p)!==p)throw Error('backup_integrity_failed');const r=JSON.parse(await readFile(p,'utf8')) as ArchiveReceipt;if(r.format!==1||r.backupId!==id||r.ciphertextHash!==ciphertextHash||r.keyFingerprint!==keyFingerprint||!/^[a-f0-9]{64}$/.test(r.schemaHash)||!Number.isFinite(Date.parse(r.checkpointAt)))throw Error('backup_integrity_failed');return r;}
export async function archiveBytes(a:BackupArchive){await prepare(a);let used=0;for(const kind of ['manifest','objects'])for(const n of await readdir(path.join(a.root,kind))){const p=path.join(a.root,kind,n),i=await lstat(p);if(!i.isFile()||await realpath(p)!==p)throw new Error('backup_archive_unavailable');used+=i.size;}return used;}
const level=(used:number,quota:number):0|70|85|95=>used/quota>=.95?95:used/quota>=.85?85:used/quota>=.7?70:0;
async function storeArchive(a:BackupArchive,kind:'manifest'|'objects',id:string,bytes:Buffer){if(await archiveBytes(a)+bytes.length>a.quota)throw new Error('backup_quota_full');const p=file(a,kind,id),tmp=p+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,bytes,{flag:'wx',mode:0o600});try{await lstat(p);throw new Error('backup_integrity_failed')}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}await rename(tmp,p);const hash=sha(bytes);await readArchive(a,kind,id,hash);return hash;}finally{await unlink(tmp).catch(()=>{})}}
type BlobInfo={object_id:string;ciphertext_hash:string;byte_count:number};
export type SealedManifest={format:1;backupId:string;keyFingerprint:string;snapshot:Snapshot;mediaObjects:{key:string;hash:string;size:number;objectId:string;ciphertextHash:string;ciphertextBytes:number}[]};
type DbBackup={id:string;day:string|Date;state:BackupRecord['state'];version:number;attempts:number;started_at:Date;finished_at:Date|null;checkpoint_at:Date|null;expires_at:Date;schema_hash:string|null;manifest_hash:string|null;key_fingerprint:string|null;table_count:number|null;row_count:number|null;media_count:number|null;new_media_count:number|null;byte_count:string|null;safe_code:string};
const timestamp=(v:Date|null)=>v?.toISOString()??null;
const dto=(r:DbBackup):BackupRecord=>({id:r.id,day:typeof r.day==='string'?r.day:[r.day.getFullYear(),String(r.day.getMonth()+1).padStart(2,'0'),String(r.day.getDate()).padStart(2,'0')].join('-'),state:r.state,version:r.version,attempts:r.attempts,startedAt:r.started_at.toISOString(),finishedAt:timestamp(r.finished_at),checkpointAt:timestamp(r.checkpoint_at),expiresAt:r.expires_at.toISOString(),schemaHash:r.schema_hash,manifestHash:r.manifest_hash,keyFingerprint:r.key_fingerprint,tables:r.table_count,rows:r.row_count,media:r.media_count,newMedia:r.new_media_count,bytes:r.byte_count===null?null:Number(r.byte_count),code:r.safe_code});
const restoreDto=(r:Record<string,unknown>):RestoreEvidence=>({id:String(r.id),backupId:String(r.backup_id),state:r.state as RestoreEvidence['state'],checkedAt:(r.checked_at as Date).toISOString(),durationMs:Number(r.duration_ms),rows:r.row_count as number|null,media:r.media_count as number|null,tombstones:r.tombstones_count as number|null,permissionChecks:r.permission_checks as number|null,code:String(r.safe_code)});
async function safeCode(e:unknown){return e instanceof Error&&codes.has(e.message)?e.message:'backup_archive_unavailable'}
async function cleanup(tx:PoolClient,a:BackupArchive){
 // Never shorten the promised 30-day interval merely to meet a quota.
 const old=(await tx.query<{id:string}>("SELECT id FROM portfolio.backup_manifests WHERE state='verified' AND expires_at<=now()")).rows;
 for(const r of old){const p=file(a,'manifest',r.id);try{if(await realpath(p)!==p)throw Error();await unlink(p);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}await removeOwnedFile(receiptFile(a,r.id));await tx.query("UPDATE portfolio.backup_manifests SET state='expired',version=version+1,safe_code='backup_retained_expired' WHERE id=$1",[r.id]);await tx.query('DELETE FROM portfolio.backup_manifest_blobs WHERE manifest_id=$1',[r.id]);}
 const unused=(await tx.query<{object_id:string}>("SELECT object_id FROM portfolio.backup_blobs b WHERE NOT EXISTS(SELECT 1 FROM portfolio.backup_manifest_blobs m WHERE m.object_id=b.object_id) AND created_at<now()-interval '1 day'")).rows;
 for(const b of unused){const p=file(a,'objects',b.object_id);try{if(await realpath(p)!==p)throw Error();await unlink(p)}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}await tx.query('DELETE FROM portfolio.backup_blobs WHERE object_id=$1',[b.object_id]);}
}
export async function runDailyBackup({manual=false,expectedVersion,day=dayKey()}:{manual?:boolean;expectedVersion?:number;day?:string}={}){
 await checkDatabase();if(day!==dayKey()||runtimeEnvironment()==='production'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')throw invalid();
 const tx=await getPool().connect();let id:string|null=null,createdManifest=false;let a:BackupArchive|undefined;
 try{
  if(!(await tx.query<{locked:boolean}>('SELECT pg_try_advisory_lock($1) locked',[LOCK])).rows[0].locked){if(manual)throw new AppError('CONFLICT','backup.running');return null;}
  const current=(await tx.query<DbBackup>('SELECT * FROM portfolio.backup_manifests WHERE day=$1',[day])).rows[0];
  if(manual&&expectedVersion!==(current?.version??0))throw new AppError('CONFLICT','backup.changed');
  if(current?.state==='verified'||current?.state==='expired'||current?.attempts>=5||current?.state==='running'&&Date.now()-+current.started_at<15*60*1000||!manual&&current?.state==='failed'&&current.finished_at&&Date.now()-+current.finished_at<60*60*1000){if(manual)throw new AppError('CONFLICT','backup.notEligible');return current?dto(current):null;}
  // New manifest identifier for each attempt avoids replacing an existing encrypted file.
  const result=(await tx.query<{id:string}>(`INSERT INTO portfolio.backup_manifests(day,state,expires_at) VALUES($1,'running',now()+interval '30 days') ON CONFLICT(day) DO UPDATE SET state='running',attempts=portfolio.backup_manifests.attempts+1,version=portfolio.backup_manifests.version+1,started_at=now(),finished_at=NULL,safe_code='backup_running' RETURNING id`,[day])).rows[0];id=result.id;
  a=backupArchive();await prepare(a);await cleanup(tx,a);
  if(current){await removeOwnedFile(receiptFile(a,id));const previous=file(a,'manifest',id);try{if(await realpath(previous)!==previous)throw new Error('backup_integrity_failed');await unlink(previous);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
  await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');let snap:Snapshot;
  try{snap=await captureSnapshot(tx);await tx.query('COMMIT');}catch(e){await tx.query('ROLLBACK').catch(()=>{});throw e;}
  const objects:SealedManifest['mediaObjects']=[],existing=new Map<string,BlobInfo>();let newMedia=0,bytes=0;
  for(const m of snap.media){const data=await storage().get(m.key);if(data.length!==m.size||sha(data)!==m.hash)throw new Error('backup_media_integrity_failed');
   const objectId=sha(a.fingerprint+':'+m.hash);let b=existing.get(objectId)??(await tx.query<BlobInfo>('SELECT * FROM portfolio.backup_blobs WHERE object_id=$1',[objectId])).rows[0];
   if(b){await readArchive(a,'objects',objectId,b.ciphertext_hash);}else{const orphan=file(a,'objects',objectId);try{if(await realpath(orphan)!==orphan)throw new Error('backup_integrity_failed');await unlink(orphan);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}const encrypted=sealBackup(a.key,data,'object:'+objectId);const ciphertext_hash=await storeArchive(a,'objects',objectId,encrypted);b={object_id:objectId,ciphertext_hash,byte_count:encrypted.length};await tx.query('INSERT INTO portfolio.backup_blobs(object_id,ciphertext_hash,byte_count) VALUES($1,$2,$3)',[objectId,ciphertext_hash,encrypted.length]);newMedia++;}
   existing.set(objectId,b);objects.push({...m,objectId,ciphertextHash:b.ciphertext_hash,ciphertextBytes:b.byte_count});bytes+=b.byte_count;
  }
  const manifest:SealedManifest={format:1,backupId:id,keyFingerprint:a.fingerprint,snapshot:snap,mediaObjects:objects};
  const encrypted=sealBackup(a.key,Buffer.from(JSON.stringify(manifest)),'manifest:'+id);
  const hash=await storeArchive(a,'manifest',id,encrypted);createdManifest=true;bytes+=encrypted.length;bytes+=await storeReceipt(a,{format:1,backupId:id,ciphertextHash:hash,keyFingerprint:a.fingerprint,checkpointAt:snap.checkpointAt,schemaHash:snap.schemaHash});
  await tx.query('BEGIN');
  try{
   for(const objectId of existing.keys())await tx.query('INSERT INTO portfolio.backup_manifest_blobs(manifest_id,object_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,objectId]);
   const saved=(await tx.query<DbBackup>(`UPDATE portfolio.backup_manifests SET state='verified',version=version+1,finished_at=now(),checkpoint_at=$2,schema_hash=$3,manifest_hash=$4,key_fingerprint=$5,table_count=$6,row_count=$7,media_count=$8,new_media_count=$9,byte_count=$10,safe_code='backup_verified' WHERE id=$1 RETURNING *`,[id,snap.checkpointAt,snap.schemaHash,hash,a.fingerprint,Object.keys(snap.tables).length,Object.values(snap.tables).reduce((n,rows)=>n+rows.length,0),objects.length,newMedia,bytes])).rows[0];
   await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES($1,'backup.completed',$2,'success',$3)",[manual?'owner':'service',id,randomUUID()]);
   await tx.query('COMMIT');return dto(saved);
  }catch(e){await tx.query('ROLLBACK').catch(()=>{});throw e;}
 }catch(e){if(!id)throw e;const code=await safeCode(e);const failed=(await tx.query<DbBackup>("UPDATE portfolio.backup_manifests SET state='failed',version=version+1,finished_at=now(),safe_code=$2 WHERE id=$1 AND state='running' RETURNING *",[id,code])).rows[0];
  // A lost COMMIT acknowledgement must never remove a verified archive. Only
  // clean files after the database durably confirms this attempt failed.
  if(!failed){const reconciled=(await tx.query<DbBackup>('SELECT * FROM portfolio.backup_manifests WHERE id=$1',[id])).rows[0];if(reconciled?.state==='verified')return dto(reconciled);throw e;}
  if(createdManifest&&a){await removeOwnedFile(receiptFile(a,id)).catch(()=>{});await removeOwnedFile(file(a,'manifest',id)).catch(()=>{});}await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES($1,'backup.failed',$2,'failed',$3)",[manual?'owner':'service',id,randomUUID()]).catch(()=>{});return dto(failed);}
 finally{await tx.query('SELECT pg_advisory_unlock($1)',[LOCK]).catch(()=>{});tx.release();}
}
export async function backupStatus():Promise<BackupStatus>{
 await checkDatabase();const rows=(await getPool().query<DbBackup>('SELECT * FROM portfolio.backup_manifests ORDER BY day DESC LIMIT 40')).rows.map(dto),lastSuccess=rows.find(x=>x.state==='verified')??null,currentDay=dayKey(),current=rows.find(x=>x.day===currentDay);
 const restore=(await getPool().query('SELECT * FROM portfolio.backup_restore_tests ORDER BY checked_at DESC LIMIT 1')).rows[0];let a:BackupArchive|undefined,usedBytes:number|null=null;
 try{a=backupArchive();usedBytes=await archiveBytes(a);}catch{a=undefined;}
 let integrity:BackupStatus['integrity']='unknown';
 if(a&&lastSuccess?.manifestHash&&lastSuccess.keyFingerprint){try{await verifyArchiveReceipt(a,lastSuccess.id,lastSuccess.manifestHash,lastSuccess.keyFingerprint);await readArchive(a,'manifest',lastSuccess.id,lastSuccess.manifestHash);const objects=(await getPool().query<BlobInfo>('SELECT b.* FROM portfolio.backup_blobs b JOIN portfolio.backup_manifest_blobs m ON b.object_id=m.object_id WHERE m.manifest_id=$1',[lastSuccess.id])).rows;for(const b of objects)await readArchive(a,'objects',b.object_id,b.ciphertext_hash);integrity='verified';}catch{integrity='failed';}}
 const notices=(await getPool().query<{queued:number;accepted:number;failed:number}>(`SELECT count(*) FILTER(WHERE e.state='queued')::int queued,count(*) FILTER(WHERE e.state='accepted')::int accepted,count(*) FILTER(WHERE e.state IN ('failed','unknown'))::int failed FROM portfolio.backup_alert_notices n JOIN portfolio.email_outbox e ON e.id=n.outbox_id`)).rows[0];
 return {records:rows,lastSuccess,restore:restore?restoreDto(restore):null,localConfigured:!!a,archiveMode:a?'local':'unavailable',independentArchiveVerified:false,offlineCopyVerified:false,usedBytes,quotaBytes:a?.quota??null,quotaLevel:a&&usedBytes!==null?level(usedBytes,a.quota):null,integrity,stale:integrity!=='verified'||!lastSuccess?.checkpointAt||Date.now()-Date.parse(lastSuccess.checkpointAt)>DAY,currentDay,retryVersion:current?.version??0,canRetry:!!a&&(!current||current.state==='failed'&&current.attempts<5),noticeCounts:notices};
}
export async function checkBackupHealth():Promise<{provider:'backup';state:'unavailable'|'degraded'|'healthy'|'unknown'|'local_only';code:string}>{
 try{const b=await backupStatus();if(!b.localConfigured)return {provider:'backup',state:'unavailable',code:'backup_not_configured'};const current=b.records.find(x=>x.day===b.currentDay);
  if(b.integrity==='failed')return {provider:'backup',state:'degraded',code:'backup_integrity_failed'};
  if(current?.state==='failed')return {provider:'backup',state:'degraded',code:current.code};
  if(b.quotaLevel)return {provider:'backup',state:'degraded',code:'backup_quota_'+b.quotaLevel};
  if(b.stale)return {provider:'backup',state:'degraded',code:'backup_stale'};
  // Local success is not evidence of the required independent provider archive.
  return {provider:'backup',state:'local_only',code:'backup_local_verified'};
 }catch{return {provider:'backup',state:'unavailable',code:'backup_status_unavailable'}}
}
async function notifySignificantAlerts(){if(process.env.PORTFOLIO_MAIL_MODE!=='local'||runtimeEnvironment()==='production'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')return;
 await withTransaction(async tx=>{const owner=(await tx.query<{email:string}>("SELECT email FROM portfolio.owner_identity WHERE status='active'")).rows[0];if(!owner)return;
  const alerts=(await tx.query<{id:string;safe_code:string;category:string}>(`SELECT a.id,a.safe_code,a.category FROM portfolio.operational_alerts a WHERE a.state<>'resolved' AND NOT EXISTS(SELECT 1 FROM portfolio.backup_alert_notices n WHERE n.alert_id=a.id AND n.safe_code=a.safe_code) ORDER BY a.created_at LIMIT 20 FOR UPDATE OF a SKIP LOCKED`)).rows;
  for(const a of alerts){const id=randomUUID(),payload={recipient:owner.email,purpose:'operational_alert',subject:'Portfolio operational notice (local test)',text:'A '+a.category+' incident requires review in the private owner Operations screen. No client details are included.'};await tx.query("INSERT INTO portfolio.email_outbox(id,purpose,payload_cipher) VALUES($1,'operational_alert',$2)",[id,encrypt('outbox:'+id,JSON.stringify(payload))]);await tx.query('INSERT INTO portfolio.backup_alert_notices(alert_id,safe_code,outbox_id) VALUES($1,$2,$3)',[a.id,a.safe_code,id]);}
 });
}
export async function runBackupMaintenance(){if(runtimeEnvironment()==='production'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')return;
 await runDailyBackup().catch(()=>{});const c=await checkBackupHealth();const {syncSecurityAlerts}=await import('../operations/service');
 await withTransaction(async tx=>{
  await syncSecurityAlerts(tx);
  await tx.query(`INSERT INTO portfolio.health_observations(provider,state,safe_code,observed_at,last_success_at) VALUES('backup',$1,$2,now(),CASE WHEN $1 IN ('healthy','local_only') THEN now() ELSE NULL END) ON CONFLICT(provider) DO UPDATE SET state=excluded.state,safe_code=excluded.safe_code,observed_at=now(),last_success_at=CASE WHEN excluded.state IN ('healthy','local_only') THEN now() ELSE portfolio.health_observations.last_success_at END`,[c.state,c.code]);
  if(c.state==='unavailable'||c.state==='degraded')await tx.query(`INSERT INTO portfolio.operational_alerts(category,source_key,provider,safe_code) VALUES('integration','provider:backup','backup',$1) ON CONFLICT(source_key) WHERE state<>'resolved' DO UPDATE SET safe_code=excluded.safe_code,last_seen_at=now(),version=portfolio.operational_alerts.version+1 WHERE portfolio.operational_alerts.safe_code<>excluded.safe_code OR portfolio.operational_alerts.last_seen_at<now()-interval '5 minutes'`,[c.code]);
 });
 await notifySignificantAlerts();
}
