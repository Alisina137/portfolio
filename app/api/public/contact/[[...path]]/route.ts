import {assertSameOrigin,AppError,fail,jsonBody,ok} from '@/lib/server/http';
import {configuredOrigin} from '@/lib/server/config';
import {communicationMode} from '@/lib/server/phase4/communications';
import {submitContact,verifyContact} from '@/lib/server/phase4/contacts';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
export async function POST(request:Request,{params}:Context){try{assertSameOrigin(request,configuredOrigin());const path=(await params).path??[],input=await jsonBody(request,24*1024);if(!path.length)return ok({...await submitContact(input),localTesting:communicationMode()==='local'},{status:202});if(path.length===1&&path[0]==='verify')return ok(await verifyContact(input));throw new AppError('NOT_FOUND','contact.linkInvalid')}catch(e){return fail(e)}}
