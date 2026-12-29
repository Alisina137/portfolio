import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {assertSameOrigin,jsonBody,ok,fail,AppError} from '@/lib/server/http';
import {withTransaction} from '@/lib/server/db';
import {activationSchema,activationScope,defaultAnalyticsRange,reportFiltersSchema} from '@/lib/shared/phase5/analytics';
import {analyticsConfig,analyticsReport,updateAnalytics} from '@/lib/server/phase5/analytics';
export const runtime='nodejs',dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
const notFound=()=>new AppError('NOT_FOUND','page.notFound');
export async function GET(request:Request,{params}:Context){
 try{await requireOwner(request);const path=(await params).path??[];
  if(!path.length)return ok(await analyticsConfig());
  if(path.length===1&&path[0]==='report'){
   const search=new URL(request.url).searchParams;
   if([...search.keys()].some(v=>!['from','to','locale','surface'].includes(v))||[...new Set(search.keys())].some(v=>search.getAll(v).length!==1))throw new AppError('INVALID_INPUT','analytics.invalid');
   const p=reportFiltersSchema.safeParse({...defaultAnalyticsRange(),...Object.fromEntries(search)});
   if(!p.success)throw new AppError('INVALID_INPUT','analytics.invalid');
   return ok(await analyticsReport(p.data));
  }
  throw notFound();
 }catch(e){return fail(e);}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const path=(await params).path??[];
  if(path.length!==1||path[0]!=='review')throw notFound();
  const p=activationSchema.safeParse(await jsonBody(request,2048));if(!p.success)throw new AppError('INVALID_INPUT','analytics.invalid');
  return ok(await withTransaction(tx=>updateAnalytics(tx,p.data,()=>requireFreshOwner(request,activationScope(p.data),p.data.proof,tx))));
 }catch(e){return fail(e);}
}
