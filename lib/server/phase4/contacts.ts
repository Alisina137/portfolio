import 'server-only';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {checkDatabase,getPool,withTransaction} from '../db';
import {digest,encrypt,decrypt,randomToken} from '../auth/crypto';
import {configuredOrigin} from '../config';
import {AppError} from '../http';
import {normalizeSearch,type Locale} from '@/lib/shared/i18n';
import {contactSubmissionSchema,contactVerifySchema,inboxQuerySchema,triageSchema,replyDraftSchema,replyReviewSchema,replySendSchema,contactReplyScope,type ContactPayload,type ContactState,type DeliveryState,type InboxRow,type MessageDetail,type ReplyDraft,type ReplyHistory,type RelatedContact} from '@/lib/shared/phase4/contacts';
import {servicesPublicSchema} from '@/lib/shared/phase2/a';
import {enqueueCommunication,readCommunicationState,scrubCommunicationRecord,queueVerifiedContactNotice} from './communications';
import {requireGuestIntake} from './intake-policy';
const uuid=z.uuid(),missing=()=>new AppError('NOT_FOUND','messages.notFound'),stale=()=>new AppError('CONFLICT','messages.changed'),invalidLink=()=>new AppError('EXPIRED','contact.linkInvalid');
function parse<T>(schema:z.ZodType<T>,input:unknown):T{const p=schema.safeParse(input);if(!p.success)throw new AppError('INVALID_INPUT','contact.invalidFields',{fieldErrors:Object.fromEntries(p.error.issues.map(i=>[i.path.join('.')||'form','Check this field and its length.']))});return p.data}
type Row={id:string;client_digest:string;email_digest:string;payload_digest:string;payload_cipher:string;search_terms:string[];locale:Locale;state:ContactState;is_unread:boolean;archived_from:Exclude<ContactState,'unverified'|'archived'>|null;version:number;verified_at:Date|null;created_at:Date;updated_at:Date;expires_at:Date;last_verification_at:Date;closed_at:Date|null;reply_draft_cipher:string|null};
type ReplyRow={id:string;contact_id:string;contact_version:number;payload_cipher:string;outbox_id:string;state:DeliveryState;created_at:Date;completed_at:Date|null};
const contactKey=(id:string)=>'contacts:'+id;
const replyKey=(id:string)=>'contact-reply:'+id;
const draftKey=(id:string)=>'contact-draft:'+id;
function decode(r:Row):ContactPayload{return JSON.parse(decrypt(contactKey(r.id),r.payload_cipher))}
function draft(r:Row):ReplyDraft|null{return r.reply_draft_cipher?JSON.parse(decrypt(draftKey(r.id),r.reply_draft_cipher)):null}
function grams(value:string){const chars=[...normalizeSearch(value)];const len=Math.min(chars.length,3);const out=new Set<string>();for(let i=0;i+len<=chars.length&&len;i++)out.add(chars.slice(i,i+len).join(''));return [...out]}
function searchTerms(p:ContactPayload,reference:string){const all=new Set<string>();for(const field of [p.name,p.email,p.subject,reference]){const c=[...normalizeSearch(field)];for(const n of [1,2,3])for(let i=0;i+n<=c.length;i++)all.add(digest('contact-search',c.slice(i,i+n).join('')))}return [...all]}
const safeRef=(id:string)=>id.slice(0,8).toUpperCase();
async function audit(tx:PoolClient,action:string,id:string){await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['message.'+action,id,randomUUID()])}
async function throttle(tx:PoolClient,key:string,limit:number,minutes:number){const bucket=digest('contact-rate',key);await tx.query('DELETE FROM portfolio.contact_rate_buckets WHERE window_started<now()-interval \'2 hours\'');const r=(await tx.query<{attempts:number}>(`INSERT INTO portfolio.contact_rate_buckets(bucket,attempts) VALUES($1,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN portfolio.contact_rate_buckets.window_started<=now()-($2::int*interval '1 minute') THEN 1 ELSE portfolio.contact_rate_buckets.attempts+1 END,window_started=CASE WHEN portfolio.contact_rate_buckets.window_started<=now()-($2::int*interval '1 minute') THEN now() ELSE portfolio.contact_rate_buckets.window_started END RETURNING attempts`,[bucket,minutes])).rows[0];if(r.attempts>limit)throw new AppError('RATE_LIMITED','contact.rateLimited',{retryAfter:60})}
async function resolveRelated(tx:PoolClient,related:{kind:'project'|'service';id:string}|null|undefined,locale:Locale):Promise<RelatedContact|null>{
 if(!related)return null;
 if(related.kind==='project'){const result=(await tx.query<{title:string}>(`SELECT s.projection->>'title' AS title FROM portfolio.project_public_snapshots s JOIN portfolio.project_records r ON r.id=s.project_id WHERE s.locale=$1 AND s.project_id=$2 AND r.state='published' AND s.projection IS NOT NULL`,[locale,related.id])).rows[0];if(result?.title)return {...related,title:result.title};}
 else{const row=(await tx.query<{projection:unknown}>(`SELECT s.projection FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.locale=$1 AND r.kind='services' AND r.state='published' AND r.published_revision_id IS NOT NULL`,[locale])).rows[0];const p=servicesPublicSchema.safeParse(row?.projection),v=p.success?p.data.items.find(i=>i.id===related.id):undefined;if(v)return {...related,title:v.title};}
 throw new AppError('INVALID_INPUT','contact.relatedUnavailable',{fieldErrors:{related:'This context is no longer published. Choose None.'}});
}
function verificationMessage(locale:Locale,token:string){const link=configuredOrigin()+'/'+locale+'/contact/verify#token='+token;
 return locale==='fa'?{subject:'تأیید پیام شما',text:'برای تأیید ایمیل و ارسال پیام به صندوق خصوصی مالک، این لینک را باز کنید و تأیید پیام را انتخاب کنید. اگر این درخواست از شما نیست، نادیده بگیرید.\n'+link}:{subject:'Verify your contact message',text:'Open this link and explicitly verify your email before the message appears in the private owner inbox. Ignore this message if you did not request it.\n'+link};}
