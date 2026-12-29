import 'server-only';
import {randomUUID,createHash} from 'node:crypto';
import {getPool,withTransaction} from '../db';
import {digest,encrypt,decrypt,checkedEmail,randomToken} from '../auth/crypto';
import {configuredOrigin,runtimeEnvironment} from '../config';
import {AppError} from '../http';
import {enqueueCommunication,scrubCommunicationRecord,communicationMode} from './communications';
import type {PoolClient} from 'pg';
const invalid=()=>new AppError('INVALID_INPUT','privacy.invalid');
const conflict=()=>new AppError('CONFLICT','privacy.changed');
const notFound=()=>new AppError('NOT_FOUND','privacy.notFound');
const uuid=(s:string)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
type RequestKind='access'|'correction'|'delete';
export async function requestPrivacy(input:{email:string,locale:'en'|'fa',kind:RequestKind,details:string}){
 if(communicationMode()==='disabled')throw new AppError('UNAVAILABLE','privacy.deliveryUnavailable');
 const email=checkedEmail(input.email);if(!['en','fa'].includes(input.locale)||!['access','correction','delete'].includes(input.kind)||typeof input.details!=='string'||input.details.length>2000)throw invalid();
 const id=randomUUID(),token=randomToken();
 await withTransaction(async tx=>{
  const key=digest('privacy-rate',email);const global=digest('privacy-rate','global-window');const overall=(await tx.query<{count:number}>("INSERT INTO portfolio.privacy_rate(subject_digest,window_at,count) VALUES($1,date_trunc('hour',now()),1) ON CONFLICT(subject_digest,window_at) DO UPDATE SET count=portfolio.privacy_rate.count+1 RETURNING count",[global])).rows[0];if(overall.count>100)throw new AppError('RATE_LIMITED','privacy.rateLimited',{retryAfter:3600});const r=(await tx.query<{count:number}>("INSERT INTO portfolio.privacy_rate(subject_digest,window_at,count) VALUES($1,date_trunc('hour',now()),1) ON CONFLICT(subject_digest,window_at) DO UPDATE SET count=portfolio.privacy_rate.count+1 RETURNING count",[key])).rows[0];
  if(r.count>3)throw new AppError('RATE_LIMITED','privacy.rateLimited',{retryAfter:3600});
  await tx.query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,token_digest,token_expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '30 minutes')",[id,digest('privacy-email',email),encrypt('privacy:'+id,JSON.stringify({email,details:input.details.trim()})),input.kind,input.locale,digest('privacy-token',token)]);
  const link=configuredOrigin()+'/'+input.locale+'/privacy/request#token='+token,fa=input.locale==='fa';
  await enqueueCommunication(tx,{key:'privacy_verify:'+id,purpose:'privacy_verify',recipient:email,locale:input.locale,subject:fa?'تأیید درخواست حریم خصوصی':'Verify your privacy request',text:fa?'برای تأیید درخواست خود این پیوند را باز کنید. اعتبار: ۳۰ دقیقه.\n'+link:'Open this link to explicitly verify your privacy request. It expires in 30 minutes.\n'+link,recordId:id,recordVersion:1,expiresAt:new Date(Date.now()+30*60*1000)});
 });
 return {accepted:true};
}
export async function verifyPrivacy(token:string){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw invalid();
 const result=await withTransaction(async tx=>{const r=await tx.query("UPDATE portfolio.privacy_requests SET state='verified',token_digest=NULL,verified_at=now(),version=version+1 WHERE token_digest=$1 AND token_expires_at>now() AND state='unverified' RETURNING id",[digest('privacy-token',token)]);return !!r.rowCount;});
 if(!result)throw new AppError('EXPIRED','privacy.linkExpired');return {verified:true};
}
type Kind='consultation'|'contact'|'privacy_request';
type Raw={id:string,kind:Kind,state:string,version:number,closed_at:Date|null,created_at:Date,due_at:Date|null,extension:Date|null};
const union=`SELECT c.id,'consultation'::text kind,c.state,c.version,c.closed_at,c.created_at,coalesce(c.retention_due,c.closed_at+interval '12 months') due_at FROM portfolio.consultations c WHERE c.state<>'purged' AND c.verified_at IS NOT NULL AND c.closed_at IS NOT NULL
 UNION ALL SELECT c.id,'contact',c.state,c.version,c.closed_at,c.created_at,c.closed_at+interval '12 months' FROM portfolio.contact_submissions c WHERE c.verified_at IS NOT NULL AND c.closed_at IS NOT NULL
 UNION ALL SELECT p.id,'privacy_request',p.state,p.version,p.closed_at,p.created_at,p.closed_at+interval '12 months' FROM portfolio.privacy_requests p WHERE p.state='closed'`;
