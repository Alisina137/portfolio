import {z} from 'zod';
import {requireOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {previewExport,requestExport,listExports,exportDetail,processExport,issueExportGrant,consumeExport} from '@/lib/server/phase5/exports';
import {reviewSchema,grantSchema,downloadSchema} from '@/lib/shared/phase5/exports';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
function parse<T>(s:z.ZodType<T>,v:unknown){const p=s.safeParse(v);if(!p.success)throw new AppError('INVALID_INPUT','exports.invalid');return p.data;}
const id=(v:string)=>parse(z.uuid(),v);
export async function GET(request:Request,{params}:Context){try{await requireOwner(request);const p=(await params).path??[];if(!p.length){const search=new URL(request.url).searchParams;return ok(await listExports(request,Object.fromEntries(search)));}if(p.length===1)return ok(await exportDetail(request,id(p[0])));throw new AppError('NOT_FOUND','exports.notFound');}catch(e){return fail(e);}}
export async function POST(request:Request,{params}:Context){try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const p=(await params).path??[],body=await jsonBody(request,8192);
 if(p.length===1&&p[0]==='preview')return ok(await previewExport(request,body));
 if(p.length===1&&p[0]==='request'){const d=parse(reviewSchema,body);return ok(await requestExport(request,d.reviewId,d.proof),{status:202});}
 if(p.length===2&&p[1]==='process'){parse(z.object({}).strict(),body);return ok(await processExport(request,id(p[0])));}
 if(p.length===2&&p[1]==='download-grant'){const d=parse(grantSchema,body);return ok(await issueExportGrant(request,id(p[0]),d.version,d.proof));}
 if(p.length===2&&p[1]==='download'){const d=parse(downloadSchema,body),file=await consumeExport(request,id(p[0]),d.receipt);return new Response(file.payload,{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="'+file.filename+'"','Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Portfolio-Artifact-SHA256':file.hash}});}
 throw new AppError('NOT_FOUND','exports.notFound');
}catch(e){return fail(e);}}
