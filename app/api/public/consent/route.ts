import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {cookieToken} from '@/lib/server/owner-auth';
import {assertSameOrigin,jsonBody,ok,fail,AppError} from '@/lib/server/http';
import {consentInputSchema} from '@/lib/shared/phase5/analytics';
import {readConsent,chooseConsent,consentCookieSeconds} from '@/lib/server/phase5/analytics';
export const runtime='nodejs',dynamic='force-dynamic';
const cookieName=()=>runtimeEnvironment()==='production'?'__Host-portfolio-consent':'portfolio-consent';
export async function GET(request:Request){try{return ok(await readConsent(cookieToken(request.headers,cookieName())));}catch(e){return fail(e);}}
export async function POST(request:Request){
 try{
  assertSameOrigin(request,configuredOrigin());const p=consentInputSchema.safeParse(await jsonBody(request,2048));
  if(!p.success)throw new AppError('INVALID_INPUT','analytics.invalid');
  const result=await chooseConsent(cookieToken(request.headers,cookieName()),p.data),response=ok(result.state);
  const time=result.state.expiresAt?Math.max(0,Math.min(consentCookieSeconds,Math.ceil((Date.parse(result.state.expiresAt)-Date.now())/1000))):0;
  response.cookies.set(cookieName(),result.token??'',{path:'/',httpOnly:true,secure:runtimeEnvironment()==='production',sameSite:'strict',maxAge:result.token?time:0});
  return response;
 }catch(e){return fail(e);}
}
