import { checkDatabase } from '@/lib/server/db';
import { AppError,fail,ok } from '@/lib/server/http';
export const dynamic='force-dynamic';
export async function GET(){
  try {await checkDatabase();return ok({status:'ready'});}
  catch{return fail(new AppError('UNAVAILABLE','service.unavailable'));}
}
