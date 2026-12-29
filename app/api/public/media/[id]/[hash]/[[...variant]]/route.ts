import {publishedImage} from '@/lib/server/editorial/media';
import {AppError,fail} from '@/lib/server/http';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string;hash:string;variant?:string[]}>};
export async function GET(request:Request,{params}:Context){
 try{
  const {id,hash,variant}=await params;
  if(variant&&variant.length!==1)throw new AppError('NOT_FOUND','media.notFound');
  const result=await publishedImage(id,hash,variant?.[0]??'full');
  // Even conditional reads require current published-reference authorization.
  const headers={'Content-Type':'image/webp','Cache-Control':'public, max-age=60, must-revalidate','ETag':result.etag,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Disposition':'inline'};
  if(request.headers.get('if-none-match')===result.etag)return new Response(null,{status:304,headers});
  return new Response(new Uint8Array(result.data),{headers});
 }catch(e){return fail(e)}
}
