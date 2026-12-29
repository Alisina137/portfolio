import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {withTransaction} from '@/lib/server/db';
import {refreshHealth,alerts,auditHistory,transitionAlert} from '@/lib/server/operations/service';
import {alertFilterSchema,auditFilterSchema,alertMutationSchema} from '@/lib/shared/operations';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
function parse<T>(schema:z.ZodType<T>,input:unknown){const p=schema.safeParse(input);if(!p.success)throw new AppError('INVALID_INPUT','operations.invalidFilter');return p.data;}
export async function GET(request:Request,{params}:Context){
 try{await requireOwner(request);const {path}=await params,q=Object.fromEntries(new URL(request.url).searchParams);
  if(path.length===1&&path[0]==='health')return ok(await refreshHealth());
  if(path.length===1&&path[0]==='alerts')return ok(await alerts(parse(alertFilterSchema,q)));
  if(path.length===1&&path[0]==='activity')return ok(await auditHistory(parse(auditFilterSchema,q)));
  throw new AppError('NOT_FOUND','operations.notFound')
 }catch(e){return fail(e)}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;
  if(path.length===2&&path[0]==='health'&&path[1]==='refresh')return ok(await refreshHealth(true));
  if(path.length===2&&path[0]==='alerts'&&['acknowledge','resolve'].includes(path[1])){
   const input=parse(alertMutationSchema,await jsonBody(request,4096));const action=path[1] as 'acknowledge'|'resolve';
   const result=await withTransaction(async tx=>{await requireFreshOwner(request,'operations.alert.'+action+':'+input.id+':'+input.version,input.proof,tx);return transitionAlert(tx,input.id,input.version,action)});
   return ok(result)
  }
  throw new AppError('NOT_FOUND','operations.notFound')
 }catch(e){return fail(e)}
}
