import { readPublicSnapshot } from '@/lib/server/public-profile';
import { AppError,fail,ok } from '@/lib/server/http';
import { isLocale } from '@/lib/shared/i18n';
export const dynamic='force-dynamic';
export async function GET(request:Request){
  const locale=new URL(request.url).searchParams.get('locale');
  if(!isLocale(locale))return fail(new AppError('INVALID_INPUT','locale.invalid'));
  const state=await readPublicSnapshot(locale);
  if(state.status==='unavailable')return fail(new AppError('UNAVAILABLE','service.unavailable'));
  const headers={'Cache-Control':'public, max-age=0, must-revalidate','ETag':state.etag,'X-Robots-Tag':'noindex, nofollow'};
  if(request.headers.get('if-none-match')===state.etag)return new Response(null,{status:304,headers});
  return ok(state.snapshot,{version:state.snapshot.generation,headers,publicResponse:true});
}
