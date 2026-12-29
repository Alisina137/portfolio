import {requireOwner} from '@/lib/server/owner-auth';
import {ok,fail} from '@/lib/server/http';
import {dashboard} from '@/lib/server/operations/service';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{await requireOwner(request);return ok(await dashboard())}catch(e){return fail(e)}}
