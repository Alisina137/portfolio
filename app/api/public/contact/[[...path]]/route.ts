import {assertSameOrigin,AppError,fail,jsonBody,ok} from '@/lib/server/http';
import {configuredOrigin} from '@/lib/server/config';
import {communicationMode} from '@/lib/server/phase4/communications';
import {submitContact,verifyContact,contactVerificationStatus} from '@/lib/server/phase4/contacts';
import {scheduleContactVerification} from '@/lib/server/phase4/contact-delivery';
export const dynamic='force-dynamic';
export const maxDuration=90;
type Context={params:Promise<{path?:string[]}>};
export async function POST(request:Request,{params}:Context){try{
 assertSameOrigin(request,configuredOrigin());const path=(await params).path??[],input=await jsonBody(request,24*1024);
 if(!path.length){const result=await submitContact(input,true);scheduleContactVerification('deliveryId' in result?result.deliveryId:undefined);return ok({pending:true,localTesting:communicationMode()==='local'},{status:202});}
 if(path.length===1&&path[0]==='verify')return ok(await verifyContact(input));
 if(path.length===1&&path[0]==='status')return ok(await contactVerificationStatus(input));
 throw new AppError('NOT_FOUND','contact.linkInvalid');
}catch(e){return fail(e)}}
