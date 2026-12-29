import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {getPool,withTransaction} from '../lib/server/db';
import {exportIntentSchema} from '../lib/shared/phase5/exports';
import {encrypt} from '../lib/server/auth/crypto';
import {pruneExports,pruneAuditRetention} from '../lib/server/phase5/exports';
const pool=getPool();
after(()=>pool.end());
test('export intent allows only exact permitted domain fields and bounded reviewed scope',()=>{
 const v={scope:'contacts',from:'2026-01-01',to:'2026-02-01',fields:['reference','email'],purpose:'Necessary verified access request'};
 assert.equal(exportIntentSchema.safeParse(v).success,true);
 for(const bad of [{...v,fields:['email_digest']},{...v,fields:['password']},{...v,fields:['recovery_codes']},{...v,fields:['email','email']},{...v,purpose:''},{...v,scope:'all'},{...v,to:'2028-01-01'},{...v,from:'2026-02-30'}])assert.equal(exportIntentSchema.safeParse(bad).success,false,JSON.stringify(bad));
 assert.equal(exportIntentSchema.safeParse({...v,scope:'content',fields:['content'],purpose:''}).success,true);
 assert.equal(exportIntentSchema.safeParse({...v,scope:'content',fields:['email'],purpose:''}).success,false);
});
test('retention tombstone atomically scrubs matched encrypted export artifacts, grants and source references; expiry prunes unrelated files',async()=>{
 const owner=randomUUID(),first=randomUUID(),second=randomUUID(),ref=randomUUID(),other=randomUUID();
 const add=async(id:string,r:string)=>pool.query("INSERT INTO portfolio.export_jobs(id,owner_id,review_id,intent,purpose_cipher,snapshot_digest,record_ids,row_count,state,artifact_cipher,artifact_hash,byte_size) VALUES($1,$2,$3,'{\"scope\":\"contacts\"}',$4,$5,$6,1,'ready',$7,$5,10)",[id,owner,randomUUID(),encrypt('test-purpose', 'private'), 'a'.repeat(64),[r],encrypt('test-artifact','synthetic')]);
 await add(first,ref);await add(second,other);
 await pool.query("INSERT INTO portfolio.export_download_receipts(digest,job_id,owner_id,session_digest,exact_version,expires_at) VALUES($1,$2,$3,$1,1,now()+interval '60 seconds')",['b'.repeat(64),first,owner]);
 await pool.query("INSERT INTO portfolio.retention_ledger(record_id,record_kind,action) VALUES($1,'contact','purge')",[ref]);
 const r=(await pool.query("SELECT * FROM portfolio.export_jobs WHERE id=$1",[first])).rows[0];assert.equal(r.state,'expired');assert.equal(r.artifact_cipher,null);assert.equal(r.purpose_cipher,null);assert.deepEqual(r.record_ids,[]);assert.equal(r.safe_code,'retention_disposition');
 assert.equal((await pool.query('SELECT * FROM portfolio.export_download_receipts WHERE job_id=$1',[first])).rowCount,0);
 assert.equal((await pool.query('SELECT state FROM portfolio.export_jobs WHERE id=$1',[second])).rows[0].state,'ready');
 await pool.query("UPDATE portfolio.export_jobs SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1",[second]);
 await withTransaction(pruneExports);assert.equal((await pool.query('SELECT artifact_cipher FROM portfolio.export_jobs WHERE id=$1',[second])).rows[0].artifact_cipher,null);
 await pool.query('DELETE FROM portfolio.export_jobs WHERE owner_id=$1',[owner]);
});

