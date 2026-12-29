import {z} from 'zod';
import {requireOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {sourcePacket,selectionSchema,importSuggestion,applySuggestion,localSuggestion,versionSchema} from '@/lib/server/editorial/content';
import {importSuggestionSchema} from '@/lib/shared/editorial';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
function parse<T>(schema:z.ZodType<T>,body:unknown){const p=schema.safeParse(body);if(!p.success)throw new AppError('INVALID_INPUT','translation.invalid');return p.data;}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;
  const body=await jsonBody(request,65536);
  if(path.length===1&&path[0]==='export')return ok(await sourcePacket(parse(selectionSchema,body)));
  if(path.length===1&&path[0]==='import')return ok(await importSuggestion(parse(importSuggestionSchema,body)));
  if(path.length===1&&path[0]==='local')return ok(await localSuggestion(parse(selectionSchema,body)));
  if(path.length===2&&z.uuid().safeParse(path[0]).success&&['apply','discard'].includes(path[1])){
   const input=parse(z.object({version:versionSchema,editedText:z.string().trim().min(1).max(8000).optional()}).strict(),body);return ok(await applySuggestion(path[0],input.version,path[1]==='apply',input.editedText));
  }
  throw new AppError('NOT_FOUND','translation.notFound');
 }catch(e){return fail(e)}
}
