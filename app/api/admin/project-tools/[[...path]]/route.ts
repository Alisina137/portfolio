import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {invalidatePublicProfile} from '@/lib/server/public-profile';
import {readCuration,saveCuration,reviewCuration,publishCuration,readEligibleRelations,saveCurationSchema,reviewCurationSchema,publishCurationSchema} from '@/lib/server/phase3/curation';
import {lookupImport,createImportedDraft} from '@/lib/server/phase3/github-import';

export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
function route(path?:string[]){return (path??[]).join('/')}
function missing():never{throw new AppError('NOT_FOUND','content.notFound')}
function parse<T>(schema:z.ZodType<T>,value:unknown){const out=schema.safeParse(value);if(!out.success)throw new AppError('INVALID_INPUT','projects.invalidFields');return out.data}
export async function GET(request:Request,{params}:Context){
 try{await requireOwner(request);const action=route((await params).path);
  if(action==='curation')return ok(await readCuration());
  if(action==='relations')return ok(await readEligibleRelations());
  missing();
 }catch(e){return fail(e)}
}
export async function PATCH(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);
  if(route((await params).path)==='curation')return ok(await saveCuration(parse(saveCurationSchema,await jsonBody(request,64*1024))));
  missing();
 }catch(e){return fail(e)}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());const owner=await requireOwner(request);const action=route((await params).path);
  const body=await jsonBody(request,64*1024);
  if(action==='curation/review')return ok(await reviewCuration(parse(reviewCurationSchema,body),owner.sessionScope));
  if(action==='curation/publish'){
   const result=await publishCuration(parse(publishCurationSchema,body),owner.sessionScope,(tx,scope,proof)=>requireFreshOwner(request,scope,proof,tx));
   try{invalidatePublicProfile()}catch{/* exact public generation has changed; revalidation will recover */}
   return ok(result);
  }
  if(action==='import/lookup')return ok(await lookupImport(parse(z.object({repository:z.string().max(220)}).strict(),body).repository,owner.userId,owner.sessionScope));
  if(action==='import/create')return ok(await createImportedDraft(body,owner.sessionScope),{status:201});
  missing();
 }catch(e){return fail(e)}
}