test('age-bound service audit retention preserves active/recent alert evidence and immutable tombstones; arbitrary deletion remains prohibited',async()=>{
 const old=randomUUID(),recent=randomUUID(),active=randomUUID(),acknowledged=randomUUID(),resolved=randomUUID(),recentlyResolved=randomUUID(),tombstone=randomUUID();
 const audit=async(id:string,months:number)=>pool.query("INSERT INTO portfolio.audit_events(event_id,actor_scope,action,result_code,correlation_id,occurred_at) VALUES($1,'service','audit.synthetic','completed',$2,now()-($3::int*interval '1 month'))",[id,randomUUID(),months]);
 for(const id of [old,active,acknowledged,resolved,recentlyResolved])await audit(id,14);await audit(recent,11);
 const addAlert=async(source:string,state:string,resolvedMonths:number|null)=>{
  const id=randomUUID();await pool.query("INSERT INTO portfolio.operational_alerts(id,category,source_key,safe_code,source_event_id,state,created_at,last_seen_at,resolved_at) VALUES($1,'security',$2,'security_event',$3,$4,now()-interval '14 months',now()-interval '13 months',CASE WHEN $5::int IS NULL THEN NULL ELSE now()-($5::int*interval '1 month') END)",[id,'synthetic:'+source,source,state,resolvedMonths]);return id;
 };
 const alertActive=await addAlert(active,'open',null),alertAck=await addAlert(acknowledged,'acknowledged',null),alertOld=await addAlert(resolved,'resolved',13),alertRecent=await addAlert(recentlyResolved,'resolved',1);
 // Integration with Group C: an old terminal notice can retire with its
 // long-resolved alert; a recent or unsettled notice keeps the evidence.
 const heldNoticeEvent=randomUUID();await audit(heldNoticeEvent,14);const heldNoticeAlert=await addAlert(heldNoticeEvent,'resolved',13);
 async function notice(alert:string,old:boolean){const mail=randomUUID();await pool.query("INSERT INTO portfolio.email_outbox(id,purpose,payload_cipher,state,created_at,completed_at) VALUES($1,'operational_alert','synthetic-notice','accepted',now()-interval '14 months',CASE WHEN $2 THEN now()-interval '13 months' ELSE now() END)",[mail,old]);await pool.query("INSERT INTO portfolio.backup_alert_notices(alert_id,safe_code,outbox_id,created_at) VALUES($1,'security_event',$2,CASE WHEN $3 THEN now()-interval '13 months' ELSE now() END)",[alert,mail,old]);return mail}
 const agedNotice=await notice(alertOld,true),heldNotice=await notice(heldNoticeAlert,false);
 await assert.rejects(pool.query('DELETE FROM portfolio.backup_alert_notices WHERE alert_id=$1',[alertOld]),{code:'42501'});
 await pool.query("INSERT INTO portfolio.retention_ledger(id,record_id,record_kind,action,created_at) VALUES($1,$2,'contact','purge',now()-interval '14 months')",[tombstone,randomUUID()]);
 await assert.rejects(pool.query('DELETE FROM portfolio.audit_events WHERE event_id=$1',[recent]),{code:'42501'});
 await assert.rejects(pool.query('UPDATE portfolio.audit_events SET occurred_at=now() WHERE event_id=$1',[old]),{code:'42501'});
 await assert.rejects(pool.query('TRUNCATE portfolio.audit_events'),{code:'42501'});
 await assert.rejects(pool.query('DELETE FROM portfolio.operational_alerts WHERE id=$1',[alertActive]),{code:'42501'});
 await assert.rejects(pool.query('DELETE FROM portfolio.retention_ledger WHERE id=$1',[tombstone]),{code:'42501'});
 await assert.rejects(pool.query("SELECT * FROM portfolio.prune_minimized_audit('2050-01-01'::timestamptz)"),{code:'42883'});
 const result=await withTransaction(pruneAuditRetention);assert.ok(result.eventsRemoved>=2);assert.ok(result.alertsRemoved>=1);
 const events=(await pool.query('SELECT event_id FROM portfolio.audit_events WHERE event_id=ANY($1::uuid[])',[[old,recent,active,acknowledged,resolved,recentlyResolved,heldNoticeEvent]])).rows.map(v=>v.event_id).sort();
 assert.deepEqual(events,[recent,active,acknowledged,recentlyResolved,heldNoticeEvent].sort());
 const alerts=(await pool.query('SELECT id FROM portfolio.operational_alerts WHERE id=ANY($1::uuid[])',[[alertActive,alertAck,alertOld,alertRecent,heldNoticeAlert]])).rows.map(v=>v.id).sort();
 assert.deepEqual(alerts,[alertActive,alertAck,alertRecent,heldNoticeAlert].sort());
 assert.equal((await pool.query('SELECT count(*)::int n FROM portfolio.backup_alert_notices WHERE alert_id=$1',[alertOld])).rows[0].n,0);assert.equal((await pool.query('SELECT count(*)::int n FROM portfolio.backup_alert_notices WHERE alert_id=$1',[heldNoticeAlert])).rows[0].n,1);assert.equal((await pool.query('SELECT count(*)::int n FROM portfolio.email_outbox WHERE id=ANY($1::uuid[])',[[agedNotice,heldNotice]])).rows[0].n,2);
 assert.equal((await pool.query('SELECT action FROM portfolio.retention_ledger WHERE id=$1',[tombstone])).rows[0].action,'purge');
 assert.equal((await pool.query("SELECT proconfig::text cfg,prosecdef,proacl::text acl FROM pg_proc WHERE oid='portfolio.prune_minimized_audit()'::regprocedure")).rows[0].prosecdef,true);
 assert.equal((await withTransaction(pruneAuditRetention)).eventsRemoved,0);
});
