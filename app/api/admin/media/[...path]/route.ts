import {z} from 'zod';
import {requireOwner,requireFreshOwner} from '@/lib/server/owner-auth';
import {configuredOrigin} from '@/lib/server/config';
import {withTransaction} from '@/lib/server/db';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
import {createMediaPreviewTicket,verifyMediaPreviewTicket} from '@/lib/server/editorial/preview-ticket';
import {assetDetails,assetsList,assetsPage,stageMedia,mediaStageSchema,mediaMetadataSchema,updateMediaMetadata,completeMedia,readBoundedImage,privateImage,retireMedia} from '@/lib/server/editorial/media';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
const retireSchema=z.object({version:z.number().int().positive(),proof:z.string().min(1).max(2048),confirmed:z.literal(true)}).strict();
function parse<T>(schema:z.ZodType<T>,body:unknown){const p=schema.safeParse(body);if(!p.success)throw new AppError('INVALID_INPUT','media.invalidMetadata');return p.data;}
const idOk=(s:string)=>z.uuid().safeParse(s).success;
function missing():never{throw new AppError('NOT_FOUND','media.notFound')}
export async function GET(request:Request,{params}:Context){
 try{const owner=await requireOwner(request);const {path}=await params;
  if(path.length===1&&path[0]==='list'){const params=new URL(request.url).searchParams;return ok(params.has('page')?await assetsPage(params):await assetsList());}
  if(path.length===1&&idOk(path[0]))return ok(await assetDetails(path[0]));
  if(path.length===2&&idOk(path[0])&&path[1]==='preview-token'){
   const asset=await assetDetails(path[0]);if(asset.state!=='validated')missing();
   const ticket=createMediaPreviewTicket(path[0],owner.sessionScope);return ok({path:'/api/admin/media/'+path[0]+'/preview?ticket='+ticket,downloadPath:'/api/admin/media/'+path[0]+'/download?ticket='+ticket});
  }
  if(path.length===2&&idOk(path[0])&&['preview','download'].includes(path[1])){
   verifyMediaPreviewTicket(new URL(request.url).searchParams.get('ticket'),path[0],owner.sessionScope);
   const result=await privateImage(path[0],path[1]==='download'?'full':'480');return new Response(new Uint8Array(result.data),{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Content-Disposition':path[1]==='download'?'attachment; filename="portfolio-image.webp"':'inline','Referrer-Policy':'no-referrer'}});
  }
  missing();
 }catch(e){return fail(e)}
}
export async function POST(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;
  if(path.length===1&&path[0]==='stage')return ok(await stageMedia(parse(mediaStageSchema,await jsonBody(request,4096))),{status:201});
  if(path.length===2&&idOk(path[0])&&path[1]==='complete'){
   const type=request.headers.get('content-type')??'';
   if(!['image/png','image/jpeg','image/webp'].includes(type))throw new AppError('UNSUPPORTED_MEDIA','media.invalidImage');
   const version=Number(request.headers.get('x-asset-version'));
   const filename=request.headers.get('x-file-name')??'';
   return ok(await completeMedia(path[0],await readBoundedImage(request),type,filename,version));
  }
  if(path.length===2&&idOk(path[0])&&path[1]==='retire'){
   const input=parse(retireSchema,await jsonBody(request,4096));
   await withTransaction(async tx=>{await requireFreshOwner(request,'media.retire:'+path[0]+':'+input.version,input.proof,tx);await retireMedia(tx,path[0],input.version)});
   return ok(await assetDetails(path[0]));
  }
  missing();
 }catch(e){return fail(e)}
}

export async function PATCH(request:Request,{params}:Context){
 try{assertSameOrigin(request,configuredOrigin());await requireOwner(request);const {path}=await params;if(path.length!==1||!idOk(path[0]))missing();return ok(await updateMediaMetadata(path[0],parse(mediaMetadataSchema,await jsonBody(request,16384))))}catch(e){return fail(e)}
}
