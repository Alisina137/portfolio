import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {assertSameOrigin,jsonBody,ok,fail,AppError} from '@/lib/server/http';
import {backupStatus,runDailyBackup,dayKey,runBackupMaintenance} from '@/lib/server/phase5/backup';
import {backupRetryScope} from '@/lib/shared/phase5/backup';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
export async function GET(request:Request,{params}:Context){try{await requireOwner(request);const p=(await params).path??[];if(p.length)throw new AppError('NOT_FOUND','backup.notFound');return ok(await backupStatus())}catch(e){return fail(e)}}
export async function POST(request:Request,{params}:Context){try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const p=(await params).path??[];if(p.length!==1||p[0]!=='retry')throw new AppError('NOT_FOUND','backup.notFound');
 const input=z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),version:z.number().int().min(0),confirmed:z.literal(true),proof:z.string().length(43)}).strict().safeParse(await jsonBody(request,4096));if(!input.success||input.data.day!==dayKey())throw new AppError('INVALID_INPUT','backup.invalid');
 const d=input.data;await requireFreshOwner(request,backupRetryScope(d.day,d.version),d.proof);const result=await runDailyBackup({manual:true,expectedVersion:d.version,day:d.day});await runBackupMaintenance();return ok(result)
}catch(e){return fail(e)}}
