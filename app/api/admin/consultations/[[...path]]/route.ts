import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,fail,jsonBody,ok} from '@/lib/server/http';
import {availabilityPolicy,adminSlotBoard,saveAvailability,availabilityScope,ownerBookings,ownerBooking,doOwnerAction,bookingActionScope,slotsFor,parse} from '@/lib/server/phase4/consultations';
import {scheduleBookingUpdates} from '@/lib/server/phase4/booking-delivery';
import {policySchema,ownerActionSchema,tokenSchema,dateSchema,modeSchema} from '@/lib/shared/phase4/consultations';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
const missing=()=>new AppError('NOT_FOUND','consultations.notFound');
async function route(request:Request,{params}:Context){try{const parts=(await params).path??[];if(parts.length>2)throw missing();const [id,action]=parts;await requireOwner(request);
 if(request.method==='GET'){if(!id){const p=new URL(request.url).searchParams;return ok(await ownerBookings(p.get('status')??'pending','',Number(p.get('page')??0)))}if(id==='availability'&&!action)return ok(await availabilityPolicy());if(id==='availability'&&action==='board'){const q=new URL(request.url).searchParams;return ok(await adminSlotBoard(parse(modeSchema,q.get('mode')),parse(dateSchema,q.get('date'))))}if(!action)return ok(await ownerBooking(parse(z.uuid(),id)));if(action==='slots'){const b=await ownerBooking(parse(z.uuid(),id));const p=new URL(request.url).searchParams;return ok(await slotsFor(b.mode,parse(dateSchema,p.get('date')),Number(p.get('days')??7),b.id))}throw missing()}
 if(!['POST','PATCH'].includes(request.method))throw missing();assertSameOrigin(request,configuredOrigin());const body=await jsonBody(request,80*1024);
 const fresh=(tx:Parameters<typeof requireFreshOwner>[3],scope:string,proof:string)=>requireFreshOwner(request,scope,proof,tx);
 if(id==='availability'){
  if(action==='review'){const p=parse(policySchema,body);return ok({scope:availabilityScope(p)})}
  if(!action&&request.method==='PATCH'){const input=parse(z.object({policy:policySchema,proof:tokenSchema.shape.token}).strict(),body);return ok(await saveAvailability(input.policy,fresh,input.proof))}
 }
 if(id==='search'&&!action){const d=parse(z.object({status:z.enum(['pending','confirmed','changes','past','all']),query:z.string().max(120),page:z.number().int().min(0).max(1000)}).strict(),body);return ok(await ownerBookings(d.status,d.query,d.page))}
 const uuid=parse(z.uuid(),id);if(action==='review'){const parsed=parse(ownerActionSchema,{...body as object,proof:'x'.repeat(43)});return ok({scope:bookingActionScope(uuid,parsed)})}
 if(action==='decision'){const result=await doOwnerAction(uuid,body,fresh);scheduleBookingUpdates(result.id);return ok(result);}throw missing();
}catch(e){return fail(e)}}
export {route as GET,route as POST,route as PATCH};
