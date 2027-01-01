import 'server-only';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {encrypt,decrypt,digest,checkedEmail} from '../auth/crypto';
import {AppError} from '../http';
import {configuredOrigin,runtimeEnvironment} from '../config';
import {productionGmailReady,singleMailbox,contactOwnerNotice,approvedContactOwnerNotice} from '@/lib/shared/production-providers';
import {getPool,withTransaction} from '../db';
import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import path from 'node:path';
export type CommunicationPurpose='booking_verify'|'booking_status'|'booking_reminder'|'booking_manage'|'contact_verify'|'contact_reply'|'privacy_verify'|'privacy_status';
export type CommunicationState='queued'|'accepted'|'failed'|'unknown';
export type CommunicationInput={key:string,purpose:CommunicationPurpose,recipient:string,locale:'en'|'fa',subject:string,text:string,recordId:string,recordVersion?:number,dueAt?:Date,expiresAt?:Date};
type Payload={recipient:string,locale:'en'|'fa',subject:string,text:string};
type Row={id:string,purpose:CommunicationPurpose,record_id:string,record_version:number|null,payload_cipher:string|null,payload_digest:string,state:CommunicationState,disposition:string,version:number,attempts:number,due_at:Date,expires_at:Date|null,lease_id:string|null,lease_until:Date|null,created_at:Date,completed_at:Date|null};
const invalid=()=>new AppError('INVALID_INPUT','communications.invalid');
const conflict=()=>new AppError('CONFLICT','communications.changed');
const purposes=new Set<CommunicationPurpose>(['booking_verify','booking_status','booking_reminder','booking_manage','contact_verify','contact_reply','privacy_verify','privacy_status']);
const uuid=(s:string)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
async function event(tx:PoolClient,id:string,outcome:string,mode:string){await tx.query('INSERT INTO portfolio.communication_events(communication_id,outcome,mode) VALUES($1,$2,$3)',[id,outcome,mode]);}
export async function enqueueCommunication(tx:PoolClient,input:CommunicationInput):Promise<{id:string,state:CommunicationState}>{
 if(!uuid(input.recordId)||!purposes.has(input.purpose)||!['en','fa'].includes(input.locale)||typeof input.key!=='string'||!input.key||input.key.length>500||typeof input.subject!=='string'||!input.subject.trim()||input.subject.length>200||/[\r\n]/.test(input.subject)||typeof input.text!=='string'||!input.text.trim()||Buffer.byteLength(input.text)>64000||input.recordVersion!==undefined&&(!Number.isSafeInteger(input.recordVersion)||input.recordVersion<0))throw invalid();
 const due=input.dueAt??new Date(),expires=input.expiresAt??null;if(!Number.isFinite(+due)||expires&&(!Number.isFinite(+expires)||+expires<=+due))throw invalid();
 const payload:Payload={recipient:checkedEmail(input.recipient),locale:input.locale,subject:input.subject,text:input.text};
 const encoded=JSON.stringify(payload),key=digest('communication-key',input.key),payloadHash=digest('communication-payload',JSON.stringify([input.purpose,input.recordId,input.recordVersion??null,encoded]));
 const id=randomUUID();
 const fresh=await tx.query<Row>('INSERT INTO portfolio.communication_outbox(id,dedup_key,purpose,record_id,record_version,payload_cipher,payload_digest,due_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(dedup_key) DO NOTHING RETURNING *',[id,key,input.purpose,input.recordId,input.recordVersion??null,encrypt('communication:'+id,encoded),payloadHash,due,expires]);
 if(fresh.rowCount){await event(tx,id,'queued','internal');return {id,state:'queued'};}
 const r=(await tx.query<Row>('SELECT * FROM portfolio.communication_outbox WHERE dedup_key=$1',[key])).rows[0];
 if(!r||r.payload_digest!==payloadHash)throw conflict();return {id:r.id,state:r.state};
}
export async function readCommunicationState(tx:PoolClient,id:string):Promise<{id:string,state:CommunicationState}>{if(!uuid(id))throw invalid();const r=(await tx.query<{id:string,state:CommunicationState}>('SELECT id,state FROM portfolio.communication_outbox WHERE id=$1',[id])).rows[0];if(!r)throw new AppError('NOT_FOUND','communications.notFound');return r;}
type SendResult={state:'accepted'|'failed'|'unknown',mode:'local'|'gmail',retryable?:boolean};
export type CommunicationSender=(payload:Payload,id:string)=>Promise<SendResult>;
export function communicationMode(){const env=runtimeEnvironment();if((env==='development'||env==='test')&&process.env.PORTFOLIO_MAIL_MODE==='local'&&process.env.PORTFOLIO_MAIL_SINK_DIRECTORY)return 'local';if(env==='development'&&process.env.PORTFOLIO_MAIL_MODE==='gmail-dev'&&process.env.PORTFOLIO_GMAIL_DEV_APPROVED==='true'&&process.env.PORTFOLIO_GMAIL_CLIENT_ID&&process.env.PORTFOLIO_GMAIL_CLIENT_SECRET&&process.env.PORTFOLIO_GMAIL_REFRESH_TOKEN&&process.env.PORTFOLIO_GMAIL_TEST_RECIPIENT&&process.env.PORTFOLIO_GMAIL_SENDER)return 'gmail';if(productionGmailReady())return 'gmail';return 'disabled';}
async function localSender(payload:Payload,id:string):Promise<SendResult>{
 const dir=process.env.PORTFOLIO_MAIL_SINK_DIRECTORY;if(!dir||communicationMode()!=='local')return {state:'failed',mode:'local'};
 const output=path.join(dir,id+'.json'),bytes=JSON.stringify({...payload,communicationId:id,mode:'local'})+'\n';
 try{await mkdir(dir,{recursive:true,mode:0o700});await writeFile(output,bytes,{mode:0o600,flag:'wx'});return {state:'accepted',mode:'local'};}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST'){try{if(await readFile(output,'utf8')===bytes)return {state:'accepted',mode:'local'};}catch{}return {state:'unknown',mode:'local'};}return {state:'unknown',mode:'local'};}
}
async function gmailSender(payload:Payload,id:string):Promise<SendResult>{
 if(communicationMode()!=='gmail'||!singleMailbox(payload.recipient)||runtimeEnvironment()!=='production'&&payload.recipient!==process.env.PORTFOLIO_GMAIL_TEST_RECIPIENT?.trim().toLowerCase())return {state:'failed',mode:'gmail'};
 return sendGmailPayload(payload,id);
}
/** Explicit owner-approved one-recipient provider test; no app DB, no release flags, no arbitrary payload. */
export async function sendGmailProductionSmoke(recipient:string,confirmed:boolean){
 if(!confirmed||process.env.PORTFOLIO_GMAIL_SMOKE_APPROVED!=='true'||process.env.PORTFOLIO_RELEASE_APPROVED==='true'||runtimeEnvironment()==='production'||!singleMailbox(recipient)||recipient!==process.env.PORTFOLIO_GMAIL_TEST_RECIPIENT?.trim().toLowerCase())throw new AppError('FORBIDDEN','communications.smokeNotApproved');
 return sendGmailPayload({recipient,locale:'en',subject:'Portfolio production email verification',text:'This is a single owner-approved synthetic delivery test. No booking was created, no client data was sent, and the portfolio has not been released.'},randomUUID());
}
async function sendGmailPayload(payload:Payload,id:string):Promise<SendResult>{
 if(!singleMailbox(payload.recipient)||!process.env.PORTFOLIO_GMAIL_CLIENT_ID||!process.env.PORTFOLIO_GMAIL_CLIENT_SECRET||!process.env.PORTFOLIO_GMAIL_REFRESH_TOKEN)return {state:'failed',mode:'gmail'};
 const sender=process.env.PORTFOLIO_GMAIL_SENDER!;if(!singleMailbox(sender)||typeof payload.subject!=='string'||!payload.subject.trim()||payload.subject.length>200||/[\r\n]/.test(payload.subject)||typeof payload.text!=='string'||!payload.text.trim()||Buffer.byteLength(payload.text)>64000)return {state:'failed',mode:'gmail'};
 let token:string;try{const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:process.env.PORTFOLIO_GMAIL_CLIENT_ID!,client_secret:process.env.PORTFOLIO_GMAIL_CLIENT_SECRET!,refresh_token:process.env.PORTFOLIO_GMAIL_REFRESH_TOKEN!,grant_type:'refresh_token'}),redirect:'error',signal:AbortSignal.timeout(6000)});if(!r.ok)return {state:'failed',mode:'gmail',retryable:r.status===429||r.status>=500};const t=await r.json();if(typeof t.access_token!=='string')return {state:'failed',mode:'gmail'};token=t.access_token;}catch{return {state:'failed',mode:'gmail',retryable:true};}
 const mime=['From: '+sender,'To: '+payload.recipient,'Date: '+new Date().toUTCString(),'Subject: =?UTF-8?B?'+Buffer.from(payload.subject).toString('base64')+'?=','MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','Message-ID: <'+id+'@'+sender.split('@')[1]+'>','',Buffer.from(payload.text).toString('base64').match(/.{1,76}/g)!.join('\r\n')].join('\r\n');
 try{const r=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({raw:Buffer.from(mime).toString('base64url')}),redirect:'error',signal:AbortSignal.timeout(6000)});if(r.ok){const v=await r.json();return {state:typeof v.id==='string'&&v.id?'accepted':'unknown',mode:'gmail'};}if([400,401,403,404,429].includes(r.status))return {state:'failed',mode:'gmail',retryable:r.status===429};return {state:'unknown',mode:'gmail'};}catch{return {state:'unknown',mode:'gmail'};}
}
export const configuredSender:CommunicationSender=async(payload,id)=>communicationMode()==='local'?localSender(payload,id):communicationMode()==='gmail'?gmailSender(payload,id):{state:'failed',mode:'gmail'};
/** Legacy owner security/email notices use their own durable queue. Claim to
 * unknown BEFORE provider I/O: a lost acknowledgement must never resend a link. */
