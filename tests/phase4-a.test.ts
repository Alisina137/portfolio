import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {getPool,withTransaction} from '../lib/server/db';
import {decrypt} from '../lib/server/auth/crypto';
import {addDate,kabulDate,pairedTime,candidates,policySchema,setHourMode,hourModeEnabled,hourlyBlocks,type BookingPolicy} from '../lib/shared/phase4/consultations';
import {availabilityPolicy,saveAvailability,slotsFor,adminSlotBoard,createBooking,verifyBooking,guestBooking,manageExchange,doOwnerAction,guestAction,ownerBooking,ownerBookings,expireConsultations,communicationStillCurrent,bookingActionScope} from '../lib/server/phase4/consultations';
import * as adminRoute from '../app/api/admin/consultations/[[...path]]/route';
import * as publicRoute from '../app/api/public/consultations/[[...path]]/route';
const proof='x'.repeat(43);
const win=(start=480,end=720)=>({start,end,modes:['online','in_person'] as const});
function policy(version=0):BookingPolicy{return {version,enabled:true,horizonDays:30,noticeHours:24,bufferMin:0,maxDaily:3,weekly:Array.from({length:7},(_,weekday)=>({weekday,window:{...win(),modes:['online','in_person']}})),exceptions:[]}}
async function queuedToken(id:string,purpose:string){const r=(await getPool().query("SELECT id,payload_cipher FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose=$2 ORDER BY created_at DESC LIMIT 1",[id,purpose])).rows[0];assert.ok(r);const d=JSON.parse(decrypt('communication:'+r.id,r.payload_cipher));return (d.text as string).match(/#([A-Za-z0-9_-]{43})/)![1]}
async function bookingId(draftToken:string){const rows=await getPool().query("SELECT c.id FROM portfolio.consultations c ORDER BY created_at DESC,id DESC LIMIT 100");return rows.rows[0].id as string}
const fresh=(expected:string)=>async(_tx:unknown,scope:string,p:string)=>{assert.equal(scope,expected);assert.equal(p,proof)};
async function reviewAction(id:string,a:any){return doOwnerAction(id,{...a,proof},fresh(bookingActionScope(id,{...a,proof})))}
after(async()=>{await getPool().end()});
test('booking schedule closed by default, validated overlap and Kabul time/date, bounded slots and owner version',async()=>{
 const now=new Date(),date=addDate(kabulDate(now),3);const empty=await availabilityPolicy();assert.equal(empty.enabled,false);assert.equal((await slotsFor('online',date)).slots.length,0);
 assert.equal(policySchema.safeParse({...policy(),weekly:[{weekday:1,window:{...win(),modes:['online']}},{weekday:1,window:{...win(600,700),modes:['in_person']}}]}).success,false);
 assert.equal(policySchema.safeParse({...policy(),exceptions:[{date,reason:'',windows:[]},{date,reason:'duplicate',windows:[]}]}).success,false);
 const saved=await saveAvailability(policy(empty.version));assert.equal(saved.policy.version,empty.version+1);await assert.rejects(saveAvailability(policy(empty.version)),{code:'CONFLICT'});
 const a=await slotsFor('online',date,1),b=await slotsFor('in_person',date,1);assert.deepEqual(a.slots,b.slots);assert.equal(a.slots.length,4);assert.equal(a.blocks.length,4);assert.ok(a.blocks.every(b=>b.state==='available'));
 assert.equal(a.slots[0].start,date+'T03:30:00.000Z');assert.equal(new Date(a.slots[1].start).getTime()-new Date(a.slots[0].start).getTime(),60*60000);
 assert.notEqual(pairedTime(a.slots[0].start,'America/Los_Angeles').local,pairedTime(a.slots[0].start,'America/Los_Angeles').kabul);
 assert.equal(candidates(saved.policy,addDate(date,95),'online',now).length,0);
});
test('20 real simultaneous same-slot verifications: one bounded hold, no pre-verification capacity, exact private guest/owner lifecycle and atomic reschedule',async()=>{
 const date=addDate(kabulDate(new Date()),4),slot=(await slotsFor('online',date,1)),first=slot.slots[0];
 const fixture=(i:number)=>({mode:i%2?'online':'in_person',start:first.start,availabilityVersion:slot.version,locale:i%2?'en':'fa',timezone:'America/Los_Angeles',privacyAccepted:true,details:{name:'Fixture '+i,email:'race-'+i+'@test.invalid',phone:'+93701234567',company:'Individual',purpose:'Synthetic isolated case',budget:{kind:'undecided'},timeline:'undecided',context:null}});
 const created=await Promise.all(Array.from({length:20},(_,i)=>createBooking(fixture(i),'test-source-'+i)));
 assert.equal(created.length,20);assert.ok(created.every(r=>r.state==='verification_queued'));
 const duplicate=await createBooking(fixture(0),'test-source-0');assert.equal(duplicate.state,'verification_queued');
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultations WHERE state='unverified'")).rows[0].n,20);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.communication_outbox WHERE purpose='booking_verify'")).rows[0].n,20);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state='held'")).rows[0].n,0);
 assert.equal((await ownerBookings('all','',0)).items.length,0);
 const rows=(await getPool().query("SELECT id FROM portfolio.consultations WHERE state='unverified'")).rows;
 const tokens=await Promise.all(rows.map(r=>queuedToken(r.id,'booking_verify')));
 const verified=await Promise.all(tokens.map(t=>verifyBooking(t)));const winner=verified.find(v=>v.booking.state==='pending')!;
 assert.equal(verified.filter(v=>v.booking.state==='pending').length,1);assert.equal(verified.filter(v=>v.booking.state==='conflict').length,19);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state='held'")).rows[0].n,1);
 assert.ok(new Date(winner.booking.holdExpires!).getTime()<=Date.now()+24*3600000);
 assert.ok(new Date(winner.booking.holdExpires!)<new Date(first.start));
 assert.ok(!(await slotsFor('in_person',date,1)).slots.some(s=>s.start===first.start));
 await assert.rejects(verifyBooking(tokens[0]),{code:'NOT_FOUND'});
 await assert.rejects(manageExchange(tokens[0]),{code:'NOT_FOUND'});
 const id=winner.booking.id,owner=await ownerBooking(id);assert.equal(owner.details.purpose,'Synthetic isolated case');assert.equal((await guestBooking(winner.grant)).state,'pending');assert.equal('details' in await guestBooking(winner.grant),false);
 const cipher=(await getPool().query('SELECT private_cipher,email_digest FROM portfolio.consultations WHERE id=$1',[id])).rows[0];assert.ok(!cipher.private_cipher.includes(owner.details.email));assert.notEqual(cipher.email_digest,owner.details.email);
 const req={action:'approve',version:owner.version,confirmed:true,meeting:{instructions:'Private joining instructions',link:'https://example.com/meeting'}};
 const confirmed=await reviewAction(id,req);assert.equal(confirmed.state,'confirmed');assert.ok(confirmed.meeting);
 await assert.rejects(reviewAction(id,req),{code:'CONFLICT'});
 await assert.rejects(reviewAction(id,{action:'no_show',version:confirmed.version,confirmed:true}),{code:'CONFLICT'});
 assert.equal((await guestBooking(winner.grant)).state,'confirmed');
 const managed=await manageExchange(await queuedToken(id,'booking_status'));assert.equal(managed.booking.meeting?.instructions,'Private joining instructions');
 const second=(await slotsFor(confirmed.mode,date,1,id)).slots.find(s=>s.start!==first.start)!;
 const proposed=await guestAction(managed.grant,{action:'request_change',version:managed.booking.version,start:second.start,availabilityVersion:slot.version,confirmed:true});assert.equal(proposed.booking.start,first.start);assert.equal(proposed.booking.proposal?.start,second.start);
 const saved=await saveAvailability({...await availabilityPolicy(),enabled:false});assert.ok(saved.conflicts.some(r=>r.id===id));
 assert.equal((await ownerBooking(id)).state,'confirmed');assert.equal((await ownerBooking(id)).proposal?.start,second.start);
 const changed=await reviewAction(id,{action:'approve_change',version:proposed.booking.version,proposalId:proposed.booking.proposal!.id,confirmed:true});assert.equal(changed.start,second.start);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE booking_id=$1 AND state='confirmed'",[id])).rows[0].n,1);
 assert.equal(await withTransaction(tx=>communicationStillCurrent(tx,{purpose:'booking_reminder',recordId:id,recordVersion:confirmed.version})),false);
 assert.equal(await withTransaction(tx=>communicationStillCurrent(tx,{purpose:'booking_reminder',recordId:id,recordVersion:changed.version})),true);
 const reopened=await saveAvailability({...saved.policy,enabled:true});const third=(await slotsFor(changed.mode,date,1,id)).slots.find(s=>s.start!==second.start)!;
 const alt=await reviewAction(id,{action:'offer_alternate',version:changed.version,proposalId:null,start:third.start,availabilityVersion:reopened.policy.version,confirmed:true});assert.equal(alt.start,second.start);assert.equal(alt.proposal?.actor,'owner');
 const guest=await manageExchange(await queuedToken(id,'booking_status'));const accepted=await guestAction(guest.grant,{action:'accept_alternate',version:guest.booking.version,proposalId:guest.booking.proposal!.id,confirmed:true});assert.equal(accepted.booking.start,third.start);
 const final=await guestAction(accepted.grant,{action:'cancel',version:accepted.booking.version,confirmed:true});assert.equal(final.booking.state,'cancelled');assert.equal(final.booking.meeting,null);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE booking_id=$1 AND state IN ('held','confirmed')",[id])).rows[0].n,0);
});
test('expired holds are reconciled before new reservations; guest and admin routes fail closed without grants',async()=>{
 const current=await availabilityPolicy();if(!current.enabled)await saveAvailability({...current,enabled:true});const date=addDate(kabulDate(new Date()),5),slots=await slotsFor('online',date,1),first=slots.slots[0];
 await createBooking({mode:'online',start:first.start,availabilityVersion:slots.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,details:{name:'Expiry',email:'expiry@test.invalid',phone:'+93701234567',company:'Individual',purpose:'Synthetic expiry',budget:{kind:'undecided'},timeline:'undecided',context:null}},'expiry-source');
 const id=(await getPool().query("SELECT id FROM portfolio.consultations WHERE state='unverified' ORDER BY created_at DESC LIMIT 1")).rows[0].id;
 const v=await verifyBooking(await queuedToken(id,'booking_verify'));assert.equal(v.booking.state,'pending');
 await getPool().query("UPDATE portfolio.consultations SET hold_expires=now()-interval '1 second' WHERE id=$1",[id]);await getPool().query("UPDATE portfolio.consultation_reservations SET expires_at=now()-interval '1 second' WHERE booking_id=$1",[id]);
 assert.equal((await guestBooking(v.grant)).state,'expired');assert.ok((await slotsFor('online',date,1)).slots.some(s=>s.start===first.start));
 assert.equal(await withTransaction(tx=>expireConsultations(tx)),1);assert.equal((await ownerBooking(id)).state,'expired');
 const ctx=(path:string[])=>({params:Promise.resolve({path})});const origin=process.env.PORTFOLIO_APP_ORIGIN!;
 const anonymous=await adminRoute.GET(new Request(origin+'/api/admin/consultations'),ctx([]));assert.equal(anonymous.status,401);
 const guest=await publicRoute.GET(new Request(origin+'/api/public/consultations/manage'),ctx(['manage']));assert.equal(guest.status,404);assert.equal(guest.headers.get('Cache-Control')?.includes('no-store'),true);
 const cross=await publicRoute.POST(new Request(origin+'/api/public/consultations/link',{method:'POST',headers:{'origin':'https://attacker.invalid','content-type':'application/json'},body:'{}'}),ctx(['link']));assert.equal(cross.status,403);
});

