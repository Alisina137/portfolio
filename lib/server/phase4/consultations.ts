import 'server-only';
import {randomUUID,createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {getPool,withTransaction,checkDatabase} from '../db';
import {AppError} from '../http';
import {configuredOrigin,runtimeEnvironment} from '../config';
import {digest,randomToken,encrypt,decrypt} from '../auth/crypto';
import {enqueueCommunication} from './communications';
import {assertIntakeReady} from './intake-policy';
import {policySchema,bookingRequestSchema,detailsSchema,meetingSchema,ownerActionSchema,guestActionSchema,slotInput,dateSchema,modeSchema,terminalStates,candidates,kabulDate,addDate,windowsFor,kabulInstant,pairedTime,ownerScope,hourlyBlocks,type AdminSlotBoard,type SlotBlock,type BookingPolicy,type BookingDTO,type BookingDetails,type BookingRequest,type MeetingMode,type BookingState,type OwnerBooking,type ProposalDTO,type OwnerAction,type GuestAction,type Slot,type SlotResult} from '../../shared/phase4/consultations';
import type {z} from 'zod';
const hour=3600000,minute=60000;
type Tx=PoolClient;
type BookingRow={id:string;email_digest:string|null;private_cipher:string|null;meeting_cipher:string|null;locale:'en'|'fa';timezone:string;mode:MeetingMode;start_at:Date;end_at:Date;state:BookingState;version:number;availability_version:number;verified_at:Date|null;hold_expires:Date|null;confirmed_at:Date|null;created_at:Date;closed_at:Date|null;retention_due:Date|null};
type ProposalRow={id:string;booking_id:string;actor:'guest'|'owner';start_at:Date;end_at:Date;expires_at:Date;state:string};
type Reservation={booking_id:string;start_at:Date;end_at:Date;block_end:Date;local_date:string;state:string};
type Capability={booking_id:string;version:number;email_digest:string;expires_at:Date};
const bad=()=>new AppError('INVALID_INPUT','consultations.invalid');
const missing=()=>new AppError('NOT_FOUND','consultations.linkUnavailable');
const changed=()=>new AppError('CONFLICT','consultations.changed');
const unavailable=()=>new AppError('CONFLICT','consultations.slotUnavailable');
const emailDigest=(email:string)=>digest('booking-address:'+runtimeEnvironment(),email.trim().toLowerCase());
const cipherContext=(id:string,field:string)=>runtimeEnvironment()+':consultation:'+id+':'+field;
const seal=(id:string,field:string,value:unknown)=>encrypt(cipherContext(id,field),JSON.stringify(value));
const unseal=<T>(id:string,field:string,value:string)=>JSON.parse(decrypt(cipherContext(id,field),value)) as T;
const details=(r:BookingRow)=>detailsSchema.parse(unseal<unknown>(r.id,'details',r.private_cipher??''));
const meeting=(r:BookingRow)=>r.meeting_cipher?meetingSchema.parse(unseal<unknown>(r.id,'meeting',r.meeting_cipher)):null;
export function parse<T>(schema:z.ZodType<T>,value:unknown):T {const result=schema.safeParse(value);if(!result.success)throw new AppError('INVALID_INPUT','consultations.invalid',{fieldErrors:Object.fromEntries(result.error.issues.map(i=>[i.path.join('.'),'Check this field.']))});return result.data;}
export async function lockBookingCapacity(tx:Tx){await tx.query('SELECT pg_advisory_xact_lock(85984140)')}
// Serialize the sole-owner capacity work locally before borrowing a pool slot.
// The database advisory lock and exclusion constraint remain the cross-process
// authority. This avoids a burst occupying every connection while waiting.
let bookingQueue:Promise<void>=Promise.resolve(),queueDepth=0;
async function inBooking<T>(fn:(tx:Tx)=>Promise<T>){
 if(queueDepth>=100)throw new AppError('RATE_LIMITED','consultations.rateLimited',{retryAfter:60});
 queueDepth++;const previous=bookingQueue;let next!:()=>void;bookingQueue=new Promise<void>(resolve=>{next=resolve});
 try{await previous;await checkDatabase();return await withTransaction(async tx=>{await lockBookingCapacity(tx);return fn(tx)})}finally{queueDepth--;next()}
}
async function dbNow(tx:Tx){return (await tx.query<{now:Date}>('SELECT now() AS now')).rows[0].now}
async function booking(tx:Tx,id:string,lock=false){const r=(await tx.query<BookingRow>('SELECT * FROM portfolio.consultations WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!r||r.state==='purged')throw missing();return r}
async function proposal(tx:Tx,id:string,now:Date){return (await tx.query<ProposalRow>("SELECT * FROM portfolio.consultation_proposals WHERE booking_id=$1 AND state='held' AND expires_at>$2 ORDER BY created_at LIMIT 1",[id,now])).rows[0]??null}
function toProposal(p:ProposalRow|null):ProposalDTO|null{return p?{id:p.id,actor:p.actor,start:p.start_at.toISOString(),end:p.end_at.toISOString(),expires:p.expires_at.toISOString(),state:p.state}:null}
function effectiveState(r:BookingRow,now:Date):BookingState{return r.state==='pending'&&(!r.hold_expires||r.hold_expires<=now)?'expired':r.state}
async function dto(tx:Tx,r:BookingRow,now:Date):Promise<BookingDTO>{const state=effectiveState(r,now);const needsAcknowledgement=state==='declined'&&!(await tx.query("SELECT 1 FROM portfolio.booking_events WHERE booking_id=$1 AND action='decline_acknowledged'",[r.id])).rowCount;return {id:r.id,mode:r.mode,start:r.start_at.toISOString(),end:r.end_at.toISOString(),timezone:r.timezone,state,version:r.version,holdExpires:state==='pending'?r.hold_expires!.toISOString():null,proposal:toProposal(await proposal(tx,r.id,now)),meeting:state==='confirmed'?meeting(r):null,...(state==='declined'?{needsAcknowledgement:!!needsAcknowledgement}:{})}}
async function readPolicy(tx:Tx):Promise<BookingPolicy>{
 const r=(await tx.query('SELECT * FROM portfolio.availability_policy WHERE singleton')).rows[0];if(!r)throw new AppError('UNAVAILABLE','service.unavailable');
 const weekly=(await tx.query('SELECT weekday,local_start,local_end,modes FROM portfolio.weekly_windows ORDER BY weekday,local_start')).rows.map(v=>({weekday:v.weekday,window:{start:v.local_start,end:v.local_end,modes:v.modes}}));
 const exceptions=(await tx.query("SELECT local_date::text AS date,windows,private_reason AS reason FROM portfolio.date_exceptions ORDER BY local_date")).rows;
 return parse(policySchema,{version:r.version,enabled:r.enabled,horizonDays:r.horizon_days,noticeHours:r.notice_hours,bufferMin:r.buffer_min,maxDaily:r.max_daily,weekly,exceptions});
}
export async function availabilityPolicy(){await checkDatabase();return withTransaction(readPolicy)}
// A schedule change preserves exact existing held or confirmed intervals and reports conflicts.
function allowsExisting(p:BookingPolicy,r:BookingRow){const date=kabulDate(r.start_at);return p.enabled&&windowsFor(p,date).some(w=>w.modes.includes(r.mode)&&r.start_at>=kabulInstant(date,w.start)&&r.end_at<=kabulInstant(date,w.end))}
export async function saveAvailability(input:unknown,fresh?:(tx:Tx,scope:string,proof:string)=>Promise<unknown>,proof?:string){
 const p=parse(policySchema,input);if(p.bufferMin!==0)throw bad();await checkDatabase();return withTransaction(async tx=>{
  if(fresh)await fresh(tx,availabilityScope(p),proof??'');await lockBookingCapacity(tx);
  const prior=await readPolicy(tx);if(prior.version!==p.version)throw changed();
  await tx.query("UPDATE portfolio.availability_policy SET version=version+1,enabled=$1,horizon_days=$2,notice_hours=$3,buffer_min=$4,max_daily=$5,updated_at=now() WHERE singleton",[p.enabled,p.horizonDays,p.noticeHours,p.bufferMin,p.maxDaily]);
  await tx.query('DELETE FROM portfolio.weekly_windows');for(const w of p.weekly)await tx.query('INSERT INTO portfolio.weekly_windows(weekday,local_start,local_end,modes) VALUES($1,$2,$3,$4)',[w.weekday,w.window.start,w.window.end,w.window.modes]);
  await tx.query('DELETE FROM portfolio.date_exceptions');for(const e of p.exceptions)await tx.query('INSERT INTO portfolio.date_exceptions(local_date,windows,private_reason,version) VALUES($1,$2,$3,$4)',[e.date,JSON.stringify(e.windows),e.reason,p.version+1]);
  const saved={...p,version:p.version+1};
  await tx.query('INSERT INTO portfolio.availability_history(version,snapshot) VALUES($1,$2)',[saved.version,JSON.stringify(saved)]);
  await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,result_code,correlation_id) VALUES('owner','availability.saved','success',$1)",[randomUUID()]);
  const rows=(await tx.query<BookingRow>("SELECT * FROM portfolio.consultations WHERE (state='confirmed' AND end_at>now()) OR (state='pending' AND hold_expires>now())")).rows;
  return {policy:saved,conflicts:rows.filter(r=>!allowsExisting(saved,r)).map(r=>({id:r.id,start:r.start_at.toISOString(),state:r.state}))};
 });
}
const canonical=(value:unknown):string=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex').slice(0,40);
export function availabilityScope(p:BookingPolicy){return 'consultation.availability:'+p.version+':'+hash(p)}
export function bookingActionScope(id:string,action:Omit<OwnerAction,'proof'>|OwnerAction){const {proof:_,...rest}=action as OwnerAction;return ownerScope(id,action.action,action.version,'proposalId' in action?action.proposalId:undefined)+':'+hash(rest)}
async function activeReservations(tx:Tx,from:string,to:string,now:Date){
 return (await tx.query<Reservation>("SELECT booking_id,start_at,end_at,block_end,state,local_date::text FROM portfolio.consultation_reservations WHERE local_date BETWEEN $1 AND $2 AND (state='confirmed' OR (state='held' AND expires_at>$3))",[from,to,now])).rows;
}
function available(slot:Slot,p:BookingPolicy,rows:Reservation[],ignoreId?:string){const active=rows.filter(r=>r.local_date===slot.kabulDate);const distinct=new Set(active.map(r=>r.booking_id).filter(id=>id!==ignoreId));
 if(distinct.size>=p.maxDaily)return false;
 // Hourly slots are independent: touching endpoints do not overlap. Legacy block_end
 // may include a former buffer; only the actual appointment interval counts.
 const start=new Date(slot.start),end=new Date(slot.end);return !rows.some(r=>r.start_at<end&&r.end_at>start);
}
// Public callers receive only anonymous availability, never booking identities
// or the difference between a confirmed booking and an owner-disabled hour.
function boardBlocks(p:BookingPolicy,date:string,mode:MeetingMode,now:Date,rows:Reservation[],duration=60,includeClosed=false,ignoreId?:string):SlotBlock[]{
 const today=kabulDate(now),last=addDate(today,p.horizonDays-1);
 if(date<today||date>(includeClosed?addDate(today,89):last)||(!includeClosed&&!p.enabled))return [];
 const windows=windowsFor(p,date);
 if(!includeClosed&&!windows.length)return [];
 const valid=new Set(candidates(p,date,mode,now,duration).map(s=>s.start));
 const daily=new Set(rows.filter(r=>r.local_date===date).map(r=>r.booking_id)).size;
 return hourlyBlocks(date,duration).map(s=>{
  const start=new Date(s.start),end=new Date(s.end);
  const overlaps=rows.filter(r=>r.start_at<end&&r.end_at>start);
  const state=overlaps.some(r=>r.state==='confirmed'&&r.start_at<end&&r.end_at>start)?'booked':
   overlaps.some(r=>r.state==='held'&&r.start_at<end&&r.end_at>start)?'pending':
   !p.enabled||!windows.some(w=>w.modes.includes(mode)&&start>=kabulInstant(date,w.start)&&end<=kabulInstant(date,w.end))?'disabled':
   !valid.has(s.start)||!available(s,p,rows,ignoreId)?'unavailable':'available';
  return {...s,state};
 });
}
async function appointmentDuration(tx:Tx,id?:string){if(!id)return 60;const r=await booking(tx,id);const minutes=(r.end_at.getTime()-r.start_at.getTime())/minute;return minutes===30?30:60}
export async function slotsFor(mode:MeetingMode,date:string,days=7,ignoreId?:string){parse(modeSchema,mode);parse(dateSchema,date);if(!Number.isInteger(days)||days<1||days>14)throw bad();await checkDatabase();
 return withTransaction(async tx=>{const p=await readPolicy(tx),now=await dbNow(tx);const today=kabulDate(now),lastDate=addDate(today,p.horizonDays-1);let ready=true;try{await assertIntakeReady(tx)}catch{ready=false}
  if(!p.enabled||!ready||date>lastDate||addDate(date,days-1)<today)return {enabled:p.enabled&&ready,version:p.version,today,lastDate,slots:[],blocks:[]} satisfies SlotResult;
  const rows=await activeReservations(tx,addDate(date,-1),addDate(date,days),now);
  const duration=await appointmentDuration(tx,ignoreId),blocks:SlotBlock[]=[];
  for(let i=0;i<days;i++)blocks.push(...boardBlocks(p,addDate(date,i),mode,now,rows,duration,false,ignoreId));
  const publicBlocks=blocks.map(b=>({...b,state:b.state==='booked'||b.state==='disabled'?'unavailable' as const:b.state}));
  const slots=publicBlocks.filter(b=>b.state==='available').map(({start,end,kabulDate})=>({start,end,kabulDate}));
  return {enabled:true,version:p.version,today,lastDate,slots,blocks:publicBlocks} satisfies SlotResult;
 });
}
export async function adminSlotBoard(mode:MeetingMode,date:string):Promise<AdminSlotBoard>{
 parse(modeSchema,mode);parse(dateSchema,date);await checkDatabase();
 return withTransaction(async tx=>{const p=await readPolicy(tx),now=await dbNow(tx),today=kabulDate(now);
  if(date<today||date>addDate(today,89))throw bad();
  const rows=await activeReservations(tx,addDate(date,-1),addDate(date,1),now);
  return {version:p.version,enabled:p.enabled,date,mode,blocks:boardBlocks(p,date,mode,now,rows,60,true)};
 });
}
async function exactSlot(tx:Tx,p:BookingPolicy,input:{mode:MeetingMode;start:string;availabilityVersion:number},now:Date,id?:string,duration?:number){
 if(input.availabilityVersion!==p.version)throw changed();
 const start=new Date(input.start),date=kabulDate(start),iso=start.toISOString(),minutes=duration??await appointmentDuration(tx,id),slot=candidates(p,date,input.mode,now,minutes).find(s=>s.start===iso);if(!slot)throw unavailable();
 const rows=await activeReservations(tx,addDate(date,-1),addDate(date,1),now);if(!available(slot,p,rows,id))throw unavailable();return slot;
}
async function event(tx:Tx,r:BookingRow,action:string,actor:'guest'|'owner'|'system'){
 await tx.query('INSERT INTO portfolio.booking_events(booking_id,version,action,actor) VALUES($1,$2,$3,$4)',[r.id,r.version,action,actor]);
 if(r.verified_at)await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES($1,$2,$3,'success',$4)",[actor==='system'?'service':actor,'booking.'+action,r.id,randomUUID()]);
}
const tokenDigest=(purpose:string,token:string)=>digest('booking-capability:'+runtimeEnvironment()+':'+purpose,token);
async function issue(tx:Tx,r:BookingRow,purpose:'verify'|'manage'|'grant'|'draft',expires:Date){
 const token=randomToken();if(!r.email_digest)throw missing();
 await tx.query('INSERT INTO portfolio.booking_capabilities(digest,booking_id,email_digest,purpose,version,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[tokenDigest(purpose,token),r.id,r.email_digest,purpose,r.version,expires]);return token;
}
async function cap(tx:Tx,purpose:string,raw:string,consume=false){
 if(!/^[A-Za-z0-9_-]{43}$/.test(raw))throw missing();const key=tokenDigest(purpose,raw);
 const q=consume?"UPDATE portfolio.booking_capabilities SET consumed_at=now() WHERE digest=$1 AND purpose=$2 AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now() RETURNING booking_id,version,email_digest,expires_at":"SELECT booking_id,version,email_digest,expires_at FROM portfolio.booking_capabilities WHERE digest=$1 AND purpose=$2 AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now()";
 const c=(await tx.query<Capability>(q,[key,purpose])).rows[0];if(!c)throw missing();const r=await booking(tx,c.booking_id);if(r.email_digest!==c.email_digest||(purpose!=='grant'&&r.version!==c.version))throw missing();return r;
}
async function revoke(tx:Tx,id:string,preserveGuest=false){await tx.query("UPDATE portfolio.booking_capabilities SET revoked_at=now() WHERE booking_id=$1 AND revoked_at IS NULL AND (NOT $2::boolean OR purpose<>'grant')",[id,preserveGuest])}
function localized(r:BookingRow,english:string,dari:string){return r.locale==='fa'?dari:english}
function url(r:BookingRow,page:'verify'|'manage',token:string){return configuredOrigin()+'/'+r.locale+'/book/'+page+'#'+token}
async function verifyMail(tx:Tx,r:BookingRow,now:Date){const token=await issue(tx,r,'verify',new Date(now.getTime()+30*minute));return enqueueCommunication(tx,{key:'booking-verify:'+r.id+':'+r.version,purpose:'booking_verify',recipient:details(r).email,locale:r.locale,subject:localized(r,'Verify your consultation request','درخواست مشاوره را تأیید کنید'),text:localized(r,'Open the link and explicitly verify. Your selected time is not reserved yet.\n','پیوند را باز کرده و درخواست را تأیید کنید. زمان هنوز رزرو نشده است.\n')+url(r,'verify',token),recordId:r.id,recordVersion:r.version,expiresAt:new Date(now.getTime()+30*minute)})}
async function statusMail(tx:Tx,r:BookingRow,now:Date,action:string){const token=await issue(tx,r,'manage',new Date(now.getTime()+24*hour));const messages:Record<string,[string,string]>={pending:['Pending owner approval; this is not a confirmed appointment.','در انتظار تأیید؛ وقت هنوز قطعی نیست.'],confirmed:['Your consultation is confirmed. View private meeting details via this link.','مشاوره شما تأیید شد. جزئیات خصوصی را از پیوند ببینید.'],declined:['Your request was declined. Open this link to read and acknowledge the decision.','درخواست رد شد. برای خواندن و تأیید دریافت تصمیم، این پیوند را باز کنید.'],expired:['The request hold expired. You may choose another time.','مهلت درخواست پایان یافت. زمان دیگری انتخاب کنید.'],cancelled:['The consultation was cancelled.','مشاوره لغو شد.'],completed:['The consultation was marked completed.','مشاوره تکمیل شد.'],no_show:['The appointment was marked no-show.','عدم حضور ثبت شد.'],conflict:['Your selected time became unavailable. Please choose another time.','زمان انتخابی در دسترس نیست. زمان دیگری انتخاب کنید.'],change:['A time change is awaiting review. Your original appointment remains confirmed.','تغییر زمان در انتظار بازبینی است. وقت قبلی قطعی باقی می‌ماند.'],alternate:['An alternative time awaits your explicit acceptance. Your original remains confirmed.','زمان پیشنهادی در انتظار تأیید شماست. وقت قبلی پابرجاست.']};
 const msg=messages[action]??messages[r.state]??messages.confirmed;const t=pairedTime(r.start_at.toISOString(),r.timezone,r.locale);
 await enqueueCommunication(tx,{key:'booking-status:'+r.id+':'+r.version+':'+action,purpose:'booking_status',recipient:details(r).email,locale:r.locale,subject:localized(r,'Consultation update','به‌روزرسانی مشاوره'),text:localized(r,msg[0],msg[1])+'\n'+t.local+' / '+t.kabul+' (Kabul)\n'+url(r,'manage',token),recordId:r.id,recordVersion:r.version,expiresAt:new Date(now.getTime()+24*hour)});
}
async function reminder(tx:Tx,r:BookingRow,now:Date){const due=new Date(r.start_at.getTime()-24*hour);if(due<=now||r.state!=='confirmed')return;const t=pairedTime(r.start_at.toISOString(),r.timezone,r.locale);await enqueueCommunication(tx,{key:'booking-reminder:'+r.id+':'+r.version,purpose:'booking_reminder',recipient:details(r).email,locale:r.locale,subject:localized(r,'Consultation reminder','یادآوری مشاوره'),text:localized(r,'Your confirmed consultation is tomorrow. Open your latest secure management link for details.','مشاوره شما فردا است. برای جزئیات پیوند مدیریت اخیر را باز کنید.')+'\n'+t.local+' / '+t.kabul+' (Kabul)',recordId:r.id,recordVersion:r.version,dueAt:due,expiresAt:r.start_at})}
async function freshGrant(tx:Tx,r:BookingRow,now:Date){return issue(tx,r,'grant',new Date(now.getTime()+15*minute))}
async function rate(tx:Tx,scope:string,key:string,max:number,now:Date){
 const subject=digest('booking-rate:'+scope,key),bucket=new Date(Math.floor(now.getTime()/minute)*minute);
 await tx.query("DELETE FROM portfolio.booking_rate WHERE expires_at<now()");
 const q=await tx.query("SELECT COALESCE(sum(counter),0)::int n FROM portfolio.booking_rate WHERE scope=$1 AND subject_digest=$2 AND window_start>$3",[scope,subject,new Date(now.getTime()-hour)]);
 if(q.rows[0].n>=max)throw new AppError('RATE_LIMITED','consultations.rateLimited',{retryAfter:60});
 await tx.query("INSERT INTO portfolio.booking_rate(scope,subject_digest,window_start,counter,expires_at) VALUES($1,$2,$3,1,$4) ON CONFLICT(scope,subject_digest,window_start) DO UPDATE SET counter=portfolio.booking_rate.counter+1",[scope,subject,bucket,new Date(bucket.getTime()+hour+minute)]);
}
// The attempt bucket is committed even for invalid/replayed tokens, so an attacker cannot
// bypass the proof-attempt throttle by making the domain transaction roll back.
export async function guardBookingProofAttempt(source:string){return inBooking(async tx=>rate(tx,'proof-source',source,60,await dbNow(tx)))}
async function release(tx:Tx,id:string){await tx.query("UPDATE portfolio.consultation_reservations SET state='released',expires_at=NULL WHERE booking_id=$1 AND state IN ('confirmed','held')",[id]);await tx.query("UPDATE portfolio.consultation_proposals SET state='withdrawn' WHERE booking_id=$1 AND state='held'",[id])}
async function terminate(tx:Tx,r:BookingRow,state:BookingState,actor:'guest'|'owner'|'system',now:Date){await release(tx,r.id);await tx.query("UPDATE portfolio.consultations SET state=$2,version=version+1,hold_expires=NULL,closed_at=now(),retention_due=now()+interval '12 months',updated_at=now() WHERE id=$1",[r.id,state]);await revoke(tx,r.id,actor==='owner');const updated=await booking(tx,r.id);await event(tx,updated,state,actor);await statusMail(tx,updated,now,state);return updated}
export async function expireConsultations(tx:Tx):Promise<number>{
 await lockBookingCapacity(tx);const now=await dbNow(tx);let n=0;
 const due=(await tx.query<BookingRow>("SELECT * FROM portfolio.consultations WHERE state='pending' AND hold_expires<=now() FOR UPDATE")).rows;for(const r of due){await terminate(tx,r,'expired','system',now);n++}
 const alternates=(await tx.query<ProposalRow>("SELECT * FROM portfolio.consultation_proposals WHERE state='held' AND expires_at<=now() FOR UPDATE")).rows;
 for(const p of alternates){await tx.query("UPDATE portfolio.consultation_proposals SET state='expired' WHERE id=$1",[p.id]);await tx.query("UPDATE portfolio.consultation_reservations SET state='released',expires_at=NULL WHERE proposal_id=$1 AND state='held'",[p.id]);await tx.query("UPDATE portfolio.consultations SET version=version+1,updated_at=now() WHERE id=$1",[p.booking_id]);await revoke(tx,p.booking_id);const r=await booking(tx,p.booking_id);await event(tx,r,'change_expired','system');await statusMail(tx,r,now,'confirmed');await reminder(tx,r,now);n++}
 return n;
}
async function contextValid(tx:Tx,d:BookingDetails){if(!d.context)return d;if(d.context.kind==='project'){const q=await tx.query("SELECT 1 FROM portfolio.project_records WHERE id=$1 AND state='published' AND published_revision_id IS NOT NULL",[d.context.id]);return {...d,context:q.rowCount?d.context:null}}
 const q=await tx.query("SELECT 1 FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.kind='services' AND s.locale='en' AND r.state='published' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.projection->'items') i WHERE i->>'id'=$1)",[d.context.id]);return {...d,context:q.rowCount?d.context:null};
}
export async function createBooking(input:unknown,source='local'){
 const b=parse(bookingRequestSchema,input);return inBooking(async tx=>{await assertIntakeReady(tx);await expireConsultations(tx);const now=await dbNow(tx),p=await readPolicy(tx);
 await rate(tx,'submit-source',source,20,now);await rate(tx,'submit-address',b.details.email,5,now);
 const em=emailDigest(b.details.email),payload=await contextValid(tx,b.details);
 const prior=(await tx.query<BookingRow>("SELECT * FROM portfolio.consultations WHERE email_digest=$1 AND state='unverified' AND start_at=$2 AND mode=$3 AND timezone=$4 AND locale=$5 AND created_at>now()-interval '24 hours' ORDER BY created_at DESC",[em,b.start,b.mode,b.timezone,b.locale])).rows.find(r=>r.availability_version===b.availabilityVersion&&canonical(details(r))===canonical(payload));
 if(prior){const mail=(await tx.query<{id:string;state:'queued'|'accepted'|'unknown'|'failed'}>("SELECT id,state FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose='booking_verify' AND record_version=$2 ORDER BY created_at DESC LIMIT 1",[prior.id,prior.version])).rows[0];return {draft:await issue(tx,prior,'draft',new Date(prior.created_at.getTime()+24*hour)),state:'verification_queued' as const,delivery:mail?.state??'queued',deliveryId:mail?.state==='queued'?mail.id:undefined};}
 const pending=(await tx.query("SELECT count(*)::int n FROM portfolio.consultations WHERE state='unverified' AND email_digest=$1 AND created_at>now()-interval '24 hours'",[em])).rows[0].n;if(pending>=3)throw new AppError('RATE_LIMITED','consultations.rateLimited',{retryAfter:60});
 const slot=await exactSlot(tx,p,b,now);const id=randomUUID();
 const r=(await tx.query<BookingRow>(`INSERT INTO portfolio.consultations(id,email_digest,private_cipher,locale,timezone,mode,start_at,end_at,availability_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[id,em,seal(id,'details',payload),b.locale,b.timezone,b.mode,slot.start,slot.end,p.version])).rows[0];
 const outbound=await verifyMail(tx,r,now),draft=await issue(tx,r,'draft',new Date(now.getTime()+24*hour));await event(tx,r,'request_started','guest');
 return {draft,state:'verification_queued' as const,delivery:outbound.state,deliveryId:outbound.id};
 });
}
export async function resendBooking(draft:string,source:string,newEmail?:string){
 return inBooking(async tx=>{await assertIntakeReady(tx);const r=await cap(tx,'draft',draft);if(r.state!=='unverified'||r.created_at.getTime()+24*hour<=(await dbNow(tx)).getTime())throw missing();const now=await dbNow(tx);
 const d=details(r),email=newEmail??d.email;await rate(tx,'resend-source',source,10,now);await rate(tx,'resend-address',email,3,now);
 if((!newEmail||email===d.email)&&(await tx.query("SELECT 1 FROM portfolio.booking_capabilities WHERE booking_id=$1 AND purpose='verify' AND created_at>now()-interval '60 seconds'",[r.id])).rowCount)throw new AppError('RATE_LIMITED','consultations.rateLimited',{retryAfter:60});
 if(newEmail&&email!==d.email){const count=(await tx.query("SELECT count(*)::int n FROM portfolio.consultations WHERE state='unverified' AND email_digest=$1 AND created_at>now()-interval '24 hours'",[emailDigest(email)])).rows[0].n;if(count>=3)throw new AppError('RATE_LIMITED','consultations.rateLimited',{retryAfter:60});}
 await tx.query('UPDATE portfolio.consultations SET email_digest=$2,private_cipher=$3,version=version+1,updated_at=now() WHERE id=$1',[r.id,emailDigest(email),seal(r.id,'details',{...d,email})]);await revoke(tx,r.id);
 const current=await booking(tx,r.id),outbound=await verifyMail(tx,current,now);return {state:'verification_queued' as const,delivery:outbound.state,deliveryId:outbound.id,draft:await issue(tx,current,'draft',new Date(r.created_at.getTime()+24*hour))};
 });
}
function holdDeadline(start:Date,now:Date){return new Date(Math.min(now.getTime()+24*hour,start.getTime()-2*hour))}
async function reserve(tx:Tx,r:BookingRow,slot:Slot,deadline:Date,proposalId?:string){
 await tx.query("INSERT INTO portfolio.consultation_reservations(booking_id,proposal_id,local_date,start_at,end_at,block_end,state,expires_at) VALUES($1,$2,$3,$4,$5,$6,'held',$7)",[r.id,proposalId??null,slot.kabulDate,slot.start,slot.end,slot.end,deadline]);
}
/** Draft cookie only; never expose the address, link, or provider payload. */
export async function bookingVerificationDelivery(draft:string){
 return withTransaction(async tx=>{
  const r=await cap(tx,'draft',draft);
  if(r.state!=='unverified')throw missing();
  const mail=(await tx.query<{state:'queued'|'accepted'|'failed'|'unknown';expires_at:Date|null}>(
   "SELECT state,expires_at FROM portfolio.communication_outbox WHERE record_id=$1 AND record_version=$2 AND purpose='booking_verify' ORDER BY created_at DESC LIMIT 1",[r.id,r.version])).rows[0];
  if(!mail)return {state:'unavailable' as const};
  if(mail.state==='queued'&&mail.expires_at&&+mail.expires_at<=Date.now())return {state:'expired' as const};
  return {state:mail.state};
 });
}
// Only a verified email capability can reveal a guest's existing request.
// The capacity lock serializes this check with other verifications and decisions.
async function blockingBooking(tx:Tx,email:string,exclude:string,now:Date){
 return (await tx.query<BookingRow>(`SELECT c.* FROM portfolio.consultations c
  WHERE c.email_digest=$1 AND c.id<>$2 AND c.verified_at IS NOT NULL AND
   ((c.state='pending' AND c.hold_expires>$3) OR (c.state='confirmed' AND c.start_at>$3)
    OR (c.state='declined' AND NOT EXISTS(SELECT 1 FROM portfolio.booking_events e WHERE e.booking_id=c.id AND e.action='decline_acknowledged')))
  ORDER BY (c.state='declined') DESC,c.updated_at DESC LIMIT 1 FOR UPDATE`,[email,exclude,now])).rows[0];
}
export async function currentGuestBooking(grant:string|undefined){
 if(!grant)return null;
 await checkDatabase();return withTransaction(async tx=>{
  let r:BookingRow;try{r=await cap(tx,'grant',grant)}catch(e){if(e instanceof AppError&&e.code==='NOT_FOUND')return null;throw e;}
  const now=await dbNow(tx),b=await dto(tx,r,now);
  return (['pending','confirmed'].includes(b.state)&&r.start_at>now)||(b.state==='declined'&&b.needsAcknowledgement)?b:null;
 });
}
export async function verifyBooking(token:string){
 return inBooking(async tx=>{await expireConsultations(tx);const r=await cap(tx,'verify',token,true);if(r.state!=='unverified')throw missing();const now=await dbNow(tx),p=await readPolicy(tx);let slot:Slot|null=null;
 const existing=r.email_digest?await blockingBooking(tx,r.email_digest,r.id,now):null;
 if(existing){
  await tx.query("UPDATE portfolio.consultations SET state='conflict',verified_at=now(),closed_at=now(),retention_due=now()+interval '12 months',version=version+1,updated_at=now() WHERE id=$1",[r.id]);
  await revoke(tx,r.id);await event(tx,await booking(tx,r.id),'duplicate_active','system');
  return {booking:await dto(tx,existing,now),grant:await freshGrant(tx,existing,now)};
 }
 const daily=(await tx.query("SELECT count(*)::int n FROM portfolio.consultations WHERE email_digest=$1 AND verified_at>now()-interval '24 hours' AND state IN ('pending','confirmed','completed','no_show')",[r.email_digest])).rows[0].n;
 if(daily<3){try{slot=await exactSlot(tx,p,{mode:r.mode,start:r.start_at.toISOString(),availabilityVersion:r.availability_version},now,undefined,(r.end_at.getTime()-r.start_at.getTime())/minute)}catch(e){if(!(e instanceof AppError)||e.code!=='CONFLICT')throw e}}
 const deadline=slot?holdDeadline(new Date(slot.start),now):null;
 if(slot&&deadline&&deadline>now){
  await reserve(tx,r,slot,deadline);await tx.query("UPDATE portfolio.consultations SET state='pending',verified_at=now(),hold_expires=$2,version=version+1,updated_at=now() WHERE id=$1",[r.id,deadline]);
 }else await tx.query("UPDATE portfolio.consultations SET state='conflict',verified_at=now(),closed_at=now(),retention_due=now()+interval '12 months',version=version+1,updated_at=now() WHERE id=$1",[r.id]);
 await revoke(tx,r.id);const current=await booking(tx,r.id);await event(tx,current,current.state,'guest');await statusMail(tx,current,now,current.state);
 return {booking:await dto(tx,current,now),grant:await freshGrant(tx,current,now)};
 });
}
export async function manageExchange(token:string){return inBooking(async tx=>{await expireConsultations(tx);const r=await cap(tx,'manage',token,true);if(!r.verified_at)throw missing();const now=await dbNow(tx);return {booking:await dto(tx,r,now),grant:await freshGrant(tx,r,now)}})}
export async function guestBooking(grant:string){await checkDatabase();return withTransaction(async tx=>{const r=await cap(tx,'grant',grant);return dto(tx,r,await dbNow(tx))})}
export async function requestManageLink(email:string,locale:'en'|'fa',source:string,reference?:string){
 return inBooking(async tx=>{await expireConsultations(tx);const now=await dbNow(tx);await rate(tx,'link-source',source,10,now);await rate(tx,'link-address',email,3,now);
 let deliveryId:string|undefined,updateBookingId:string|undefined;
 const row=(await tx.query<BookingRow>("SELECT * FROM portfolio.consultations WHERE email_digest=$1 AND state NOT IN ('purged','conflict') AND (verified_at IS NOT NULL OR (state='unverified' AND created_at>now()-interval '24 hours')) AND ($2::uuid IS NULL OR id=$2) ORDER BY CASE WHEN state='declined' AND NOT EXISTS(SELECT 1 FROM portfolio.booking_events e WHERE e.booking_id=portfolio.consultations.id AND e.action='decline_acknowledged') THEN 0 WHEN state IN ('pending','confirmed') THEN 1 ELSE 2 END,updated_at DESC LIMIT 1",[emailDigest(email),reference??null])).rows[0];
 if(row?.state==='unverified'){if(!(await tx.query("SELECT 1 FROM portfolio.booking_capabilities WHERE booking_id=$1 AND purpose='verify' AND created_at>now()-interval '60 seconds'",[row.id])).rowCount){await assertIntakeReady(tx);await tx.query("UPDATE portfolio.consultations SET version=version+1,updated_at=now() WHERE id=$1",[row.id]);await revoke(tx,row.id);deliveryId=(await verifyMail(tx,await booking(tx,row.id),now)).id}}
 else if(row){updateBookingId=row.id;const token=await issue(tx,row,'manage',new Date(now.getTime()+24*hour));const nonce=randomUUID();await enqueueCommunication(tx,{key:'booking-manage:'+row.id+':'+nonce,purpose:'booking_manage',recipient:details(row).email,locale:row.locale,subject:localized(row,'Manage your consultation','مدیریت مشاوره'),text:url(row,'manage',token),recordId:row.id,recordVersion:row.version,expiresAt:new Date(now.getTime()+24*hour)})}
 return {state:'neutral' as const,deliveryId,updateBookingId};
 });
}
async function clearProposal(tx:Tx,r:BookingRow,p:ProposalRow,state:'declined'|'withdrawn'|'superseded'){
 await tx.query('UPDATE portfolio.consultation_proposals SET state=$2 WHERE id=$1',[p.id,state]);await tx.query("UPDATE portfolio.consultation_reservations SET state='released',expires_at=NULL WHERE proposal_id=$1 AND state='held'",[p.id]);
}
async function propose(tx:Tx,r:BookingRow,input:{start:string;availabilityVersion:number},actor:'owner'|'guest',now:Date){
 const p=await readPolicy(tx),slot=await exactSlot(tx,p,{...input,mode:r.mode},now,r.id),deadline=holdDeadline(new Date(Math.min(new Date(slot.start).getTime(),r.start_at.getTime())),now);if(deadline<=now)throw unavailable();
 const id=randomUUID();await tx.query("INSERT INTO portfolio.consultation_proposals(id,booking_id,actor,original_version,start_at,end_at,expires_at,state) VALUES($1,$2,$3,$4,$5,$6,$7,'held')",[id,r.id,actor,r.version,slot.start,slot.end,deadline]);
 await reserve(tx,r,slot,deadline,id);
}
async function swap(tx:Tx,r:BookingRow,p:ProposalRow,now:Date){
 if(p.expires_at<=now||r.start_at<=now)throw changed();
 await tx.query("UPDATE portfolio.consultation_reservations SET state='released',expires_at=NULL WHERE booking_id=$1 AND proposal_id IS NULL AND state='confirmed'",[r.id]);
 const q=await tx.query("UPDATE portfolio.consultation_reservations SET state='confirmed',proposal_id=NULL,expires_at=NULL WHERE proposal_id=$1 AND state='held' AND expires_at>now() RETURNING id",[p.id]);if(!q.rowCount)throw changed();
 await tx.query("UPDATE portfolio.consultation_proposals SET state='accepted' WHERE id=$1",[p.id]);await tx.query("UPDATE portfolio.consultations SET start_at=$2,end_at=$3 WHERE id=$1",[r.id,p.start_at,p.end_at]);
}
async function changeVersion(tx:Tx,r:BookingRow,now:Date,action:string,actor:'owner'|'guest'){
 await tx.query("UPDATE portfolio.consultations SET version=version+1,updated_at=now() WHERE id=$1",[r.id]);await revoke(tx,r.id,actor==='owner');const current=await booking(tx,r.id);await event(tx,current,action,actor);await statusMail(tx,current,now,action==='request_change'?'change':action==='offer_alternate'?'alternate':current.state);await reminder(tx,current,now);return current;
}
export async function guestAction(grant:string,input:unknown){const a=parse(guestActionSchema,input);
 return inBooking(async tx=>{await expireConsultations(tx);const r=await cap(tx,'grant',grant);const now=await dbNow(tx);
 if(a.action==='acknowledge_decline'){
  if(r.version!==a.version||r.state!=='declined')throw changed();
  if(!(await tx.query("SELECT 1 FROM portfolio.booking_events WHERE booking_id=$1 AND action='decline_acknowledged'",[r.id])).rowCount)await event(tx,r,'decline_acknowledged','guest');
  return {booking:await dto(tx,r,now),grant:await freshGrant(tx,r,now)};
 }
 if(r.version!==a.version||r.start_at<=now||!['pending','confirmed'].includes(r.state))throw changed();
 let current:BookingRow;if(a.action==='cancel')current=await terminate(tx,r,'cancelled','guest',now);
 else{
  if(r.state!=='confirmed')throw changed();const p=await proposal(tx,r.id,now);
  if(a.action==='request_change'){if(p)throw changed();await propose(tx,r,a,'guest',now)}
  else{if(!p||p.id!==a.proposalId)throw changed();if(a.action==='accept_alternate'){if(p.actor!=='owner')throw changed();await swap(tx,r,p,now)}
   else if(a.action==='decline_alternate'){if(p.actor!=='owner')throw changed();await clearProposal(tx,r,p,'declined')}
   else{if(p.actor!=='guest')throw changed();await clearProposal(tx,r,p,'withdrawn')}}
  current=await changeVersion(tx,r,now,a.action,'guest');
 }return {booking:await dto(tx,current,now),grant:await freshGrant(tx,current,now)};
 });
}
function assertOwnerAction(r:BookingRow,a:OwnerAction,now:Date,p:ProposalRow|null){
 if(r.version!==a.version)throw changed();
 if(a.action==='approve'||a.action==='decline'){if(r.state!=='pending'||!r.hold_expires||r.hold_expires<=now)throw changed()}
 else if(a.action==='complete'||a.action==='no_show'){if(r.state!=='confirmed'||r.end_at>now)throw changed()}
 else if(a.action==='cancel'){if(r.state!=='confirmed'||r.start_at<=now)throw changed()}
 else{if(r.state!=='confirmed'||r.start_at<=now)throw changed();
  if(a.action==='offer_alternate'){if((p?.id??null)!==a.proposalId)throw changed()}
  else if(!('proposalId' in a)||!p||p.id!==a.proposalId||p.actor!=='guest')throw changed();
 }
}
export async function doOwnerAction(id:string,input:unknown,fresh:(tx:Tx,scope:string,proof:string)=>Promise<unknown>){const a=parse(ownerActionSchema,input);
 await checkDatabase();return withTransaction(async tx=>{await fresh(tx,bookingActionScope(id,a),a.proof);await lockBookingCapacity(tx);await expireConsultations(tx);const r=await booking(tx,id,true),now=await dbNow(tx),p=await proposal(tx,id,now);assertOwnerAction(r,a,now,p);
 let current:BookingRow;
 if(a.action==='approve'){
  const q=await tx.query("UPDATE portfolio.consultation_reservations SET state='confirmed',expires_at=NULL WHERE booking_id=$1 AND proposal_id IS NULL AND state='held' AND expires_at>now() RETURNING id",[id]);if(!q.rowCount)throw changed();
  await tx.query("UPDATE portfolio.consultations SET state='confirmed',confirmed_at=now(),hold_expires=NULL,meeting_cipher=$2 WHERE id=$1",[id,seal(id,'meeting',a.meeting)]);current=await changeVersion(tx,r,now,'confirmed','owner')
 }else if(a.action==='decline'||a.action==='cancel'||a.action==='complete'||a.action==='no_show')current=await terminate(tx,r,({decline:'declined',cancel:'cancelled',complete:'completed',no_show:'no_show'} as const)[a.action],'owner',now);
 else{
  if(a.action==='approve_change')await swap(tx,r,p!,now);
  else if(a.action==='decline_change')await clearProposal(tx,r,p!,'declined');
  else if(a.action==='offer_alternate'){if(p)await clearProposal(tx,r,p,'superseded');await propose(tx,r,a,'owner',now)}else throw changed()
  current=await changeVersion(tx,r,now,a.action,'owner');
 }return ownerDTO(tx,current,now,await readPolicy(tx));
 });
}
async function ownerDTO(tx:Tx,r:BookingRow,now:Date,p:BookingPolicy):Promise<OwnerBooking>{const events=(await tx.query('SELECT version,action,actor,created_at FROM portfolio.booking_events WHERE booking_id=$1 ORDER BY created_at DESC,event_id DESC LIMIT 200',[r.id])).rows.map(e=>({version:e.version,action:e.action,actor:e.actor,at:e.created_at.toISOString()}));
 const d=details(r),delivery=(await tx.query("SELECT id,purpose,state,disposition,attempts,created_at,completed_at FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose LIKE 'booking_%' ORDER BY created_at DESC LIMIT 100",[r.id])).rows.map(m=>({id:m.id,purpose:m.purpose,state:m.state,disposition:m.disposition,attempts:m.attempts,createdAt:m.created_at.toISOString(),completedAt:m.completed_at?.toISOString()??null}));
 let contextLabel:string|null=null;
 if(d.context?.kind==='project')contextLabel=(await tx.query("SELECT s.projection->>'title' AS title FROM portfolio.project_public_snapshots s JOIN portfolio.project_records r ON r.id=s.project_id WHERE s.project_id=$1 AND s.locale='en' AND r.state='published' AND r.published_revision_id IS NOT NULL",[d.context.id])).rows[0]?.title??null;
 if(d.context?.kind==='service')contextLabel=(await tx.query("SELECT i->>'title' AS title FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind CROSS JOIN LATERAL jsonb_array_elements(s.projection->'items') i WHERE s.kind='services' AND s.locale='en' AND r.state='published' AND i->>'id'=$1",[d.context.id])).rows[0]?.title??null;
 return {...await dto(tx,r,now),details:d,locale:r.locale,events,delivery,contextLabel,scheduleConflict:['pending','confirmed'].includes(r.state)&&!allowsExisting(p,r)};
}
export async function ownerBooking(id:string){await checkDatabase();return withTransaction(async tx=>{const r=await booking(tx,id);if(!r.verified_at)throw missing();return ownerDTO(tx,r,await dbNow(tx),await readPolicy(tx))})}
export async function ownerBookings(status:string,query:string,page:number){if(!['pending','confirmed','changes','past','all'].includes(status)||query.length>120||!Number.isInteger(page)||page<0||page>1000)throw bad();await checkDatabase();
 return withTransaction(async tx=>{const now=await dbNow(tx);
  const select=`SELECT c.* FROM portfolio.consultations c WHERE c.verified_at IS NOT NULL AND c.state NOT IN ('purged','unverified','conflict')
   AND ($1='all' OR ($1='pending' AND state='pending' AND hold_expires>$2)
    OR ($1='confirmed' AND state='confirmed' AND NOT EXISTS(SELECT 1 FROM portfolio.consultation_proposals p WHERE p.booking_id=c.id AND p.state='held' AND p.expires_at>$2))
    OR ($1='changes' AND state='confirmed' AND EXISTS(SELECT 1 FROM portfolio.consultation_proposals p WHERE p.booking_id=c.id AND p.state='held' AND p.expires_at>$2))
    OR ($1='past' AND (state IN ('declined','expired','cancelled','completed','no_show') OR (state='pending' AND hold_expires<=$2)))) ORDER BY start_at DESC,id`;
  const rows=(await tx.query<BookingRow>(select+(query?' LIMIT 5001':' LIMIT 21 OFFSET $3'),query?[status,now]:[status,now,page*20])).rows;
  // Date/status filtering and pagination occur in PostgreSQL; textual search decrypts only a bounded owner-authorized result set.
  if(query&&rows.length>5000)throw new AppError('INVALID_INPUT','consultations.searchTooBroad');
  const matches=query?rows.filter(r=>{const d=details(r);return [d.name,d.company,d.email,d.purpose,r.id].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())}):rows;
  const window=query?matches.slice(page*20,page*20+21):matches;
  const items=[];for(const row of window.slice(0,20)){const d=details(row);items.push({...await dto(tx,row,now),name:d.name,company:d.company})}
  return {items,page,hasMore:window.length>20};
 });
}
export async function purgeConsultation(tx:Tx,id:string){await lockBookingCapacity(tx);const r=await booking(tx,id,true);if(!terminalStates.includes(r.state)&&!(r.state==='unverified'&&r.created_at.getTime()+24*hour<=(await dbNow(tx)).getTime()))throw changed();
 await release(tx,id);await tx.query("DELETE FROM portfolio.booking_capabilities WHERE booking_id=$1",[id]);await tx.query("UPDATE portfolio.consultations SET state='purged',email_digest=NULL,private_cipher=NULL,meeting_cipher=NULL,hold_expires=NULL,timezone='Asia/Kabul',locale='en',updated_at=now(),version=version+1 WHERE id=$1",[id]);
}
export async function communicationStillCurrent(tx:Tx,input:{purpose:string;recordId:string;recordVersion:number|null}):Promise<boolean>{
 await lockBookingCapacity(tx);const r=(await tx.query<BookingRow>('SELECT * FROM portfolio.consultations WHERE id=$1',[input.recordId])).rows[0];if(!r||r.state==='purged'||r.version!==input.recordVersion)return false;
 const now=await dbNow(tx);if(input.purpose==='booking_verify')return r.state==='unverified'&&r.created_at.getTime()+24*hour>now.getTime();
 if(input.purpose==='booking_reminder')return r.state==='confirmed'&&r.start_at>now;
 return !!r.verified_at;
}
