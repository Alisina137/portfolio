import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {getEditorialState,saveDraft,history,exactPreview,reviewDraft,publishDraft,archiveProfile,restoreDraft,saveSchema,reviewSchema,publishSchema,archiveSchema,restoreSchema} from '@/lib/server/editorial/content';
import {invalidatePublicProfile} from '@/lib/server/public-profile';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
function parse<T>(schema:z.ZodType<T>,body:unknown){const p=schema.safeParse(body);if(!p.success)throw new AppError('INVALID_INPUT','content.invalidFields',{fieldErrors:Object.fromEntries(p.error.issues.map(i=>[i.path.join('.'),'Check this field.']))});return p.data;}
function cacheRefresh(){try{invalidatePublicProfile();return 'invalidated' as const}catch{return 'pending_revalidation' as const}}
function missing():never{throw new AppError('NOT_FOUND','content.notFound')}
function recordPath(path:string[]){return path[0]==='profile'&&z.uuid().safeParse(path[1]).success}
export async function GET(request:Request,{params}:Context){
 try{await requireOwner(request);const {path}=await params;
  if(path.length===1&&['profile','drafts'].includes(path[0]))return ok(await getEditorialState());
  if(recordPath(path)&&path.length===3&&path[2]==='preview')return ok(await exactPreview(path[1],new URL(request.url).searchParams.get('revision')??undefined));
  if(recordPath(path)&&path.length===3&&path[2]==='revisions')return ok(await history(path[1]));
  missing();
 }catch(e){return fail(e)}
}
export async function PATCH(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;
  if(path.length===1&&path[0]==='profile')return ok(await saveDraft(parse(saveSchema,await jsonBody(request))));
  missing();
 }catch(e){return fail(e)}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());const owner=await requireOwner(request);const {path}=await params;
  if(!recordPath(path)||path.length!==3)missing();
  const body=await jsonBody(request),id=path[1],action=path[2];
  if(action==='review')return ok(await reviewDraft(id,parse(reviewSchema,body),owner.sessionScope));
  if(action==='publish'){
   const input=parse(publishSchema,body);
   const result=await publishDraft(id,input,owner.sessionScope,(tx,scope)=>requireFreshOwner(request,scope,input.proof,tx));
   return ok({...result,cacheRefresh:cacheRefresh()});
  }
  if(action==='archive'){
   const input=parse(archiveSchema,body);
   const result=await archiveProfile(id,input,(tx,scope)=>requireFreshOwner(request,scope,input.proof,tx));
   return ok({...result,cacheRefresh:cacheRefresh()});
  }
  if(action==='restore'){
   const input=parse(restoreSchema,body);
   return ok(await restoreDraft(id,input,(tx,scope)=>requireFreshOwner(request,scope,input.proof,tx)));
  }
  missing();
 }catch(e){return fail(e)}
}