test('hourly board separates available, pending, booked and disabled without exposing guests',async()=>{
 const current=await availabilityPolicy(),date=addDate(kabulDate(new Date()),10);
 const w={start:480,end:720,modes:['online','in_person'] as ('online'|'in_person')[]};
 const windows=setHourMode([w],660,'online',false);
 assert.equal(hourModeEnabled(windows,660,'online'),false);
 assert.equal(hourModeEnabled(windows,660,'in_person'),true);
 const saved=await saveAvailability({...current,enabled:true,bufferMin:0,maxDaily:4,
  weekly:Array.from({length:7},(_,weekday)=>({weekday,window:w})),
  exceptions:[{date,windows,reason:'Synthetic private reason'}]});
 const initial=await slotsFor('online',date,1);
 assert.equal(initial.slots.length,3);
 assert.deepEqual(initial.blocks.map(b=>b.state),['available','available','available','unavailable']);
 assert.equal(new Date(hourlyBlocks(date)[0].end).getTime()-new Date(hourlyBlocks(date)[0].start).getTime(),3600000);
 async function request(index:number,email:string){
  await createBooking({mode:'online',start:initial.slots[index].start,availabilityVersion:saved.policy.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,
   details:{name:'Fixture',email,phone:'+93701234567',company:'Individual',purpose:'Synthetic hourly case',budget:{kind:'undecided'},timeline:'undecided',context:null}},email);
  const id=(await getPool().query("SELECT id FROM portfolio.consultations WHERE state='unverified' ORDER BY created_at DESC,id DESC LIMIT 1")).rows[0].id;
  return {id,result:await verifyBooking(await queuedToken(id,'booking_verify'))};
 }
 const pending=await request(0,'hourly-pending@test.invalid');assert.equal(pending.result.booking.state,'pending');
 const confirmed=await request(1,'hourly-confirmed@test.invalid');const owner=await ownerBooking(confirmed.id);
 await reviewAction(confirmed.id,{action:'approve',version:owner.version,confirmed:true,meeting:{instructions:'Synthetic instructions',link:''}});
 const publicBoard=await slotsFor('online',date,1),admin=await adminSlotBoard('online',date);
 assert.deepEqual(publicBoard.blocks.map(b=>b.state),['pending','unavailable','available','unavailable']);
 assert.deepEqual(admin.blocks.map(b=>b.state),['pending','booked','available','disabled']);
 assert.equal(publicBoard.slots.length,1);
 assert.ok(!JSON.stringify(publicBoard).includes('Synthetic private reason'));
 assert.ok(!JSON.stringify(publicBoard).includes(confirmed.id));
 const ctx=(path:string[])=>({params:Promise.resolve({path})});
 const denied=await adminRoute.GET(new Request(process.env.PORTFOLIO_APP_ORIGIN+'/api/admin/consultations/availability/board?date='+date+'&mode=online'),ctx(['availability','board']));
 assert.equal(denied.status,401);
});

