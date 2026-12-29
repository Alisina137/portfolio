import {publicCv,pdfResponse} from '@/lib/server/phase2/b';
import {AppError,fail} from '@/lib/server/http';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 try{
  const q=new URL(request.url).searchParams,locale=q.get('locale');
  if(locale!=='en'&&locale!=='fa')throw new AppError('NOT_FOUND','cv.notFound');
  return pdfResponse(await publicCv(locale,q.get('v')),q.get('download')==='1');
 }catch(e){return fail(e)}
}
