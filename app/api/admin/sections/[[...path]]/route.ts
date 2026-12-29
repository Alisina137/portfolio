import {requireOwner} from '@/lib/server/owner-auth';
import {checkDatabase,getPool} from '@/lib/server/db';
import {AppError,fail,ok} from '@/lib/server/http';
import {handleSection} from '@/lib/server/phase2/route-handler';
import {sectionDefinitions} from '@/lib/server/phase2/registry';
import type {SectionKind} from '@/lib/shared/phase2/sections';
export const dynamic='force-dynamic';
type Context={params:Promise<{path?:string[]}>};
async function route(request:Request,{params}:Context){
 try{const {path=[]}=await params;
  if(path.length===0&&request.method==='GET'){await requireOwner(request);await checkDatabase();const {rows}=await getPool().query("SELECT kind,id,version,state,draft_revision_id AS \"draftId\",published_revision_id AS \"publishedId\",updated_at AS \"updatedAt\" FROM portfolio.section_records ORDER BY kind");return ok(rows);}
  if(path.length<1||path.length>2)throw new AppError('NOT_FOUND','content.notFound');
  const def=sectionDefinitions.get(path[0] as SectionKind);if(!def)throw new AppError('NOT_FOUND','content.notFound');
  return await handleSection(def,request,path[1]);
 }catch(e){return fail(e)}
}
export {route as GET,route as PATCH,route as POST};