test('verified email has one active request; a decline remains until explicitly acknowledged',async()=>{
 const p=await availabilityPolicy();if(!p.enabled)await saveAvailability({...p,enabled:true});
 const date=addDate(kabulDate(new Date()),14),slots=await slotsFor('online',date,1);
 const email='one-active-'+Date.now()+'@test.invalid';
 const make=(i:number)=>createBooking({mode:'online',start:slots.slots[i].start,availabilityVersion:slots.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,
  details:{name:'Synthetic guest',email,phone:'+93701234567',company:'Individual',purpose:'Synthetic request',budget:{kind:'undecided'},timeline:'undecided',context:null}},'one-active-source-'+i);
 const first=await make(0),second=await make(1);
 const a=await verifyBooking(await queuedTokenForDelivery(first.deliveryId!)),b=await verifyBooking(await queuedTokenForDelivery(second.deliveryId!));
 assert.equal(a.booking.state,'pending');assert.equal(b.booking.id,a.booking.id);
 assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE booking_id=$1 AND state='held'",[a.booking.id])).rows[0].n,1);
 const declined=await reviewAction(a.booking.id,{action:'decline',version:a.booking.version,confirmed:true});
 const visible=await guestBooking(a.grant);assert.equal(visible.state,'declined');assert.equal(visible.needsAcknowledgement,true);
 const third=await make(2),blocked=await verifyBooking(await queuedTokenForDelivery(third.deliveryId!));assert.equal(blocked.booking.id,a.booking.id);assert.equal(blocked.booking.needsAcknowledgement,true);
 const ack=await guestAction(blocked.grant,{action:'acknowledge_decline',version:declined.version,confirmed:true});assert.equal(ack.booking.needsAcknowledgement,false);
 const again=await make(3),fresh=await verifyBooking(await queuedTokenForDelivery(again.deliveryId!));assert.notEqual(fresh.booking.id,a.booking.id);assert.equal(fresh.booking.state,'pending');
});
async function queuedTokenForDelivery(id:string){const r=(await getPool().query('SELECT payload_cipher FROM portfolio.communication_outbox WHERE id=$1',[id])).rows[0];assert.ok(r);const p=JSON.parse(decrypt('communication:'+id,r.payload_cipher));return (p.text as string).match(/#([A-Za-z0-9_-]{43})/)![1]}

test('only the selected hour is blocked, including legacy buffered reservations',async()=>{
 const current=await availabilityPolicy();
 const saved=await saveAvailability({...current,enabled:true,bufferMin:0,maxDaily:4,
  weekly:Array.from({length:7},(_,weekday)=>({weekday,window:{start:480,end:720,modes:['online','in_person'] as ('online'|'in_person')[]}})),exceptions:[]});
 const pool=getPool();
 for(const index of [0,2,3]){
  const date=addDate(kabulDate(new Date()),20+index);
  const initial=await slotsFor('online',date,1);
  assert.equal(initial.slots.length,4);
  const start=initial.slots[index].start;
  const email='adjacent-'+index+'@test.invalid';
  const created=await createBooking({mode:'online',start,availabilityVersion:saved.policy.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,
   details:{name:'Fixture',email,phone:'+93701234567',company:'Individual',purpose:'Synthetic adjacency test',budget:{kind:'undecided'},timeline:'undecided',context:null}},email);
  const result=await verifyBooking(await queuedTokenForDelivery(created.deliveryId!));
  assert.equal(result.booking.state,'pending');
  // Simulate a pre-migration reservation whose stored block_end includes a buffer.
  await pool.query("UPDATE portfolio.consultation_reservations SET block_end=end_at+interval '15 minutes' WHERE booking_id=$1",[result.booking.id]);
  const expected:string[]=Array.from({length:4},(_,i)=>i===index?'pending':'available');
  assert.deepEqual((await adminSlotBoard('online',date)).blocks.map(b=>b.state),expected);
  assert.deepEqual((await slotsFor('in_person',date,1)).blocks.map(b=>b.state),expected);
  const owner=await ownerBooking(result.booking.id);
  await reviewAction(result.booking.id,{action:'approve',version:owner.version,confirmed:true,meeting:{instructions:'Synthetic',link:''}});
  expected[index]='booked';
  assert.deepEqual((await adminSlotBoard('online',date)).blocks.map(b=>b.state),expected);
  const neighbor=initial.slots[index===0?1:index-1];
  const next=await createBooking({mode:'in_person',start:neighbor.start,availabilityVersion:saved.policy.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,
   details:{name:'Neighbor',email:'neighbor-'+index+'@test.invalid',phone:'+93701234567',company:'Individual',purpose:'Synthetic adjacent booking',budget:{kind:'undecided'},timeline:'undecided',context:null}},'neighbor-'+index);
  assert.equal((await verifyBooking(await queuedTokenForDelivery(next.deliveryId!))).booking.state,'pending');
  const duplicateEmail='duplicate-'+index+'@test.invalid';
  await assert.rejects(createBooking({mode:'online',start,availabilityVersion:saved.policy.version,locale:'en',timezone:'Asia/Kabul',privacyAccepted:true,
   details:{name:'Duplicate',email:duplicateEmail,phone:'+93701234567',company:'Individual',purpose:'Synthetic duplicate',budget:{kind:'undecided'},timeline:'undecided',context:null}},duplicateEmail),{code:'CONFLICT'});
 }
});
