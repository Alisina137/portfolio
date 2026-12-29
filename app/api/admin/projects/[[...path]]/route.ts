import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,fail,jsonBody,ok} from '@/lib/server/http';
import {invalidatePublicProfile} from '@/lib/server/public-profile';
import {listProjects,createProject,readProject,saveProject,projectHistory,reviewProject,publishProject,archiveProject,restoreProject} from '@/lib/server/phase3/projects';
import {sectionReviewInput,sectionPublishInput,sectionArchiveInput} from '@/lib/server/phase2/sections';
import type {z} from 'zod';
export const dynamic='force-dynamic';
function parse<T>(s:z.ZodType<T>,v:unknown){const p=s.safeParse(v);if(!p.success)throw new AppError('INVALID_INPUT','content.invalidFields');return p.data;}
function refresh(){try{invalidatePublicProfile();return 'invalidated' as const}catch{return 'pending_revalidation' as const}}
type Context={params:Promise<{path?:string[]}>};
async function route(request:Request,{params}:Context){
 try{
  const {path=[]}=await params;if(path.length>2)throw new AppError('NOT_FOUND','content.notFound');const [id,action]=path;
  if(request.method==='GET'){await requireOwner(request);if(!id)return ok(await listProjects());if(!action)return ok(await readProject(id));if(action==='history')return ok(await projectHistory(id));}
  else if(request.method==='POST'||request.method==='PATCH'){
   assertSameOrigin(request,configuredOrigin());const owner=await requireOwner(request),body=await jsonBody(request,512*1024);
   if(request.method==='PATCH'&&id&&!action)return ok(await saveProject(id,body));
   if(request.method==='POST'){
    if(!id)return ok(await createProject(body),{status:201});
    const fresh=(tx:Parameters<typeof requireFreshOwner>[3],scope:string,proof:string)=>requireFreshOwner(request,scope,proof,tx);
    if(action==='review')return ok(await reviewProject(id,parse(sectionReviewInput,body),owner.sessionScope));
    if(action==='publish'){const result=await publishProject(id,parse(sectionPublishInput,body),owner.sessionScope,fresh);return ok({...result,cacheRefresh:refresh()});}
    if(action==='archive'){const result=await archiveProject(id,parse(sectionArchiveInput,body),fresh);return ok({...result,cacheRefresh:refresh()});}
    if(action==='restore')return ok(await restoreProject(id,parse(sectionArchiveInput,body),fresh));
   }
  }
  throw new AppError('NOT_FOUND','content.notFound');
 }catch(e){return fail(e)}
}
export {route as GET,route as POST,route as PATCH};
