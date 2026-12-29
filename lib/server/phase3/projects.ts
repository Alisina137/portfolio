import 'server-only';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {checkDatabase,getPool,withTransaction} from '../db';
import {AppError} from '../http';
import {assetForReference,publicAssetPath} from '../editorial/media';
import {skillsPublicSchema,servicesPublicSchema} from '@/lib/shared/phase2/a';
import {websiteLayout} from '@/lib/shared/phase2/c';
import type {Locale} from '@/lib/shared/i18n';
import {projectContentSchema,projectSlugSchema,projectMediaClassification,publicProjectSchema,projectActionScope,validateProject,sanitizePublicProjects,type ProjectMediaClassification,type ProjectContent,type ProjectState,type ProjectRevision,type ProjectReview,type ProjectListItem,type PublicProject} from '@/lib/shared/phase3/projects';
import {sectionReviewInput,sectionPublishInput,sectionArchiveInput,type SectionReviewInput,type SectionPublishInput,type SectionArchiveInput} from '../phase2/sections';

const version=z.number().int().min(0).max(2147483646);
const hash=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const missing=()=>new AppError('NOT_FOUND','content.notFound');
const stale=()=>new AppError('CONFLICT','content.revisionChanged');
const parse=<T>(s:z.ZodType<T>,v:unknown):T=>{const p=s.safeParse(v);if(!p.success)throw new AppError('INVALID_INPUT','content.invalidFields',{fieldErrors:Object.fromEntries(p.error.issues.map(i=>[i.path.join('.'),'Check this field and its length.']))});return p.data;};
type Row={id:string;version:number;state:ProjectState['state'];draft_revision_id:string|null;published_revision_id:string|null;updated_at:Date};
type Rev={id:string;record_id:string;sequence:number;content:unknown;content_hash:string;created_at:Date;restored_from:string|null};
type Fresh=(tx:PoolClient,scope:string,proof:string)=>Promise<unknown>;
function revision(row:Rev):ProjectRevision{return{id:row.id,sequence:row.sequence,content:parse(projectContentSchema,row.content),hash:row.content_hash,createdAt:row.created_at.toISOString(),restoredFrom:row.restored_from}}
function validId(id:string){if(!z.uuid().safeParse(id).success)throw missing();}
async function record(tx:PoolClient,id:string,lock=false):Promise<Row>{
 validId(id);const row=(await tx.query<Row>('SELECT * FROM portfolio.project_records WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!row)throw missing();return row;
}
function exact(r:Row,v:number){if(r.version!==v)throw stale();return r;}
async function revBy(tx:PoolClient,recordId:string,id:string|null){if(!id)return null;const r=(await tx.query<Rev>('SELECT * FROM portfolio.project_revisions WHERE record_id=$1 AND id=$2',[recordId,id])).rows[0];if(!r)throw missing();return revision(r)}
async function state(tx:PoolClient,r:Row):Promise<ProjectState>{return {id:r.id,version:r.version,state:r.state,draft:await revBy(tx,r.id,r.draft_revision_id),published:await revBy(tx,r.id,r.published_revision_id)}}
async function audit(tx:PoolClient,event:string,id:string){await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['project.'+event,id,randomUUID()]);}
function references(d:ProjectContent){
 const refs:{assetId:string;role:string;path:string}[]=[];
 if(d.cover)refs.push({assetId:d.cover.assetId,role:'cover',path:'cover.assetId'});
 for(const kind of ['walkthrough','gallery'] as const)for(const row of d[kind])if(row.assetId)refs.push({assetId:row.assetId,role:kind+'.'+row.id,path:kind+'.'+row.id+'.assetId'});
 return refs;
}
// C extends the existing validated media helper with project kind. Keep this
// exact string (not a generic/brand media fallback); runtime equality is enforced.
const projectKind='project' as Parameters<typeof assetForReference>[3];
async function addRevision(tx:PoolClient,r:Row,d:ProjectContent,restoredFrom:string|null=null){
 const data=parse(projectContentSchema,d);
 // The exact media classification is copied into the immutable revision,
 // not resolved from mutable library metadata when a guest reads a project.
 const refs=references(data),classes=new Map<string,ProjectMediaClassification>();
 for(const assetId of [...new Set(refs.map(r=>r.assetId))].sort()){
  await assetForReference(tx,assetId,false,projectKind);
  const row=(await tx.query<{classification:string}>('SELECT classification FROM portfolio.editorial_assets WHERE id=$1',[assetId])).rows[0];classes.set(assetId,parse(projectMediaClassification,row?.classification));
 }
 if(data.cover)data.cover.classification=classes.get(data.cover.assetId);
 for(const k of ['walkthrough','gallery'] as const)for(const step of data[k])step.classification=step.assetId?classes.get(step.assetId):undefined;
 const serial=JSON.stringify(data);if(Buffer.byteLength(serial)>512*1024)throw new AppError('PAYLOAD_TOO_LARGE','form.tooLarge');
 const seq=(await tx.query<{n:number}>('SELECT (COALESCE(max(sequence),0)+1)::int n FROM portfolio.project_revisions WHERE record_id=$1',[r.id])).rows[0].n;
 const id=randomUUID();
 await tx.query('INSERT INTO portfolio.project_revisions(id,record_id,sequence,content,content_hash,restored_from) VALUES($1,$2,$3,$4::jsonb,$5,$6)',[id,r.id,seq,serial,hash(serial),restoredFrom]);
 for(const ref of refs)await tx.query('INSERT INTO portfolio.project_asset_references(revision_id,asset_id,role) VALUES($1,$2,$3)',[id,ref.assetId,ref.role]);
 await tx.query("UPDATE portfolio.project_records SET draft_revision_id=$2,version=version+1,state=CASE WHEN published_revision_id IS NULL THEN 'draft' ELSE state END,updated_at=now() WHERE id=$1",[r.id,id]);return id;
}
export async function createProject(input:unknown):Promise<ProjectState>{await checkDatabase();return withTransaction(tx=>createProjectInTransaction(tx,input));}
export async function createProjectInTransaction(tx:PoolClient,input:unknown):Promise<ProjectState>{
 const d=parse(z.object({content:projectContentSchema}).strict(),input);
 // Limit owner-created records to a bounded portfolio; no auto-purge.
 await tx.query('SELECT pg_advisory_xact_lock(85984130)');
 const count=(await tx.query<{n:number}>('SELECT count(*)::int n FROM portfolio.project_records')).rows[0].n;
 if(count>=200)throw new AppError('INVALID_INPUT','content.projectLimit');
 const r=(await tx.query<Row>('INSERT INTO portfolio.project_records DEFAULT VALUES RETURNING *')).rows[0];const rid=await addRevision(tx,r,d.content);await audit(tx,'draft_saved',rid);return state(tx,await record(tx,r.id));
}
export async function listProjects():Promise<ProjectListItem[]>{
 await checkDatabase();const rows=(await getPool().query<Row&{content:unknown}>(`SELECT r.*,v.content FROM portfolio.project_records r JOIN portfolio.project_revisions v ON v.id=r.draft_revision_id ORDER BY r.updated_at DESC,r.id LIMIT 200`)).rows;
 return rows.map(r=>{const c=parse(projectContentSchema,r.content);return {id:r.id,version:r.version,state:r.state,title:c.title.en,titleFa:c.title.fa,slug:c.slug,status:c.status,draftId:r.draft_revision_id,publishedId:r.published_revision_id,updatedAt:r.updated_at.toISOString()}});
}
export async function readProject(id:string):Promise<ProjectState>{validId(id);await checkDatabase();return withTransaction(async tx=>state(tx,await record(tx,id,true)));}
export async function saveProject(id:string,input:unknown){
 validId(id);const d=parse(z.object({version,content:projectContentSchema}).strict(),input);await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,id,true),d.version);const rid=await addRevision(tx,r,d.content);await audit(tx,'draft_saved',rid);return state(tx,await record(tx,id));});
}
export async function projectHistory(id:string):Promise<ProjectRevision[]>{validId(id);await checkDatabase();return withTransaction(async tx=>{await record(tx,id);return (await tx.query<Rev>('SELECT * FROM portfolio.project_revisions WHERE record_id=$1 ORDER BY sequence DESC LIMIT 200',[id])).rows.map(revision)});}
function eligibility(sections:unknown){
 const s=sections&&typeof sections==='object'?sections as Record<string,unknown>:{};
 const layout=websiteLayout(s.layout),skills=skillsPublicSchema.safeParse(s.skills),services=servicesPublicSchema.safeParse(s.services);
 return {
  skills:new Set(!layout.hidden.includes('skills')&&skills.success?skills.data.categories.flatMap(c=>c.skills.map(v=>v.id)):[]),
  services:new Set(services.success?services.data.items.map(v=>v.id):[]),
 };
}
async function assetPaths(tx:PoolClient,d:ProjectContent,verify:boolean,issues:Record<string,string>){
 const paths=new Map<string,string>(),classes=new Map<string,ProjectMediaClassification>();for(const r of references(d)){
  if(paths.has(r.assetId))continue;
  try{const a=await assetForReference(tx,r.assetId,verify,projectKind);const row=(await tx.query<{classification:string}>('SELECT classification FROM portfolio.editorial_assets WHERE id=$1',[a.id])).rows[0];classes.set(a.id,parse(projectMediaClassification,row?.classification));paths.set(r.assetId,publicAssetPath(a.id,a.hash,'960'));}
  catch{issues[r.path]='Select an available, validated project image with approved usage rights.';}
 }
 for(const r of references(d))if(!paths.has(r.assetId))issues[r.path]='Select an available, validated project image with approved usage rights.';
 if(d.cover&&classes.get(d.cover.assetId)!==d.cover.classification)issues['cover.assetId']='Media classification changed. Save a new draft and review it.';
 for(const k of ['walkthrough','gallery'] as const)for(const step of d[k])if(step.assetId&&classes.get(step.assetId)!==step.classification)issues[k+'.'+step.id+'.assetId']='Media classification changed. Save a new draft and review it.';
 return paths;
}
function projectProjection(d:ProjectContent,id:string,l:Locale,paths:Map<string,string>):PublicProject{
 const step=(s:ProjectContent['walkthrough'][number])=>({id:s.id,url:paths.get(s.assetId??'')??'',heading:s.heading[l],description:s.description[l],alt:s.alt[l],classification:s.classification});
 return parse(publicProjectSchema,{id,slug:d.slug,status:d.status,platforms:d.platforms,title:d.title[l],summary:d.summary[l],overview:d.overview[l],problem:d.problem[l],role:d.role[l],features:d.features[l],architecture:d.architecture[l],challenges:d.challenges[l],outcomes:d.outcomes[l],technologies:d.technologies,cover:d.cover?{url:paths.get(d.cover.assetId)??'',alt:d.cover.alt[l],classification:d.cover.classification}:null,walkthrough:d.walkthrough.map(step),gallery:d.gallery.map(step),links:d.links.filter(v=>v.verified).map(v=>({label:v.label[l],url:v.url})),related:d.related});
}
async function validatePublication(tx:PoolClient,id:string,d:ProjectContent,verify:boolean){
 const issues=validateProject(d);
 if(projectSlugSchema.safeParse(d.slug).success){
  const alias=(await tx.query<{project_id:string}>('SELECT project_id FROM portfolio.project_slug_aliases WHERE slug=$1',[d.slug])).rows[0];if(alias&&alias.project_id!==id)issues.slug='This slug already belongs to another project.';
 }
 if(d.related.skills.length||d.related.services.length||d.related.projects.length){
  const {rows}=await tx.query<{sections:unknown;ids:string[]}>(`SELECT COALESCE((SELECT jsonb_object_agg(s.kind,s.projection) FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.locale='en' AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL),'{}'::jsonb) AS sections, ARRAY(SELECT p.id::text FROM portfolio.project_records p WHERE p.state='published' AND p.published_revision_id IS NOT NULL AND p.id<>$1) AS ids`,[id]);
  const e=eligibility(rows[0]?.sections);
  if(d.related.skills.some(v=>!e.skills.has(v)))issues['related.skills']='Select currently published eligible skills only.';
  if(d.related.services.some(v=>!e.services.has(v)))issues['related.services']='Select currently published services only.';
  if(d.related.projects.some(v=>!rows[0].ids.includes(v)))issues['related.projects']='Select other currently published projects only.';
 }
 const paths=await assetPaths(tx,d,verify,issues);
 return {issues,paths};
}
export async function reviewProject(id:string,input:SectionReviewInput,sessionScope:string):Promise<ProjectReview>{
 validId(id);const d=parse(sectionReviewInput,input);await checkDatabase();return withTransaction(async tx=>{
 const r=exact(await record(tx,id,true),d.version);if(r.state==='archived'||r.draft_revision_id!==d.revisionId||r.published_revision_id===d.revisionId)throw stale();const rev=await revBy(tx,id,d.revisionId);if(!rev)throw missing();
 const {issues,paths}=await validatePublication(tx,id,rev.content,true);
 if(Object.keys(issues).length)return{version:r.version,revision:rev,receipt:'',issues};
 for(const l of ['en','fa'] as const)projectProjection(rev.content,id,l,paths);
 await tx.query('DELETE FROM portfolio.project_preview_receipts WHERE expires_at<now() OR consumed_at IS NOT NULL');
 await tx.query('DELETE FROM portfolio.project_preview_receipts WHERE record_id=$1 AND session_scope_digest=$2',[id,hash(sessionScope)]);
 const receipt=randomBytes(32).toString('hex');await tx.query("INSERT INTO portfolio.project_preview_receipts(digest,record_id,revision_id,exact_version,session_scope_digest,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes')",[hash(receipt),id,rev.id,r.version,hash(sessionScope)]);
 return {version:r.version,revision:rev,receipt,issues:{}};
 });
}
async function publicationLock(tx:PoolClient){const r=await tx.query('SELECT generation FROM portfolio.publication_generation WHERE singleton=true FOR UPDATE');if(!r.rowCount)throw new AppError('UNAVAILABLE','service.unavailable');}
async function increment(tx:PoolClient){const r=(await tx.query<{generation:string}>('UPDATE portfolio.publication_generation SET generation=generation+1 WHERE singleton=true RETURNING generation')).rows[0];if(!r)throw new AppError('UNAVAILABLE','service.unavailable');return String(r.generation);}
export async function publishProject(id:string,input:SectionPublishInput,sessionScope:string,fresh:Fresh){
 validId(id);const d=parse(sectionPublishInput,input);await checkDatabase();return withTransaction(async tx=>{
 // Lock order matches other MFA publication actions: owner, generation, then record.
 await fresh(tx,projectActionScope(id,'publish',d.revisionId,d.version),d.proof);await publicationLock(tx);
 const r=exact(await record(tx,id,true),d.version);if(r.state==='archived'||r.draft_revision_id!==d.revisionId||r.published_revision_id===d.revisionId)throw stale();const rev=await revBy(tx,id,d.revisionId);if(!rev)throw missing();
 const consumed=await tx.query('UPDATE portfolio.project_preview_receipts SET consumed_at=now() WHERE digest=$1 AND record_id=$2 AND revision_id=$3 AND exact_version=$4 AND session_scope_digest=$5 AND expires_at>now() AND consumed_at IS NULL RETURNING digest',[hash(d.receipt),id,rev.id,r.version,hash(sessionScope)]);if(!consumed.rowCount)throw new AppError('CONFLICT','content.reviewExpired');
 const {issues,paths}=await validatePublication(tx,id,rev.content,true);if(Object.keys(issues).length)throw new AppError('INVALID_INPUT','content.incomplete',{fieldErrors:issues});
 const outputs={en:projectProjection(rev.content,id,'en',paths),fa:projectProjection(rev.content,id,'fa',paths)};
 await tx.query('INSERT INTO portfolio.project_slug_aliases(slug,project_id) VALUES($1,$2) ON CONFLICT(slug) DO NOTHING',[rev.content.slug,id]);
 const alias=(await tx.query<{project_id:string}>('SELECT project_id FROM portfolio.project_slug_aliases WHERE slug=$1',[rev.content.slug])).rows[0];if(alias?.project_id!==id)throw new AppError('CONFLICT','content.revisionChanged');
 const generation=await increment(tx);
 await tx.query(`INSERT INTO portfolio.project_public_snapshots(project_id,locale,slug,projection,generation,published_at) VALUES($1,'en',$2,$3::jsonb,$5,now()),($1,'fa',$2,$4::jsonb,$5,now()) ON CONFLICT(project_id,locale) DO UPDATE SET slug=EXCLUDED.slug,projection=EXCLUDED.projection,generation=EXCLUDED.generation,published_at=EXCLUDED.published_at`,[id,rev.content.slug,JSON.stringify(outputs.en),JSON.stringify(outputs.fa),generation]);
 await tx.query("UPDATE portfolio.project_records SET published_revision_id=$2,state='published',version=version+1,updated_at=now() WHERE id=$1",[id,rev.id]);await audit(tx,'published',rev.id);return {state:await state(tx,await record(tx,id)),generation};
 });
}
export async function archiveProject(id:string,input:SectionArchiveInput,fresh:Fresh){
 validId(id);const d=parse(sectionArchiveInput,input);await checkDatabase();return withTransaction(async tx=>{
 await fresh(tx,projectActionScope(id,'archive',d.revisionId,d.version),d.proof);await publicationLock(tx);
 const r=exact(await record(tx,id,true),d.version);if(!r.published_revision_id||r.published_revision_id!==d.revisionId)throw stale();
 const generation=await increment(tx);await tx.query('UPDATE portfolio.project_public_snapshots SET projection=NULL,generation=$2,published_at=now() WHERE project_id=$1',[id,generation]);
 // Curation's DB trigger adjusts published/draft order in this transaction.
 await tx.query("UPDATE portfolio.project_records SET published_revision_id=NULL,state='archived',version=version+1,updated_at=now() WHERE id=$1",[id]);await audit(tx,'archived',d.revisionId);return {state:await state(tx,await record(tx,id)),generation};
 });
}
export async function restoreProject(id:string,input:SectionArchiveInput,fresh:Fresh){
 validId(id);const d=parse(sectionArchiveInput,input);await checkDatabase();return withTransaction(async tx=>{
 await fresh(tx,projectActionScope(id,'restore',d.revisionId,d.version),d.proof);
 const r=exact(await record(tx,id,true),d.version),rev=await revBy(tx,id,d.revisionId);if(!rev||(r.draft_revision_id===rev.id&&r.state!=='archived'))throw stale();const rid=await addRevision(tx,r,rev.content,rev.id);await audit(tx,'restored_as_draft',rid);return state(tx,await record(tx,id));
 });
}
type PublicRow={generation:string;projects:unknown;sections:unknown;alias_project:string|null};
async function publicData(locale:Locale,slug?:string){
 await checkDatabase();const row=(await getPool().query<PublicRow>(`
 SELECT g.generation,COALESCE((SELECT jsonb_agg(s.projection ORDER BY s.slug) FROM portfolio.project_public_snapshots s JOIN portfolio.project_records r ON r.id=s.project_id WHERE s.locale=$1 AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL),'[]'::jsonb) AS projects,
 COALESCE((SELECT jsonb_object_agg(s.kind,s.projection) FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.locale=$1 AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL),'{}'::jsonb) AS sections,
 (SELECT a.project_id::text FROM portfolio.project_slug_aliases a WHERE a.slug=$2) AS alias_project FROM portfolio.publication_generation g WHERE g.singleton=true`,[locale,slug??null])).rows[0];if(!row)throw new AppError('UNAVAILABLE','service.unavailable');
 const e=eligibility(row.sections);
 return {generation:String(row.generation),projects:sanitizePublicProjects(row.projects,e.skills,e.services),alias:row.alias_project};
}
export async function readPublicProjects(locale:Locale){const {generation,projects}=await publicData(locale);return {generation,projects};}
export async function readPublicProject(locale:Locale,slug:string){
 if(!projectSlugSchema.safeParse(slug).success)return null;const d=await publicData(locale,slug);const p=d.projects.find(p=>p.id===d.alias);return p?{project:p,canonicalSlug:p.slug}:null;
}
