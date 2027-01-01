import 'server-only';
import {deferCommunication} from './deferred';
import {drainCommunications} from './communications';
import {communicationStillCurrent} from './consultations';
import {getPool} from '../db';

/** Run only the committed verification event after the response. The durable
 * outbox remains the source of truth if the web process stops. Claims and
 * domain checks are shared with the scheduled worker, so concurrent workers
 * cannot send the same event twice. Unknown provider outcomes never retry. */
export function scheduleBookingVerification(id:string|undefined){
 if(!id)return;
 deferCommunication(async()=>{
  try{
   for(const delay of [0,6000,16000]){
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    const row=(await getPool().query<{state:string}>(
     "SELECT state FROM portfolio.communication_outbox WHERE id=$1 AND purpose='booking_verify' AND expires_at>now()",[id])).rows[0];
    if(row?.state!=='queued')return;
    await drainCommunications({onlyId:id,limit:1,check:communicationStillCurrent});
   }
  }catch{
   // Never log guest data, links, credentials or provider responses.
   console.error('[booking-delivery] Deferred verification attempt failed; durable outbox retained.');
  }
 });
}

/** Owner decisions and secure management links should not wait for the next cron.
 * Only due, current status/manage events for this exact booking are considered. */
export function scheduleBookingUpdates(bookingId:string){
 deferCommunication(async()=>{
  try{
   const rows=(await getPool().query<{id:string}>("SELECT id FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose IN ('booking_status','booking_manage') AND state='queued' AND due_at<=now() ORDER BY created_at DESC LIMIT 5",[bookingId])).rows;
   for(const row of rows)await drainCommunications({onlyId:row.id,limit:1,check:communicationStillCurrent});
  }catch{console.error('[booking-delivery] Deferred status attempt failed; durable outbox retained.');}
 });
}
