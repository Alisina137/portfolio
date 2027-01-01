import {z} from 'zod';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {cookieToken} from '@/lib/server/owner-auth';
import {dateSchema,modeSchema,tokenSchema,linkSchema,editEmailSchema} from '@/lib/shared/phase4/consultations';
import {slotsFor,createBooking,resendBooking,verifyBooking,manageExchange,guestBooking,guestAction,requestManageLink,guardBookingProofAttempt,bookingVerificationDelivery,currentGuestBooking,parse} from '@/lib/server/phase4/consultations';
import {type NextResponse} from 'next/server';
import {scheduleBookingVerification,scheduleBookingUpdates} from '@/lib/server/phase4/booking-delivery';
export const dynamic='force-dynamic';
export const maxDuration=90;
const header=(response:Response)=>{response.headers.set('Referrer-Policy','no-referrer');response.headers.set('X-Robots-Tag','noindex, nofollow');response.headers.set('Cache-Control','private, no-store, max-age=0');return response};
const cookieName=(kind:'draft'|'grant')=>(runtimeEnvironment()==='production'?'__Secure-':'')+'portfolio-booking-'+kind;
const token=(request:Request,kind:'draft'|'grant')=>{const v=cookieToken(request.headers,cookieName(kind));if(!v)throw new AppError('NOT_FOUND','consultations.linkUnavailable');return v};
const set=(response:NextResponse,kind:'draft'|'grant',value:string)=>response.cookies.set(cookieName(kind),value,{httpOnly:true,secure:runtimeEnvironment()==='production',sameSite:'strict',path:'/api/public/consultations',maxAge:kind==='draft'?86400:900});
function source(request:Request){return runtimeEnvironment()==='production'&&process.env.PORTFOLIO_TRUST_PROXY==='true'?(request.headers.get('x-forwarded-for')??'unknown').split(',').at(-1)!.trim().slice(0,128):'local'}
const missing=()=>new AppError('NOT_FOUND','consultations.linkUnavailable');
type Context={params:Promise<{path?:string[]}>};
async function route(request:Request,{params}:Context){try{
 const action=(await params).path?.join('/')??'';const u=new URL(request.url);
 if(request.method==='GET'){
  if(action==='slots'){return header(ok(await slotsFor(parse(modeSchema,u.searchParams.get('mode')),parse(dateSchema,u.searchParams.get('date')),Number(u.searchParams.get('days')??7))))}
  if(action==='current')return header(ok(await currentGuestBooking(cookieToken(request.headers,cookieName('grant'))??undefined)));
  if(action==='delivery')return header(ok(await bookingVerificationDelivery(token(request,'draft'))));
  if(action==='manage')return header(ok(await guestBooking(token(request,'grant'))));
  if(action==='manage/slots'){const b=await guestBooking(token(request,'grant'));if(b.state!=='confirmed'||new Date(b.start)<=new Date())throw missing();return header(ok(await slotsFor(b.mode,parse(dateSchema,u.searchParams.get('date')),Number(u.searchParams.get('days')??7),b.id)))}
  throw missing();
 }
 if(request.method!=='POST')throw missing();
 assertSameOrigin(request,configuredOrigin());const body=await jsonBody(request,16*1024);
 if(action==='request'){const current=await currentGuestBooking(cookieToken(request.headers,cookieName('grant'))??undefined);if(current)throw new AppError('CONFLICT','consultations.activeRequest');const {draft,deliveryId,...data}=await createBooking(body,source(request));scheduleBookingVerification(deliveryId);const response=ok(data,{status:201});set(response,'draft',draft);return header(response)}
 if(action==='resend'||action==='change-email'){const email=action==='change-email'?parse(editEmailSchema,body).email:undefined;
  if(action==='resend')parse(z.object({}).strict(),body);
  const {draft,deliveryId,...data}=await resendBooking(token(request,'draft'),source(request),email);scheduleBookingVerification(deliveryId);const response=ok(data);set(response,'draft',draft);return header(response);
 }
 if(action==='verify'||action==='exchange'){await guardBookingProofAttempt(source(request));const raw=parse(tokenSchema,body).token;const {grant,booking}=action==='verify'?await verifyBooking(raw):await manageExchange(raw);scheduleBookingUpdates(booking.id);const response=ok(booking);set(response,'grant',grant);return header(response)}
 if(action==='manage'){const {grant,booking}=await guestAction(token(request,'grant'),body);scheduleBookingUpdates(booking.id);const response=ok(booking);set(response,'grant',grant);return header(response)}
 if(action==='link'){const d=parse(linkSchema,body);const {deliveryId,updateBookingId,...result}=await requestManageLink(d.email,d.locale,source(request),d.reference);scheduleBookingVerification(deliveryId);if(updateBookingId)scheduleBookingUpdates(updateBookingId);return header(ok(result))}
 throw missing();
}catch(e){return header(fail(e))}}
export {route as GET,route as POST};
