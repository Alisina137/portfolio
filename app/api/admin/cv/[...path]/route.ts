import {z} from 'zod';
import {requireOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {AppError,assertSameOrigin,ok,fail} from '@/lib/server/http';
import {createMediaPreviewTicket,verifyMediaPreviewTicket} from '@/lib/server/editorial/preview-ticket';
import {listCvFiles,cvFile,uploadCv,privateCv,pdfResponse} from '@/lib/server/phase2/b';
import {readBoundedPdf} from '@/lib/server/phase2/pdf';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
const missing=()=>new AppError('NOT_FOUND','cv.notFound');
export async function GET(request:Request,{params}:Context){
 try{
  const owner=await requireOwner(request),{path}=await params;
  if(path.length===1&&path[0]==='list')return ok(await listCvFiles());
  if(!z.uuid().safeParse(path[0]).success)throw missing();const id=path[0];
  if(path.length===1)return ok(await cvFile(id));
  if(path.length===2&&path[1]==='ticket'){
   await cvFile(id);const ticket=createMediaPreviewTicket('cv:'+id,owner.sessionScope);
   return ok({previewPath:'/api/admin/cv/'+id+'/preview?ticket='+ticket,downloadPath:'/api/admin/cv/'+id+'/download?ticket='+ticket});
  }
  if(path.length===2&&['preview','download'].includes(path[1])){
   verifyMediaPreviewTicket(new URL(request.url).searchParams.get('ticket'),'cv:'+id,owner.sessionScope);
   const f=await privateCv(id);const language=new URL(request.url).searchParams.get('language')==='fa'?'fa':'en';
   return pdfResponse({bytes:f.bytes,language},path[1]==='download',true);
  }
  throw missing();
 }catch(e){return fail(e)}
}
export async function POST(request:Request,{params}:Context){
 try{
  assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;
  if(path.length!==1||path[0]!=='upload')throw missing();
  const mime=request.headers.get('content-type')??'';
  if(mime!=='application/pdf')throw new AppError('UNSUPPORTED_MEDIA','cv.invalidPdf');
  let filename:string;try{filename=decodeURIComponent(request.headers.get('x-file-name')??'')}catch{throw new AppError('UNSUPPORTED_MEDIA','cv.invalidPdf')}
  return ok(await uploadCv(await readBoundedPdf(request),mime,filename),{status:201});
 }catch(e){return fail(e)}
}
