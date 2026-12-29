import {z} from 'zod';
import {checkDatabase} from '@/lib/server/db';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {requestPrivacy,verifyPrivacy} from '@/lib/server/phase4/retention';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 try{assertSameOrigin(request,configuredOrigin());await checkDatabase();const input=await jsonBody(request,8192);
  const p=z.discriminatedUnion('action',[z.object({action:z.literal('request'),email:z.string().email().max(254),locale:z.enum(['en','fa']),kind:z.enum(['access','correction','delete']),details:z.string().max(2000)}).strict(),z.object({action:z.literal('verify'),token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict()]).safeParse(input);
  if(!p.success)throw new AppError('INVALID_INPUT','privacy.invalid');
  return ok(p.data.action==='request'?await requestPrivacy(p.data):await verifyPrivacy(p.data.token));
 }catch(e){return fail(e);}
}
