import 'server-only';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok} from '@/lib/server/http';
import {invalidatePublicProfile} from '@/lib/server/public-profile';
import {readSection,saveSection,reviewSection,publishSection,archiveSection,restoreSection,sectionHistory,sectionReviewInput,sectionPublishInput,sectionArchiveInput} from './sections';
import type {SectionDefinition} from './definition';
import type {z} from 'zod';
function parse<T>(s:z.ZodType<T>,v:unknown){const p=s.safeParse(v);if(!p.success)throw new AppError('INVALID_INPUT','content.invalidFields',{fieldErrors:Object.fromEntries(p.error.issues.map(i=>[i.path.join('.'),'Check this field.']))});return p.data;}
function refresh(){try{invalidatePublicProfile();return 'invalidated' as const}catch{return 'pending_revalidation' as const}}
/** Shared route handler: all methods independently authenticate the current owner, and
 * every mutation checks same origin. Publication/recovery confirm an exact proof
 * consumed in the same transaction, not a client authorization flag. */
export async function handleSection<T extends object,P extends object>(def:SectionDefinition<T,P>,request:Request,action?:string){
 const method=request.method.toUpperCase();
 if(method==='GET'){await requireOwner(request);if(!action)return ok(await readSection(def));if(action==='history')return ok(await sectionHistory(def));}
 else if(method==='PATCH'||method==='POST'){
  assertSameOrigin(request,configuredOrigin());const owner=await requireOwner(request);
  if(method==='PATCH'&&!action)return ok(await saveSection(def,await jsonBody(request,512*1024)));
  if(method==='POST'){
   const body=await jsonBody(request,512*1024),proof=(tx:Parameters<typeof requireFreshOwner>[3],scope:string,token:string)=>requireFreshOwner(request,scope,token,tx);
   if(action==='review')return ok(await reviewSection(def,parse(sectionReviewInput,body),owner.sessionScope));
   if(action==='publish'){const r=await publishSection(def,parse(sectionPublishInput,body),owner.sessionScope,proof);return ok({...r,cacheRefresh:refresh()});}
   if(action==='archive'){const r=await archiveSection(def,parse(sectionArchiveInput,body),proof);return ok({...r,cacheRefresh:refresh()});}
   if(action==='restore')return ok(await restoreSection(def,parse(sectionArchiveInput,body),proof));
  }
 }
 throw new AppError('NOT_FOUND','content.notFound');
}
