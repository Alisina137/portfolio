import {NextResponse} from 'next/server';
import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {ownerEntry} from '@/lib/server/auth/service';
export const runtime='nodejs',dynamic='force-dynamic';
export async function POST(request:Request,{params}:{params:Promise<{action:string}>}){
 try{assertSameOrigin(request,configuredOrigin());const {action}=await params;const result=await ownerEntry(request,action,await jsonBody(request));const response=ok(result.data);
 for(const c of result.cookies??[])response.cookies.set(c.name,c.value,{path:c.path,httpOnly:true,secure:runtimeEnvironment()==='production',sameSite:'lax',...(c.seconds>=0?{maxAge:c.seconds}:{})});
 response.headers.set('Referrer-Policy','no-referrer');return response;
 }catch(e){return fail(e);}
}