/** Called only inside the verified-contact transition transaction. Replays never enqueue twice.
 * Reuse the existing owner notification queue; local delivery stays in the private sink. */
export async function queueVerifiedContactNotice(tx:PoolClient){
 const mode=communicationMode(),env=runtimeEnvironment();
 const recipient=env==='production'&&productionGmailReady()?process.env.PORTFOLIO_GMAIL_SENDER:mode==='local'&&env!=='production'?'portfolio-notifications@test.invalid':undefined;
 if(!recipient)return false;
 const notice=contactOwnerNotice(configuredOrigin(),recipient);if(!notice)throw invalid();
 const id=randomUUID();
 await tx.query('INSERT INTO portfolio.email_outbox(id,purpose,payload_cipher) VALUES($1,$2,$3)',[id,notice.purpose,encrypt('outbox:'+id,JSON.stringify(notice))]);
 return true;
}
type OwnerMailRow={id:string;purpose:string;payload_cipher:string;created_at:Date};
async function ownerMailPayload(tx:PoolClient,row:OwnerMailRow):Promise<Payload|null>{
 const p=JSON.parse(decrypt('outbox:'+row.id,row.payload_cipher)) as {recipient?:unknown;purpose?:unknown;link?:unknown;subject?:unknown;text?:unknown};
 if(!singleMailbox(p.recipient)||p.purpose!==row.purpose)return null;
 if(row.purpose==='contact_notification'){
  // Send only to the owner-approved dedicated mailbox already used by production Gmail.
  const notice=approvedContactOwnerNotice(p,configuredOrigin(),process.env.PORTFOLIO_GMAIL_SENDER);
  return notice?{recipient:notice.recipient,locale:notice.locale,subject:notice.subject,text:notice.text}:null;
 }
 if(row.purpose==='operational_alert'){
  if(typeof p.subject!=='string'||typeof p.text!=='string'||p.subject.length>200||/[\r\n]/.test(p.subject)||Buffer.byteLength(p.text)>64000)return null;
  return {recipient:p.recipient,subject:p.subject,text:p.text,locale:'en'};
 }
 const definitions:Record<string,{route:string;subject:string;body:string;challenge?:string}>={
  'password-reset':{route:'/admin/reset-password',subject:'Reset your portfolio admin password',body:'You requested an administrator password reset. Use this private link within 30 minutes. If you did not request this, ignore it.',challenge:'reset-link'},
  'verify-new-email':{route:'/admin/settings/email/verify',subject:'Verify your new portfolio admin email',body:'Confirm your new administrator email within 30 minutes. If you did not request this, ignore it.',challenge:'email-link'},
  'email-changed':{route:'/admin/sign-in',subject:'Portfolio admin email changed',body:'The administrator email was changed. If unexpected, use your offline recovery procedure.'},
  'password-changed':{route:'/admin/sign-in',subject:'Portfolio admin password changed',body:'The administrator password was changed. If unexpected, use your offline recovery procedure.'}
 };
 const def=definitions[row.purpose];if(!def||typeof p.link!=='string')return null;
 const url=new URL(p.link),origin=configuredOrigin();if(url.origin!==origin||url.pathname!==def.route||url.search||url.username||url.password)return null;
 if(def.challenge){
  const token=url.hash.match(/^#token=([a-zA-Z0-9_-]{43})$/)?.[1];if(!token)return null;
  const r=(await tx.query<{email:string;id:string;pending_email_cipher:string|null}>(`SELECT o.id,o.email,c.pending_email_cipher FROM portfolio.owner_challenge c JOIN portfolio.owner_identity o ON o.id=c.owner_id WHERE c.digest=$1 AND c.purpose=$2 AND c.consumed_at IS NULL AND c.expires_at>now() AND c.epoch=o.epoch`,[digest('challenge',token),def.challenge])).rows[0];if(!r)return null;
  const expected=def.challenge==='email-link'&&r.pending_email_cipher?decrypt('email:'+r.id,r.pending_email_cipher):r.email;if(p.recipient!==expected.toLowerCase())return null;
 }else if(url.hash)return null;
 return {recipient:p.recipient,locale:'en',subject:def.subject,text:def.body+'\n\n'+url.href};
}
export async function drainProductionOwnerMail(limit=20){
 if(runtimeEnvironment()!=='production'||!productionGmailReady())return 0;
 let processed=0;
 for(let i=0;i<Math.min(limit,40);i++){
  const claimed=await withTransaction(async tx=>{
   const r=(await tx.query<OwnerMailRow>("SELECT id,purpose,payload_cipher,created_at FROM portfolio.email_outbox WHERE state='queued' AND due_at<=now() ORDER BY due_at,id LIMIT 1 FOR UPDATE SKIP LOCKED")).rows[0];if(!r)return null;
   let payload:Payload|null=null;try{payload=await ownerMailPayload(tx,r)}catch{}
   await tx.query("UPDATE portfolio.email_outbox SET state=$2,completed_at=now() WHERE id=$1 AND state='queued'",[r.id,payload?'unknown':'failed']);return {id:r.id,payload};
  });
  if(!claimed)break;processed++;
  if(!claimed.payload)continue;
  const result=await gmailSender(claimed.payload,claimed.id);
  await getPool().query("UPDATE portfolio.email_outbox SET state=$2,completed_at=now() WHERE id=$1 AND state='unknown'",[claimed.id,result.state]);
 }
 return processed;
}

function payloadOf(r:Row){if(!r.payload_cipher)throw conflict();return JSON.parse(decrypt('communication:'+r.id,r.payload_cipher)) as Payload;}
function rowDto(r:Row){return {id:r.id,purpose:r.purpose,state:r.state,disposition:r.disposition,version:r.version,attempts:r.attempts,dueAt:r.due_at.toISOString(),createdAt:r.created_at.toISOString(),completedAt:r.completed_at?.toISOString()??null,canRetry:r.state==='failed'&&!!r.payload_cipher&&r.attempts<5&&(!r.expires_at||+r.expires_at>Date.now())&&['provider_failed','manually_reconciled'].includes(r.disposition)};}
export type CommunicationDelivery=ReturnType<typeof rowDto>;
export async function listCommunications(page=0){const [rs,stats]=await Promise.all([getPool().query<Row>('SELECT * FROM portfolio.communication_outbox ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET $1',[page*50]),getPool().query<{queued:number;accepted:number;failed:number;unknown:number}>("SELECT count(*) FILTER (WHERE state='queued')::int queued,count(*) FILTER (WHERE state='accepted')::int accepted,count(*) FILTER (WHERE state='failed' AND disposition IN ('provider_failed','manually_reconciled'))::int failed,count(*) FILTER (WHERE state='unknown')::int unknown FROM portfolio.communication_outbox")]);return {items:rs.rows.slice(0,50).map(rowDto),hasNext:rs.rows.length>50,mode:communicationMode(),summary:stats.rows[0]};}
export type CurrentCheck=(tx:PoolClient,input:{purpose:string,recordId:string,recordVersion:number|null})=>Promise<boolean>;
export type OutcomeHook=(tx:PoolClient,input:{recordId:string,outboxId:string,state:'accepted'|'failed'|'unknown'})=>Promise<void>;
async function domainCheck(tx:PoolClient,r:Row,check?:CurrentCheck){return check?check(tx,{purpose:r.purpose,recordId:r.record_id,recordVersion:r.record_version}):true;}
async function finish(tx:PoolClient,r:Row,state:'accepted'|'failed'|'unknown',disposition:string,mode:string,hook?:OutcomeHook,retry=false){
 const again=retry&&r.attempts<3&&(!r.expires_at||+r.expires_at>Date.now()+60_000);
 await tx.query('UPDATE portfolio.communication_outbox SET state=$2,disposition=$3,lease_id=NULL,lease_until=NULL,version=version+1,completed_at=CASE WHEN $4 THEN NULL ELSE now() END,due_at=CASE WHEN $4 THEN now()+($5::int*interval \'1 second\') ELSE due_at END WHERE id=$1',[r.id,again?'queued':state,disposition,again,['booking_verify','contact_verify'].includes(r.purpose)?(r.attempts===1?5:15):2**r.attempts*60]);
 await event(tx,r.id,state,mode);
 if(!again&&hook&&r.purpose==='contact_reply')await hook(tx,{recordId:r.record_id,outboxId:r.id,state});
}
/** Claim before any external call, no concurrent delivery. If process crashes mid-send the
 * lease expires to UNKNOWN, never an automatic retry even if no acknowledgement was written. */
export async function drainCommunications(options:{sender?:CommunicationSender,check?:CurrentCheck,hook?:OutcomeHook,limit?:number,onlyId?:string}={}){
 if(options.onlyId&&!uuid(options.onlyId))throw invalid();
 const sender=options.sender??configuredSender;if(!options.sender&&communicationMode()==='disabled')return 0;
 const leased=await withTransaction(async tx=>{const rs=await tx.query<Row>("SELECT * FROM portfolio.communication_outbox WHERE state='queued' AND lease_until<=now() AND ($1::uuid IS NULL OR id=$1) LIMIT 100 FOR UPDATE SKIP LOCKED",[options.onlyId??null]);for(const r of rs.rows)await finish(tx,r,'unknown','provider_unknown','internal',undefined);return rs.rows;});
 // Domain updates occur outside the outbox lock transaction to avoid the domain->outbox lock inversion.
 for(const r of leased)if(options.hook&&r.purpose==='contact_reply')await withTransaction(tx=>options.hook!(tx,{recordId:r.record_id,outboxId:r.id,state:'unknown'}));
 let count=0;
 for(let i=0;i<Math.min(options.limit??50,100);i++){
  const lease=randomUUID();
  const row=await withTransaction(async tx=>{const r=(await tx.query<Row>("SELECT * FROM portfolio.communication_outbox WHERE state='queued' AND lease_id IS NULL AND due_at<=now() AND ($1::uuid IS NULL OR id=$1) ORDER BY due_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",[options.onlyId??null])).rows[0];if(!r)return null;await tx.query("UPDATE portfolio.communication_outbox SET lease_id=$2,lease_until=now()+interval '5 minutes',attempts=LEAST(5,attempts+1) WHERE id=$1",[r.id,lease]);return {...r,attempts:r.attempts+1,lease_id:lease};});
  if(!row)break;
  count++;
  await withTransaction(async tx=>{
   // Check/lock domain first; all domain changes and enqueue acquire the same order.
   const valid=await domainCheck(tx,row,options.check);
   const current=(await tx.query<Row>("SELECT * FROM portfolio.communication_outbox WHERE id=$1 AND state='queued' AND lease_id=$2 FOR UPDATE",[row.id,lease])).rows[0];if(!current)return;
   if(!valid||current.expires_at&&+current.expires_at<=Date.now()||!current.payload_cipher){await finish(tx,current,'failed',valid?'expired':'stale','internal',options.hook);return;}
   let result:SendResult;try{result=await sender(payloadOf(current),current.id);}catch{result={state:'unknown',mode:'gmail'};}
   await finish(tx,current,result.state,result.state==='accepted'?result.mode:result.state==='failed'?'provider_failed':'provider_unknown',result.mode,options.hook,!!result.retryable&&result.state==='failed');
  });
 }
 return count;
}
export async function reviewCommunication(tx:PoolClient,input:{id:string,version:number,action:'retry'|'reconcile-accepted'|'reconcile-failed'},check?:CurrentCheck,hook?:OutcomeHook){
 if(!uuid(input.id)||!Number.isSafeInteger(input.version)||!['retry','reconcile-accepted','reconcile-failed'].includes(input.action))throw invalid();
 const before=(await tx.query<Row>('SELECT * FROM portfolio.communication_outbox WHERE id=$1',[input.id])).rows[0];if(!before)throw new AppError('NOT_FOUND','communications.notFound');
 const valid=await domainCheck(tx,before,check);
 const r=(await tx.query<Row>('SELECT * FROM portfolio.communication_outbox WHERE id=$1 FOR UPDATE',[input.id])).rows[0];if(!r||r.version!==input.version||r.lease_id)throw conflict();
 if(input.action==='retry'){if(!valid||!rowDto(r).canRetry)throw conflict();await tx.query("UPDATE portfolio.communication_outbox SET state='queued',disposition='pending',completed_at=NULL,due_at=now(),version=version+1 WHERE id=$1",[r.id]);await event(tx,r.id,'retry','manual');}
 else {if(r.state!=='unknown')throw conflict();const state=input.action==='reconcile-accepted'?'accepted':'failed';await finish(tx,r,state,'manually_reconciled','manual',hook);await event(tx,r.id,'reconciled','manual');}
}
export async function scrubCommunicationRecord(tx:PoolClient,id:string){
 await tx.query("UPDATE portfolio.communication_outbox SET payload_cipher=NULL,lease_id=NULL,lease_until=NULL,state=CASE WHEN state='queued' THEN 'failed' ELSE state END,disposition=CASE WHEN state='queued' THEN 'withdrawn' ELSE disposition END,version=version+1 WHERE record_id=$1 AND payload_cipher IS NOT NULL",[id]);
}

export async function pruneScrubbedLocalMail(){
 if(communicationMode()!=='local')return;
 const dir=process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!;
 const rows=await getPool().query<{id:string}>("SELECT id FROM portfolio.communication_outbox WHERE payload_cipher IS NULL AND sink_scrubbed_at IS NULL LIMIT 1000");
 for(const r of rows.rows){try{await unlink(path.join(dir,r.id+'.json'));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}await getPool().query('UPDATE portfolio.communication_outbox SET sink_scrubbed_at=now() WHERE id=$1 AND payload_cipher IS NULL',[r.id]);}
}