export async function submitContact(input:unknown,includeDeliveryId=false){await requireGuestIntake();const v=parse(contactSubmissionSchema,input);
 // Honeypot intentionally returns the identical neutral response and writes nothing.
 if(v.website)return {pending:true};
 await checkDatabase();return withTransaction(async tx=>{
  const key=digest('contact-client',v.clientKey),emailHash=digest('contact-email',v.email);await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
  const old=(await tx.query<Row>('SELECT * FROM portfolio.contact_submissions WHERE client_digest=$1 FOR UPDATE',[key])).rows[0];
  if(old?.verified_at)return {pending:true};
  const related=await resolveRelated(tx,v.related,v.locale),payload={name:v.name,email:v.email,subject:v.subject,message:v.message,related};
  const payloadHash=digest('contact-payload',JSON.stringify({locale:v.locale,...payload}));
  if(old&&old.payload_digest===payloadHash&&!v.resend&&old.expires_at>new Date()){
   if(!includeDeliveryId)return {pending:true};
   const mail=(await tx.query("SELECT id FROM portfolio.communication_outbox WHERE record_id=$1 AND record_version=$2 AND purpose='contact_verify' AND state='queued' ORDER BY created_at DESC LIMIT 1",[old.id,old.version])).rows[0];
   return {pending:true,deliveryId:mail?.id as string|undefined};
  }
  if(old&&old.payload_digest===payloadHash&&old.last_verification_at.getTime()>Date.now()-60_000)throw new AppError('RATE_LIMITED','contact.cooldown',{retryAfter:60});
  await throttle(tx,'global',150,60);await throttle(tx,'email:'+emailHash,5,60);await throttle(tx,'client:'+key,8,60);
  const id=old?.id??randomUUID(),version=old?old.version+1:1,expires=new Date(Date.now()+24*60*60*1000);
  const fields=[id,key,emailHash,payloadHash,encrypt(contactKey(id),JSON.stringify(payload)),searchTerms(payload,safeRef(id)),v.locale,version,expires];
  if(old){await tx.query(`UPDATE portfolio.contact_submissions SET email_digest=$3,payload_digest=$4,payload_cipher=$5,search_terms=$6,locale=$7,version=$8,expires_at=$9,last_verification_at=now(),updated_at=now() WHERE id=$1 AND client_digest=$2 AND verified_at IS NULL`,fields);await tx.query('UPDATE portfolio.contact_capabilities SET revoked_at=now() WHERE contact_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL',[id]);}
  else await tx.query(`INSERT INTO portfolio.contact_submissions(id,client_digest,email_digest,payload_digest,payload_cipher,search_terms,locale,version,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,fields);
  const token=randomToken();await tx.query(`INSERT INTO portfolio.contact_capabilities(digest,contact_id,purpose,contact_version,expires_at) VALUES($1,$2,'contact_verify',$3,$4)`,[digest('contact-verification',token),id,version,expires]);
  const mail=verificationMessage(v.locale,token);const outbound=await enqueueCommunication(tx,{key:'contact_verify:'+id+':'+version,purpose:'contact_verify',recipient:v.email,locale:v.locale,...mail,recordId:id,recordVersion:version,expiresAt:expires});
  return includeDeliveryId?{pending:true,deliveryId:outbound.id}:{pending:true};
 });
}
export async function contactVerificationStatus(input:unknown){
 const {clientKey}=parse(z.object({clientKey:z.uuid()}).strict(),input);await checkDatabase();
 const row=(await getPool().query("SELECT o.state,o.expires_at FROM portfolio.contact_submissions c JOIN portfolio.communication_outbox o ON o.record_id=c.id AND o.record_version=c.version AND o.purpose='contact_verify' WHERE c.client_digest=$1 ORDER BY o.created_at DESC LIMIT 1",[digest('contact-client',clientKey)])).rows[0];
 if(!row)return {state:'queued' as const};
 return {state:row.state==='queued'&&row.expires_at&&+row.expires_at<=Date.now()?'expired' as const:row.state as 'queued'|'accepted'|'failed'|'unknown'};
}
export async function verifyContact(input:unknown){const {token}=parse(contactVerifySchema,input);await checkDatabase();return withTransaction(async tx=>{
 const hashed=digest('contact-verification',token);const cap=(await tx.query<{contact_id:string;contact_version:number;expires_at:Date;consumed_at:Date|null;revoked_at:Date|null}>(`SELECT contact_id,contact_version,expires_at,consumed_at,revoked_at FROM portfolio.contact_capabilities WHERE digest=$1 AND purpose='contact_verify'`,[hashed])).rows[0];if(!cap||cap.revoked_at||cap.expires_at<=new Date())throw invalidLink();
 const row=(await tx.query<Row>('SELECT * FROM portfolio.contact_submissions WHERE id=$1 FOR UPDATE',[cap.contact_id])).rows[0];if(!row)throw invalidLink();
 const exact=(await tx.query<typeof cap>('SELECT contact_id,contact_version,expires_at,consumed_at,revoked_at FROM portfolio.contact_capabilities WHERE digest=$1 FOR UPDATE',[hashed])).rows[0];
 if(!exact||exact.revoked_at||exact.expires_at<=new Date())throw invalidLink();
 if(exact.consumed_at&&row.verified_at)return {confirmed:true};
 if(row.verified_at||row.version!==cap.contact_version||row.expires_at<=new Date()||exact.consumed_at)throw invalidLink();
 await tx.query('UPDATE portfolio.contact_capabilities SET consumed_at=now() WHERE digest=$1',[hashed]);await tx.query("UPDATE portfolio.contact_submissions SET verified_at=now(),state='unread',is_unread=true,version=version+1,updated_at=now() WHERE id=$1",[row.id]);
 await queueVerifiedContactNotice(tx);return {confirmed:true};
 });}
function inboxRow(r:Row):InboxRow{const p=decode(r);if(!r.verified_at||r.state==='unverified')throw missing();return {id:r.id,reference:safeRef(r.id),name:p.name,email:p.email,subject:p.subject,state:r.state,unread:r.is_unread,version:r.version,receivedAt:r.verified_at.toISOString(),closedAt:r.closed_at?.toISOString()??null,locale:r.locale}}
function cursor(text:string|undefined){if(!text)return null;try{const [date,id]=JSON.parse(Buffer.from(text,'base64url').toString('utf8'));if(typeof date!=='string'||!uuid.safeParse(id).success||!Number.isFinite(Date.parse(date)))throw Error();return {date:new Date(date),id}}catch{throw new AppError('INVALID_INPUT','messages.invalidCursor')}}
function encodeCursor(r:Row){return Buffer.from(JSON.stringify([r.verified_at?.toISOString(),r.id])).toString('base64url')}
export async function listContacts(input:unknown){const f=parse(inboxQuerySchema,input);await checkDatabase();const c=cursor(f.cursor),term=normalizeSearch(f.q);const cmp=f.sort==='newest'?'<':'>',order=f.sort==='newest'?'DESC':'ASC';
 const filters:Record<string,string>={unread:"is_unread AND state<>'archived'",active:"state<>'archived'",awaiting:"state IN ('unread','read','awaiting')",replied:"state='replied'",archived:"state='archived'"};
 const hashes=grams(term).map(g=>digest('contact-search',g));const pool=getPool();
 const result=await pool.query<Row>(`SELECT * FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL AND ${filters[f.filter]} AND ($1::timestamptz IS NULL OR (date_trunc('milliseconds',verified_at),id)${cmp}($1::timestamptz,$2::uuid)) AND search_terms @> $3::text[] ORDER BY date_trunc('milliseconds',verified_at) ${order},id ${order} LIMIT 201`,[c?.date??null,c?.id??null,hashes]);
 let last:Row|undefined,items:InboxRow[]=[];let more=false;
 for(const row of result.rows){if(items.length>=20){more=true;break}last=row;const item=inboxRow(row);if(!term||[item.name,item.email,item.subject,item.reference].some(s=>normalizeSearch(s).includes(term)))items.push(item)}
 if(result.rows.length===201)more=true;
 const exists=(await pool.query('SELECT 1 FROM portfolio.contact_submissions WHERE verified_at IS NOT NULL LIMIT 1')).rowCount;
 return {items,nextCursor:more&&last?encodeCursor(last):null,hasAny:!!exists};
}
async function locked(tx:PoolClient,id:string){if(!uuid.safeParse(id).success)throw missing();const r=(await tx.query<Row>('SELECT * FROM portfolio.contact_submissions WHERE id=$1 AND verified_at IS NOT NULL FOR UPDATE',[id])).rows[0];if(!r)throw missing();return r}
async function history(tx:PoolClient,r:Row):Promise<ReplyHistory[]>{const rows=(await tx.query<ReplyRow>('SELECT * FROM portfolio.message_replies WHERE contact_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100',[r.id])).rows;return Promise.all(rows.map(async row=>{const p=JSON.parse(decrypt(replyKey(row.id),row.payload_cipher)) as ReplyDraft;const state=await readCommunicationState(tx,row.outbox_id);return {id:row.id,...p,state:state.state,outboxId:row.outbox_id,createdAt:row.created_at.toISOString(),completedAt:row.completed_at?.toISOString()??null}}))}
async function detail(tx:PoolClient,r:Row):Promise<MessageDetail>{const p=decode(r);return {...inboxRow(r),message:p.message,related:p.related,draft:draft(r),replies:await history(tx,r)}}
export async function readContact(id:string){await checkDatabase();return withTransaction(async tx=>detail(tx,await locked(tx,id)))}
function exact(r:Row,v:number){if(r.version!==v)throw stale()}
async function latestReply(tx:PoolClient,id:string){return (await tx.query<ReplyRow>('SELECT * FROM portfolio.message_replies WHERE contact_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[id])).rows[0]}
async function guardReply(tx:PoolClient,r:Row){if(r.state==='archived')throw stale();const latest=await latestReply(tx,r.id);if(latest){const current=await readCommunicationState(tx,latest.outbox_id);if(current.state!=='accepted')throw new AppError('CONFLICT','messages.deliveryPending')}}
export async function triageContact(id:string,input:unknown){const {version,action,confirmed}=parse(triageSchema,input);await checkDatabase();return withTransaction(async tx=>{
 const r=await locked(tx,id);exact(r,version);let state=r.state,unread=r.is_unread,archived=r.archived_from;
 if(action==='archive'){if(!confirmed||r.state==='archived'||r.state==='unverified')throw stale();const last=await latestReply(tx,id);if(last){const s=await readCommunicationState(tx,last.outbox_id);if(s.state==='queued'||s.state==='unknown')throw new AppError('CONFLICT','messages.deliveryPending')};archived=r.state;state='archived'}
 else if(action==='restore'){if(!confirmed||r.state!=='archived'||!archived)throw stale();state=archived;archived=null}
 else{if(r.state==='archived')throw stale();if(action==='read'){unread=false;if(state==='unread')state='awaiting'}if(action==='unread'){unread=true;if(state!=='replied')state='unread'}if(action==='awaiting'){unread=false;if(state!=='replied')state='awaiting'}}
 const next=(await tx.query<Row>('UPDATE portfolio.contact_submissions SET state=$2,is_unread=$3,archived_from=$4,closed_at=CASE WHEN $5 THEN COALESCE(closed_at,now()) ELSE closed_at END,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,state,unread,archived,action==='archive'])).rows[0];await audit(tx,action,id);return detail(tx,next);
 });}
export async function saveReply(id:string,input:unknown){const v=parse(replyDraftSchema,input);await checkDatabase();return withTransaction(async tx=>{const r=await locked(tx,id);exact(r,v.version);await guardReply(tx,r);const next=(await tx.query<Row>('UPDATE portfolio.contact_submissions SET reply_draft_cipher=$2,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,encrypt(draftKey(id),JSON.stringify({subject:v.subject,text:v.text}))])).rows[0];return detail(tx,next)})}
export async function discardReply(id:string,input:unknown){const v=parse(replyReviewSchema,input);await checkDatabase();return withTransaction(async tx=>{const r=await locked(tx,id);exact(r,v.version);await guardReply(tx,r);const next=(await tx.query<Row>('UPDATE portfolio.contact_submissions SET reply_draft_cipher=NULL,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id])).rows[0];return detail(tx,next)})}
export async function reviewReply(id:string,input:unknown,session:string){const v=parse(replyReviewSchema,input);await checkDatabase();return withTransaction(async tx=>{const r=await locked(tx,id);exact(r,v.version);await guardReply(tx,r);const d=draft(r);if(!d||!r.reply_draft_cipher)throw new AppError('INVALID_INPUT','messages.noDraft');const token=randomToken();await tx.query('DELETE FROM portfolio.contact_reply_reviews WHERE expires_at<=now() OR consumed_at IS NOT NULL');await tx.query('DELETE FROM portfolio.contact_reply_reviews WHERE contact_id=$1 AND session_digest=$2',[id,digest('contact-review-session',session)]);await tx.query('INSERT INTO portfolio.contact_reply_reviews(digest,contact_id,exact_version,session_digest,draft_digest,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval \'5 minutes\')',[digest('contact-review',token),id,r.version,digest('contact-review-session',session),digest('contact-reply-draft',r.reply_draft_cipher)]);return {recipient:decode(r).email,...d,receipt:token,version:r.version,scope:contactReplyScope(id,r.version)}})}
export async function sendReply(id:string,input:unknown,session:string,fresh:(tx:PoolClient,scope:string,proof:string)=>Promise<unknown>){const v=parse(replySendSchema,input);await checkDatabase();return withTransaction(async tx=>{await fresh(tx,contactReplyScope(id,v.version),v.proof);const r=await locked(tx,id);exact(r,v.version);await guardReply(tx,r);const d=draft(r);if(!d||!r.reply_draft_cipher)throw stale();const receipt=await tx.query('UPDATE portfolio.contact_reply_reviews SET consumed_at=now() WHERE digest=$1 AND contact_id=$2 AND exact_version=$3 AND session_digest=$4 AND draft_digest=$5 AND expires_at>now() AND consumed_at IS NULL RETURNING digest',[digest('contact-review',v.receipt),id,r.version,digest('contact-review-session',session),digest('contact-reply-draft',r.reply_draft_cipher)]);if(!receipt.rowCount)throw new AppError('CONFLICT','messages.reviewExpired');
 const replyId=randomUUID(),out=await enqueueCommunication(tx,{key:'contact_reply:'+id+':'+r.version,purpose:'contact_reply',recipient:decode(r).email,locale:r.locale,...d,recordId:id,recordVersion:r.version});
 await tx.query('INSERT INTO portfolio.message_replies(id,contact_id,contact_version,payload_cipher,outbox_id,state) VALUES($1,$2,$3,$4,$5,$6)',[replyId,id,r.version,encrypt(replyKey(replyId),JSON.stringify(d)),out.id,out.state]);
 const next=(await tx.query<Row>('UPDATE portfolio.contact_submissions SET version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id])).rows[0];await audit(tx,'reply_queued',id);return detail(tx,next);
 });}
export async function contactCommunicationStillCurrent(tx:PoolClient,input:{purpose:string;recordId:string;recordVersion:number|null}){if(input.purpose==='contact_verify'){return !!(await tx.query("SELECT 1 FROM portfolio.contact_submissions WHERE id=$1 AND version=$2 AND verified_at IS NULL AND expires_at>now() FOR UPDATE",[input.recordId,input.recordVersion])).rowCount}if(input.purpose==='contact_reply'){return !!(await tx.query(`SELECT 1 FROM portfolio.message_replies m JOIN portfolio.contact_submissions c ON c.id=m.contact_id WHERE c.id=$1 AND c.verified_at IS NOT NULL AND c.state<>'archived' AND m.contact_version=$2 AND m.state<>'accepted' AND NOT EXISTS(SELECT 1 FROM portfolio.message_replies n WHERE n.contact_id=m.contact_id AND n.contact_version>m.contact_version) FOR UPDATE OF c`,[input.recordId,input.recordVersion])).rowCount}return false}
export async function applyContactCommunicationOutcome(tx:PoolClient,input:{recordId:string;outboxId:string;state:'accepted'|'failed'|'unknown'}){const r=(await tx.query<Row>('SELECT * FROM portfolio.contact_submissions WHERE id=$1 AND verified_at IS NOT NULL FOR UPDATE',[input.recordId])).rows[0];if(!r)return;const changed=await tx.query("UPDATE portfolio.message_replies SET state=$3,completed_at=now() WHERE contact_id=$1 AND outbox_id=$2 AND state IS DISTINCT FROM $3 RETURNING contact_version",[r.id,input.outboxId,input.state]);if(!changed.rowCount)return;if(input.state==='accepted'){await tx.query(`UPDATE portfolio.contact_submissions SET state=CASE WHEN state='archived' THEN state ELSE 'replied' END,archived_from=CASE WHEN state='archived' THEN 'replied' ELSE archived_from END,closed_at=COALESCE(closed_at,now()),reply_draft_cipher=NULL,version=version+1,updated_at=now() WHERE id=$1`,[r.id])}else await tx.query('UPDATE portfolio.contact_submissions SET version=version+1,updated_at=now() WHERE id=$1',[r.id]);}
export async function purgeContact(tx:PoolClient,id:string){await tx.query('DELETE FROM portfolio.contact_submissions WHERE id=$1',[id]);await scrubCommunicationRecord(tx,id)}
