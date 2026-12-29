import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {cookieToken} from '@/lib/server/owner-auth';
import {assertSameOrigin,jsonBody,ok,fail,AppError} from '@/lib/server/http';
import {eventSchema} from '@/lib/shared/phase5/analytics';
import {acceptEvent,eventFromRequest} from '@/lib/server/phase5/analytics';
export const runtime='nodejs',dynamic='force-dynamic';
export async function POST(request:Request){
 try{assertSameOrigin(request,configuredOrigin());
  const p=eventSchema.safeParse(await jsonBody(request,1024));if(!p.success)throw new AppError('INVALID_INPUT','analytics.invalid');
  eventFromRequest(request,p.data);
  return ok(await acceptEvent(cookieToken(request.headers,runtimeEnvironment()==='production'?'__Host-portfolio-consent':'portfolio-consent'),p.data));
 }catch(e){return fail(e);}
}
