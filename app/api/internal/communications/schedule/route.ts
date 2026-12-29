import {jsonBody,ok,fail} from '@/lib/server/http';
import {validateScheduledForward,runScheduledCommunication} from '@/lib/server/phase4/runtime';
export const dynamic='force-dynamic';
export async function POST(request:Request){try{const body=await jsonBody(request,1024);return ok(await runScheduledCommunication(validateScheduledForward(request,body)));}catch(e){return fail(e);}}