function dto(r:Raw){const due=r.due_at?Math.max(+r.due_at,r.extension?+r.extension:0):null;return {id:r.id,kind:r.kind,state:r.state,version:r.version,closedAt:r.closed_at?.toISOString()??null,dueAt:due===null?null:new Date(due).toISOString(),extension:r.extension?.toISOString()??null,eligible:due!==null&&due<=Date.now()};}
export type RetentionRecord=ReturnType<typeof dto>;
const retentionQuery=`SELECT s.*,(SELECT max(effective_until) FROM portfolio.retention_ledger r WHERE r.record_id=s.id AND r.record_kind=s.kind AND action='extend') extension FROM (${union}) s WHERE NOT EXISTS(SELECT 1 FROM portfolio.retention_ledger r WHERE r.record_id=s.id AND r.record_kind=s.kind AND action IN ('purge','expired_unverified'))`;
export async function listRetention(page=0){const r=await getPool().query<Raw>(retentionQuery+' ORDER BY due_at NULLS LAST,id LIMIT 51 OFFSET $1',[page*50]);return {items:r.rows.slice(0,50).map(dto),hasNext:r.rows.length>50};}
type PrivacyRow={id:string,private_cipher:string|null,state:'unverified'|'verified'|'closed'|'expired',request_kind:RequestKind,locale:'en'|'fa',version:number,created_at:Date,verified_at:Date|null,closed_at:Date|null};
function requestDto(r:PrivacyRow){const p=r.private_cipher?JSON.parse(decrypt('privacy:'+r.id,r.private_cipher)) as {email:string,details:string}:null;return {id:r.id,kind:r.request_kind,state:r.state,version:r.version,createdAt:r.created_at.toISOString(),verifiedAt:r.verified_at?.toISOString()??null,email:p?.email??null,details:p?.details??null};}
export async function listPrivacyRequests(page=0){const r=await getPool().query<Pick<PrivacyRow,'id'|'request_kind'|'state'|'version'|'created_at'|'verified_at'>>("SELECT id,request_kind,state,version,created_at,verified_at FROM portfolio.privacy_requests WHERE state='verified' ORDER BY created_at DESC LIMIT 51 OFFSET $1",[page*50]);return {items:r.rows.slice(0,50).map(v=>({id:v.id,kind:v.request_kind,state:v.state,version:v.version,createdAt:v.created_at.toISOString(),verifiedAt:v.verified_at?.toISOString()??null})),hasNext:r.rows.length>50};}
export async function retentionDetail(id:string){if(!uuid(id))throw notFound();const r=(await getPool().query<Raw>(retentionQuery+' AND s.id=$1',[id])).rows[0];if(r)return {record:dto(r),request:null,related:[]};const p=(await getPool().query<PrivacyRow>("SELECT * FROM portfolio.privacy_requests WHERE id=$1 AND state='verified'",[id])).rows[0];if(!p)throw notFound();const request=requestDto(p);if(!request.email)throw notFound();
 const related=(await getPool().query<{id:string,kind:string,state:string,closedAt:Date|null}>(`SELECT id,'consultation' kind,state,closed_at AS "closedAt" FROM portfolio.consultations WHERE email_digest=$1 AND verified_at IS NOT NULL AND state<>'purged'
 UNION ALL SELECT id,'contact',state,closed_at FROM portfolio.contact_submissions WHERE email_digest=$2 AND verified_at IS NOT NULL`,[digest('booking-address:'+runtimeEnvironment(),request.email),digest('contact-email',request.email)])).rows.map(r=>({...r,closedAt:r.closedAt?.toISOString()??null}));return {record:null,request,related};}
