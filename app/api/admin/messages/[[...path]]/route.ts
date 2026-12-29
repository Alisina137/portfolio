import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,fail,jsonBody,ok} from '@/lib/server/http';
import {listContacts,readContact,triageContact,saveReply,discardReply,reviewReply,sendReply} from '@/lib/server/phase4/contacts';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
async function route(request:Request,{params}:Context){try{const path=(await params).path??[],[id,action]=path;const missing=()=>{throw new AppError('NOT_FOUND','messages.notFound')};if(path.length>2)missing();const owner=await requireOwner(request);if(request.method==='GET'){if(!id){const params=new URL(request.url).searchParams;return ok(await listContacts({filter:params.get('filter')??undefined,cursor:params.get('cursor')??undefined,sort:params.get('sort')??undefined}))}if(!action)return ok(await readContact(id));}
 if(request.method==='POST'){assertSameOrigin(request,configuredOrigin());const body=await jsonBody(request,32*1024);if(id==='search'&&!action)return ok(await listContacts(body));if(!id||!action)missing();if(action==='triage')return ok(await triageContact(id,body));if(action==='draft')return ok(await saveReply(id,body));if(action==='discard')return ok(await discardReply(id,body));if(action==='review')return ok(await reviewReply(id,body,owner.sessionScope));if(action==='send')return ok(await sendReply(id,body,owner.sessionScope,(tx,scope,proof)=>requireFreshOwner(request,scope,proof,tx)));}
 return missing();
 }catch(e){return fail(e)}}
export {route as GET,route as POST};
