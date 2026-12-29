import {publishedWebsiteImage} from '@/lib/server/phase2/website-public';
import {fail} from '@/lib/server/http';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string;hash:string;variant:string}>};
export async function GET(request:Request,{params}:Context){
 try{
  const {id,hash,variant}=await params;const result=await publishedWebsiteImage(id,hash,variant);
  const headers={'Content-Type':'image/webp','Cache-Control':'public, max-age=0, must-revalidate','ETag':result.etag,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Disposition':'inline'};
  if(request.headers.get('if-none-match')===result.etag)return new Response(null,{status:304,headers});
  return new Response(new Uint8Array(result.data),{headers});
 }catch(e){return fail(e)}
}
