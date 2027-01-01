import 'server-only';
import {deferCommunication} from './deferred';
import {drainCommunications} from './communications';
import {contactCommunicationStillCurrent} from './contacts';
import {getPool} from '../db';

/** Only the committed contact verification event is eligible. Unknown sends
 * remain fenced for review; the scheduled durable worker remains a fallback. */
export function scheduleContactVerification(id:string|undefined){
 if(!id)return;
 deferCommunication(async()=>{
  try{
   for(const delay of [0,6000,16000]){
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    const row=(await getPool().query("SELECT state FROM portfolio.communication_outbox WHERE id=$1 AND purpose='contact_verify' AND expires_at>now()",[id])).rows[0];
    if(row?.state!=='queued')return;
    await drainCommunications({onlyId:id,limit:1,check:contactCommunicationStillCurrent});
   }
  }catch{console.error('[contact-delivery] Deferred verification attempt failed; durable outbox retained.');}
 });
}
