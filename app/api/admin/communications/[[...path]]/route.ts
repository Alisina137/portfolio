import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {withTransaction} from '@/lib/server/db';
import {listCommunications,reviewCommunication} from '@/lib/server/phase4/communications';
import {listRetention,listPrivacyRequests,retentionDetail,mutateRetention,retentionScope,closePrivacyRequest} from '@/lib/server/phase4/retention';
import {getJobStatus,runCommunicationLocal,currentCommunication,applyContactCommunicationOutcome,retentionHooks} from '@/lib/server/phase4/runtime';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
function parse<T>(s:z.ZodType<T>,v:unknown){const p=s.safeParse(v);if(!p.success)throw new AppError('INVALID_INPUT','communications.invalid');return p.data;}
const proof=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export async function GET(request:Request,{params}:Context){
 try{await requireOwner(request);const p=(await params).path??[],page=parse(z.coerce.number().int().min(0).max(1000),new URL(request.url).searchParams.get('page')??0);
  if(p.length===1&&p[0]==='delivery')return ok({...await listCommunications(page),job:await getJobStatus()});
  if(p.length===1&&p[0]==='retention')return ok(await listRetention(page));
  if(p.length===1&&p[0]==='privacy-requests')return ok(await listPrivacyRequests(page));
  if(p.length===2&&p[0]==='retention')return ok(await retentionDetail(p[1]));
  throw new AppError('NOT_FOUND','communications.notFound');
 }catch(e){return fail(e);}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const p=(await params).path??[];
  if(p.length===1&&p[0]==='run-local')return ok({processed:await runCommunicationLocal()});
  const body=await jsonBody(request,8192);
  if(p.length===1&&p[0]==='delivery-review'){
   const d=parse(z.object({id:z.uuid(),version:z.number().int().positive(),action:z.enum(['retry','reconcile-accepted','reconcile-failed']),proof,evidenceReviewed:z.literal(true)}).strict(),body);
   return ok(await withTransaction(async tx=>{await requireFreshOwner(request,'communications.'+d.action+':'+d.id+':'+d.version,d.proof,tx);await reviewCommunication(tx,d,currentCommunication,applyContactCommunicationOutcome);return {completed:true};}));
  }
  if(p.length===1&&p[0]==='retention-review'){
   const d=parse(z.object({id:z.uuid(),kind:z.enum(['consultation','contact','privacy_request']),version:z.number().int().nonnegative(),action:z.enum(['extend','purge']),days:z.number().int().min(1).max(180).optional(),reason:z.string().max(1000).optional(),proof}).strict(),body);
   return ok(await withTransaction(async tx=>{await requireFreshOwner(request,retentionScope(d),d.proof,tx);return mutateRetention(tx,d,retentionHooks);}));
  }
  if(p.length===1&&p[0]==='privacy-close'){
   const d=parse(z.object({id:z.uuid(),version:z.number().int().positive(),proof,evidenceReviewed:z.literal(true)}).strict(),body);
   return ok(await withTransaction(async tx=>{await requireFreshOwner(request,'privacy.close:'+d.id+':'+d.version,d.proof,tx);return closePrivacyRequest(tx,d.id,d.version);}));
  }
  throw new AppError('NOT_FOUND','communications.notFound');
 }catch(e){return fail(e);}
}