type Hooks={lockBookingCapacity:(tx:PoolClient)=>Promise<unknown>,purgeConsultation:(tx:PoolClient,id:string)=>Promise<void>,purgeContact:(tx:PoolClient,id:string)=>Promise<void>};
type MutateInput={id:string,kind:Kind,version:number,action:'extend'|'purge',days?:number,reason?:string};
export function retentionScope(input:MutateInput){return 'privacy.'+input.action+':'+input.kind+':'+input.id+':'+input.version+':'+(input.days??0)+':'+digestScope(input.reason??'');}
function digestScope(s:string){return createHash('sha256').update(s).digest('hex');}
export async function mutateRetention(tx:PoolClient,input:MutateInput,hooks:Hooks){
 if(!uuid(input.id)||!['consultation','contact','privacy_request'].includes(input.kind)||!Number.isSafeInteger(input.version)||!['extend','purge'].includes(input.action))throw invalid();
 // Lock the booking lifecycle's shared capacity gate before consultation rows.
 if(input.kind==='consultation')await hooks.lockBookingCapacity(tx);
 const table=input.kind==='consultation'?'consultations':input.kind==='contact'?'contact_submissions':'privacy_requests';
 const locked=(await tx.query(`SELECT id,version FROM portfolio.${table} WHERE id=$1 FOR UPDATE`,[input.id])).rows[0];if(!locked||locked.version!==input.version)throw conflict();
 const row=(await tx.query<Raw>(retentionQuery+' AND s.id=$1 AND s.kind=$2',[input.id,input.kind])).rows[0];if(!row||!row.closed_at||!row.due_at)throw conflict();
 if(input.action==='extend'){
  if(!Number.isInteger(input.days)||input.days!<1||input.days!>180||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000)throw invalid();
  const extension=new Date(Math.max(+row.due_at,row.extension?+row.extension:0,Date.now())+input.days!*86400000);if(+extension>+row.due_at+365*86400000)throw conflict();
  const eid=randomUUID();await tx.query("INSERT INTO portfolio.retention_ledger(id,record_id,record_kind,action,effective_until,reason_digest) VALUES($1,$2,$3,'extend',$4,$5)",[eid,input.id,input.kind,extension,digest('retention-reason',input.reason.trim())]);
  await tx.query(`UPDATE portfolio.${table} SET version=version+1 WHERE id=$1`,[input.id]);
 }else{
  if(!dto(row).eligible)throw conflict();
  await scrubCommunicationRecord(tx,input.id);
  if(input.kind==='consultation')await hooks.purgeConsultation(tx,input.id);else if(input.kind==='contact')await hooks.purgeContact(tx,input.id);else await tx.query("UPDATE portfolio.privacy_requests SET state='expired',private_cipher=NULL,email_digest=repeat('0',64),token_digest=NULL,version=version+1 WHERE id=$1",[input.id]);
  await tx.query("INSERT INTO portfolio.retention_ledger(record_id,record_kind,action) VALUES($1,$2,'purge')",[input.id,input.kind]);
 }
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['privacy.'+input.action,input.id,randomUUID()]);
 return {completed:true};
}
export async function closePrivacyRequest(tx:PoolClient,id:string,version:number){if(!uuid(id)||!Number.isSafeInteger(version))throw invalid();const r=await tx.query<PrivacyRow>("UPDATE portfolio.privacy_requests SET state='closed',closed_at=now(),version=version+1 WHERE id=$1 AND version=$2 AND state='verified' RETURNING *",[id,version]);if(!r.rowCount)throw conflict();
 const row=r.rows[0],payload=row.private_cipher?JSON.parse(decrypt('privacy:'+id,row.private_cipher)) as {email:string}:null;if(payload){const fa=row.locale==='fa';await enqueueCommunication(tx,{key:'privacy-closed:'+id+':'+row.version,purpose:'privacy_status',recordId:id,recordVersion:row.version,recipient:payload.email,locale:row.locale,subject:fa?'به‌روزرسانی درخواست حریم خصوصی':'Privacy request update',text:fa?'درخواست تأییدشده شما بررسی و بسته شده است. برای پرسش بیشتر از مسیر تماس استفاده کنید.':'Your verified privacy request has been reviewed and closed. Use the contact form for further questions.'});}
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner','privacy.request_closed',$1,'success',$2)",[id,randomUUID()]);return {completed:true};}
export async function privacyCommunicationStillCurrent(tx:PoolClient,input:{purpose:string,recordId:string,recordVersion:number|null}){const r=(await tx.query("SELECT state,version,token_expires_at FROM portfolio.privacy_requests WHERE id=$1 FOR UPDATE",[input.recordId])).rows[0];return !!r&&r.version===input.recordVersion&&(input.purpose==='privacy_status'?r.state==='closed':r.state==='unverified'&&+r.token_expires_at>Date.now());}
export async function purgeUnverified(tx:PoolClient,hooks:Hooks){
 let count=0;await hooks.lockBookingCapacity(tx);
 const bookings=await tx.query("SELECT id FROM portfolio.consultations WHERE verified_at IS NULL AND state='unverified' AND created_at<=now()-interval '24 hours' LIMIT 100 FOR UPDATE SKIP LOCKED");
 for(const r of bookings.rows){await scrubCommunicationRecord(tx,r.id);await hooks.purgeConsultation(tx,r.id);await tx.query("INSERT INTO portfolio.retention_ledger(record_id,record_kind,action) VALUES($1,'consultation','expired_unverified') ON CONFLICT DO NOTHING",[r.id]);count++;}
 const messages=await tx.query("SELECT id FROM portfolio.contact_submissions WHERE verified_at IS NULL AND expires_at<=now() LIMIT 100 FOR UPDATE SKIP LOCKED");
 for(const r of messages.rows){await scrubCommunicationRecord(tx,r.id);await hooks.purgeContact(tx,r.id);await tx.query("INSERT INTO portfolio.retention_ledger(record_id,record_kind,action) VALUES($1,'contact','expired_unverified') ON CONFLICT DO NOTHING",[r.id]);count++;}
 const requests=await tx.query("SELECT id FROM portfolio.privacy_requests WHERE state='unverified' AND created_at<=now()-interval '24 hours' LIMIT 100 FOR UPDATE SKIP LOCKED");
 for(const r of requests.rows){await scrubCommunicationRecord(tx,r.id);await tx.query("UPDATE portfolio.privacy_requests SET private_cipher=NULL,email_digest=repeat('0',64),token_digest=NULL,state='expired',version=version+1 WHERE id=$1",[r.id]);await tx.query("INSERT INTO portfolio.retention_ledger(record_id,record_kind,action) VALUES($1,'privacy_request','expired_unverified') ON CONFLICT DO NOTHING",[r.id]);count++;}
 await tx.query("DELETE FROM portfolio.privacy_rate WHERE window_at<now()-interval '48 hours'");return count;
}
