import 'server-only';
import type {PoolClient} from 'pg';
import {runtimeEnvironment} from '../config';
import {sha} from './backup-envelope';
// Explicit inclusion, not SELECT every table. New security/temporary tables never
// silently enter the archive. Derived public projections are not restored live.
const durable=['editorial_assets','cv_documents','editorial_records','editorial_revisions','editorial_asset_references','section_records','section_revisions','section_skill_categories','section_skill_memberships','section_asset_references','project_records','project_revisions','project_asset_references','project_slug_aliases','project_curation','availability_policy','weekly_windows','date_exceptions','availability_history','consultations','consultation_proposals','consultation_reservations','booking_events','contact_submissions','communication_outbox','communication_events','message_replies','privacy_requests','retention_ledger','audit_events'] as const;
const optional=['analytics_config','analytics_aggregate_metrics'] as const;
export type Row=Record<string,unknown>;
export type Snapshot={format:1;sourceEnvironment:'development'|'test'|'production';checkpointAt:string;schemaHash:string;tables:Record<string,Row[]>;media:{key:string;hash:string;size:number}[]};
const tableSql:Record<string,string>={
 consultations:'SELECT * FROM portfolio.consultations WHERE verified_at IS NOT NULL OR state=\'purged\'',
 consultation_proposals:"SELECT p.* FROM portfolio.consultation_proposals p JOIN portfolio.consultations b ON b.id=p.booking_id WHERE b.verified_at IS NOT NULL AND b.state<>'purged'",
 consultation_reservations:"SELECT r.* FROM portfolio.consultation_reservations r JOIN portfolio.consultations b ON b.id=r.booking_id WHERE b.verified_at IS NOT NULL AND b.state<>'purged'",
 booking_events:"SELECT e.* FROM portfolio.booking_events e JOIN portfolio.consultations b ON b.id=e.booking_id WHERE b.verified_at IS NOT NULL AND b.state<>'purged'",
 contact_submissions:"SELECT * FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL",
 // Retain necessary message history and outcome metadata, never verification/meeting links or unsent outbox payloads.
 communication_outbox:"SELECT id,dedup_key,purpose,record_id,record_version,NULL::text payload_cipher,payload_digest,state,disposition,version,attempts,due_at,expires_at,NULL::uuid lease_id,NULL::timestamptz lease_until,created_at,completed_at,sink_scrubbed_at FROM portfolio.communication_outbox WHERE id IN (SELECT outbox_id FROM portfolio.message_replies) OR (purpose NOT IN ('booking_verify','booking_manage','contact_verify','privacy_verify') AND record_id IN (SELECT id FROM portfolio.consultations WHERE verified_at IS NOT NULL UNION SELECT id FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL UNION SELECT id FROM portfolio.privacy_requests WHERE state IN ('verified','closed')))",
 communication_events:"SELECT e.* FROM portfolio.communication_events e JOIN portfolio.communication_outbox o ON o.id=e.communication_id WHERE o.id IN (SELECT outbox_id FROM portfolio.message_replies) OR (o.purpose NOT IN ('booking_verify','booking_manage','contact_verify','privacy_verify') AND o.record_id IN (SELECT id FROM portfolio.consultations WHERE verified_at IS NOT NULL UNION SELECT id FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL UNION SELECT id FROM portfolio.privacy_requests WHERE state IN ('verified','closed')))",
 privacy_requests:"SELECT id,email_digest,private_cipher,request_kind,locale,state,NULL::text token_digest,token_expires_at,verified_at,closed_at,created_at,version FROM portfolio.privacy_requests WHERE state IN ('verified','closed')",
 audit_events:"SELECT * FROM portfolio.audit_events WHERE occurred_at>=now()-interval '12 months'",
 analytics_aggregate_metrics:"SELECT * FROM portfolio.analytics_aggregate_metrics WHERE day>=((now() AT TIME ZONE 'UTC')::date-interval '12 months')::date", // source's own bounded retention; no visitor data
};
export async function backupTableNames(tx:PoolClient){const rows=(await tx.query<{table_name:string}>(`SELECT table_name FROM information_schema.tables WHERE table_schema='portfolio' AND table_name=ANY($1)`,[[...durable,...optional]])).rows;const present=new Set(rows.map(r=>r.table_name));if(durable.some(x=>!present.has(x)))throw new Error('backup_schema_mismatch');return [...durable,...optional.filter(x=>present.has(x))];}
export async function backupSchemaHash(tx:PoolClient,names:readonly string[]){const rows=(await tx.query(`SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable FROM information_schema.columns WHERE table_schema='portfolio' AND table_name=ANY($1) ORDER BY table_name,ordinal_position`,[names])).rows;return sha(JSON.stringify(rows));}
export async function captureSnapshot(tx:PoolClient):Promise<Snapshot>{
 const names=await backupTableNames(tx),schemaHash=await backupSchemaHash(tx,names),sourceEnvironment=runtimeEnvironment();
 const checkpointAt=(await tx.query<{now:Date}>('SELECT transaction_timestamp() now')).rows[0].now.toISOString();
 const tables:Record<string,Row[]>={};let total=0,bytes=0;
 for(const name of names){const sql=tableSql[name]??('SELECT * FROM portfolio.'+name);const rows=(await tx.query<{data:string}>(`SELECT row_to_json(t)::text data FROM (${sql}) t ORDER BY row_to_json(t)::text LIMIT 50001`)).rows;total+=rows.length;if(rows.length>50000||total>100000)throw new Error('backup_scope_limit');tables[name]=rows.map(({data})=>{bytes+=Buffer.byteLength(data);if(bytes>32*1024*1024)throw new Error('backup_scope_limit');return JSON.parse(data) as Row});}
 const media:Snapshot['media']=[];
 const add=(key:string,hash:unknown,size:unknown)=>{if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||!Number.isInteger(Number(size))||Number(size)<1||Number(size)>15*1024*1024)throw new Error('backup_media_integrity_failed');media.push({key,hash,size:Number(size)})};
 for(const a of tables.editorial_assets){if(a.state!=='validated'&&a.state!=='retired')continue;if(!a.variants||!a.content_hash){if(a.state==='validated')throw new Error('backup_media_integrity_failed');continue;}const variants=a.variants as Record<string,{size:number;hash:string}>;for(const name of ['full','480','960','1600']){const v=variants[name];if(!v)throw new Error('backup_media_integrity_failed');add(sourceEnvironment+'/'+a.id+'/'+a.content_hash+'/'+name+'.webp',v.hash,v.size);}}
 for(const a of tables.cv_documents)add('cv-'+sourceEnvironment+'/'+a.id+'/'+a.content_hash+'/document.pdf',a.content_hash,a.byte_size);
 if(media.length>4000)throw new Error('backup_scope_limit');return {format:1,sourceEnvironment,checkpointAt,schemaHash,tables,media};
}
