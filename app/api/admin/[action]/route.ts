import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {assertSameOrigin,jsonBody,ok,fail,AppError} from '@/lib/server/http';
import {ownerAdmin,adminInfo} from '@/lib/server/auth/service';
import {requireOwner} from '@/lib/server/owner-auth';
import {getPool} from '@/lib/server/db';
import {createHash} from 'node:crypto';
import {storage} from '@/lib/server/editorial/storage';
export const runtime='nodejs',dynamic='force-dynamic';
type Context={params:Promise<{action:string}>};
export async function GET(request:Request,{params}:Context){try{const {action}=await params;if(action==='avatar'){const s=await requireOwner(request);const a=(await getPool().query<{avatar_key:string|null;avatar_sha256:string|null}>('SELECT avatar_key,avatar_sha256 FROM portfolio.owner_profile WHERE owner_id=$1',[s.userId])).rows[0];if(!a?.avatar_key||!a.avatar_sha256)throw new AppError('NOT_FOUND','page.notFound');const bytes=await storage().get(a.avatar_key);if(createHash('sha256').update(bytes).digest('hex')!==a.avatar_sha256)throw new AppError('UNAVAILABLE','media.storageUnavailable');return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});}return ok(await adminInfo(request,action));}catch(e){return fail(e);}}
async function mutate(request:Request,{params}:Context){try{assertSameOrigin(request,configuredOrigin());const {action}=await params;if(request.method==='PATCH'&&action!=='profile')throw new AppError('NOT_FOUND','page.notFound');const result=await ownerAdmin(request,action,await jsonBody(request,['profile-avatar','profile'].includes(action)?14*1024*1024:64*1024));const response=ok(result.data);for(const c of result.cookies??[])response.cookies.set(c.name,c.value,{path:c.path,httpOnly:true,secure:runtimeEnvironment()==='production',sameSite:'lax',...(c.seconds>=0?{maxAge:c.seconds}:{})});return response;}catch(e){return fail(e);}}
export const POST=mutate,PATCH=mutate;
