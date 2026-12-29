import 'server-only';
import {createHash,randomBytes} from 'node:crypto';
import {z} from 'zod';
import {AppError} from '../http';
import {checkDatabase,withTransaction} from '../db';
import {digest} from '../auth/crypto';
import {repositoryIdentity,metadataSchema,importSelectionSchema,type ImportField,type ImportReview,type PublicRepositoryMetadata} from '@/lib/shared/phase3/github-import';
import {blankProject} from '@/lib/shared/phase3/projects';
import {createProjectInTransaction} from './projects';

const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const unavailable=()=>new AppError('UNAVAILABLE','projects.githubUnavailable');
const invalid=()=>new AppError('INVALID_INPUT','projects.githubInvalid');
const limit=128*1024;
const clean=(v:string,n:number)=>v.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)?v.trim():null;
const providerSchema=z.object({private:z.boolean(),visibility:z.string(),name:z.string(),description:z.string().nullable(),language:z.string().nullable(),html_url:z.string(),full_name:z.string(),owner:z.object({login:z.string()})});
async function bounded(response:Response){
 const length=Number(response.headers.get('content-length')??0);
 if(!Number.isFinite(length)||length<0||length>limit||!response.body)throw unavailable();
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>limit){await reader.cancel();throw unavailable()}chunks.push(r.value)}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,n)))}
 catch(e){if(e instanceof AppError)throw e;throw unavailable()}finally{reader.releaseLock()}
}
/** Only the canonical, public, unauthenticated GitHub repository metadata endpoint may be fetched. */
export async function fetchPublicRepository(value:unknown,request:typeof fetch=fetch):Promise<PublicRepositoryMetadata>{
 const id=repositoryIdentity(value);if(!id)throw invalid();
 // Fixed HTTPS origin, no caller headers or alternate paths, no redirect following.
 const endpoint='https://api.github.com/repos/'+encodeURIComponent(id.owner)+'/'+encodeURIComponent(id.name);
 let response:Response;
 try{response=await request(endpoint,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',headers:{'Accept':'application/vnd.github+json','User-Agent':'Alisina-Portfolio-Public-Metadata','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(6000)})}
 catch{throw unavailable()}
 if(response.status===403||response.status===429){try{await response.body?.cancel()}catch{}throw new AppError('RATE_LIMITED','projects.githubRateLimited',{retryAfter:60})}
 if(response.status===404){try{await response.body?.cancel()}catch{}throw new AppError('NOT_FOUND','projects.githubNotPublic')}
 if(!response.ok||!(response.headers.get('content-type')??'').toLowerCase().includes('json')){try{await response.body?.cancel()}catch{}throw unavailable()}
 const parsed=providerSchema.safeParse(await bounded(response));if(!parsed.success)throw unavailable();
 const p=parsed.data,canonical=repositoryIdentity(p.full_name);
 if(p.private||p.visibility!=='public'||!canonical||p.full_name.toLowerCase()!==(id.owner+'/'+id.name).toLowerCase()||p.owner.login.toLowerCase()!==id.owner.toLowerCase()||p.name.toLowerCase()!==id.name.toLowerCase()||p.html_url!=='https://github.com/'+p.full_name)throw new AppError('NOT_FOUND','projects.githubNotPublic');
 const title=clean(p.name,100),summary=clean(p.description??'',350),language=clean(p.language??'',80);
 if(!title||summary===null||language===null)throw unavailable();
 return metadataSchema.parse({repository:p.full_name,title,summary,language,repositoryUrl:p.html_url});
}
async function rate(userId:string){
 const key=digest('rate:github-import',userId);
 await withTransaction(async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(85984125)');
  await tx.query("DELETE FROM portfolio.rate_buckets WHERE scope='github-import' AND expires_at<now()");
  const n=(await tx.query("SELECT COALESCE(sum(counter),0)::int AS n FROM portfolio.rate_buckets WHERE scope='github-import' AND subject_digest=$1 AND window_start>=date_trunc('minute',now()-interval '5 minutes')",[key])).rows[0].n;
  if(n>=8)throw new AppError('RATE_LIMITED','projects.githubRateLimited',{retryAfter:60});
  await tx.query("INSERT INTO portfolio.rate_buckets(scope,subject_digest,window_start,counter,expires_at) VALUES('github-import',$1,date_trunc('minute',now()),1,now()+interval '10 minutes') ON CONFLICT(scope,subject_digest,window_start) DO UPDATE SET counter=portfolio.rate_buckets.counter+1",[key]);
 });
}
export async function lookupImport(value:unknown,userId:string,scope:string,request:typeof fetch=fetch):Promise<ImportReview>{
 if(!repositoryIdentity(value))throw invalid();
 await checkDatabase();await rate(userId);const metadata=await fetchPublicRepository(value,request);const receipt=randomBytes(32).toString('hex');
 await withTransaction(async tx=>{
  await tx.query('DELETE FROM portfolio.project_import_receipts WHERE expires_at<now()');
  await tx.query("INSERT INTO portfolio.project_import_receipts(digest,session_scope_digest,metadata,expires_at) VALUES($1,$2,$3::jsonb,now()+interval '10 minutes')",[sha(receipt),sha(scope),JSON.stringify(metadata)]);
 });
 return {metadata,receipt};
}
export function selectedProjectMetadata(metadata:PublicRepositoryMetadata,fields:readonly ImportField[]){
 const v=metadataSchema.parse(metadata),draft=blankProject();
 if((fields.includes('summary')&&!v.summary)||(fields.includes('language')&&!v.language))throw invalid();
 if(fields.includes('title'))draft.title.en=v.title;
 if(fields.includes('summary')&&v.summary)draft.summary.en=v.summary;
 if(fields.includes('language')&&v.language)draft.technologies=[v.language];
 if(fields.includes('repositoryLink'))draft.links=[{label:{en:'GitHub repository',fa:''},url:v.repositoryUrl,verified:true}];
 return draft;
}
export async function createImportedDraft(input:unknown,scope:string){
 const parsed=importSelectionSchema.safeParse(input);if(!parsed.success)throw invalid();const data=parsed.data;
 await checkDatabase();return withTransaction(async tx=>{
  const receipt=(await tx.query('UPDATE portfolio.project_import_receipts SET consumed_at=now() WHERE digest=$1 AND session_scope_digest=$2 AND expires_at>now() AND consumed_at IS NULL RETURNING metadata',[sha(data.receipt),sha(scope)])).rows[0];
  if(!receipt)throw new AppError('CONFLICT','projects.githubReviewExpired');
  const p=metadataSchema.safeParse(receipt.metadata);if(!p.success)throw unavailable();
  return createProjectInTransaction(tx,{content:selectedProjectMetadata(p.data,data.fields)});
 });
}
