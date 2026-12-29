import {publicCv,pdfResponse} from '@/lib/server/phase2/b';
import {AppError} from '@/lib/server/http';
export const dynamic='force-dynamic';
type Context={params:Promise<{locale:string}>};
// Browser PDF viewer; no secret ID or raw storage URL. Failure provides a localized safe return.
export async function GET(request:Request,{params}:Context){
 const {locale}=await params;const lang=locale==='fa'?'fa':'en',dir=lang==='fa'?'rtl':'ltr';
 try{
  if(locale!=='en'&&locale!=='fa')throw new AppError('NOT_FOUND','cv.notFound');
  const q=new URL(request.url).searchParams;
  return pdfResponse(await publicCv(locale,q.get('v')),q.get('download')==='1');
 }catch(e){
  const absent=e instanceof AppError&&e.code==='NOT_FOUND';const title=lang==='fa'?(absent?'رزومه هنوز در دسترس نیست.':'باز کردن رزومه ممکن نشد. دوباره تلاش کنید.'):(absent?'CV is not available yet.':'Unable to open the CV. Try again.');
  const back=lang==='fa'?'بازگشت به درباره من':'Return to About';
  const retry=lang==='fa'?'دوباره تلاش کنید':'Try again';
  return new Response('<!doctype html><html lang="'+lang+'" dir="'+dir+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><main style="max-width:44rem;margin:4rem auto;padding:1.5rem;font-family:system-ui;color:#172d46"><h1>'+title+'</h1><p><a href="/'+lang+'#about">'+back+'</a>'+(!absent?' &nbsp; <a href="/'+lang+'/cv">'+retry+'</a>':'')+'</p></main></html>',{status:absent?404:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
 }
}
