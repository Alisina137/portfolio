import 'server-only';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {checkDatabase,getPool,withTransaction} from '../db';
import {AppError} from '../http';
import {publicProjectSchema} from '@/lib/shared/phase3/projects';
import {curationSchema,curationScope,sanitizePublicCuration,type PublicCuration,type CurationState,type CurationReview,type CurationCandidate} from '@/lib/shared/phase3/curation';

const sha=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const version=z.number().int().min(0).max(2147483646);
export const saveCurationSchema=z.object({version,curation:curationSchema}).strict();
export const reviewCurationSchema=z.object({version}).strict();
export const publishCurationSchema=reviewCurationSchema.extend({receipt:z.string().regex(/^[a-f0-9]{64}$/),proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/),confirmed:z.literal(true)}).strict();
type Row={version:number;draft_flagship_id:string|null;draft_featured_ids:string[];draft_ordered_ids:string[];published_flagship_id:string|null;published_featured_ids:string[];published_ordered_ids:string[];published_at:Date|null};
type Fresh=(tx:PoolClient,scope:string,proof:string)=>Promise<unknown>;
const stale=()=>new AppError('CONFLICT','content.revisionChanged');
const invalid=()=>new AppError('INVALID_INPUT','projects.curationInvalid');
function dto(row:Row,type:'draft'|'published'):PublicCuration{return {flagshipId:row[`${type}_flagship_id`],featuredIds:row[`${type}_featured_ids`],orderedIds:row[`${type}_ordered_ids`]}}
async function row(tx:PoolClient){const r=(await tx.query<Row>('SELECT * FROM portfolio.project_curation WHERE singleton=true FOR UPDATE')).rows[0];if(!r)throw new AppError('UNAVAILABLE','service.unavailable');return r;}
function exact(r:Row,v:number){if(r.version!==v)throw stale();}
async function lockGeneration(tx:PoolClient){if(!(await tx.query('SELECT generation FROM portfolio.publication_generation WHERE singleton=true FOR UPDATE')).rowCount)throw new AppError('UNAVAILABLE','service.unavailable')}
const candidateSchema=z.object({id:z.uuid(),slug:z.string().min(1).max(160),projection:publicProjectSchema});
async function eligibleProjects(tx:PoolClient):Promise<CurationCandidate[]>{
 const rows=(await tx.query(`SELECT p.id,s.slug,s.projection FROM portfolio.project_records p
 JOIN portfolio.project_public_snapshots s ON s.project_id=p.id AND s.locale='en'
 WHERE p.state='published' AND p.published_revision_id IS NOT NULL AND s.projection IS NOT NULL ORDER BY p.id LIMIT 1002`)).rows;
 if(rows.length>1001)throw new AppError('UNAVAILABLE','projects.curationCapacity');
 return rows.map(value=>{const p=candidateSchema.parse(value);return {id:p.id,label:p.projection.title,slug:p.slug,summary:p.projection.summary,cover:p.projection.cover,status:p.projection.status}});
}
async function state(tx:PoolClient,r:Row):Promise<CurationState>{return {version:r.version,draft:dto(r,'draft'),published:dto(r,'published'),eligible:await eligibleProjects(tx),publishedAt:r.published_at?.toISOString()??null}}
function validateEligible(curation:PublicCuration,eligible:CurationCandidate[]){
 const ids=[...(curation.flagshipId?[curation.flagshipId]:[]),...curation.featuredIds,...curation.orderedIds];
 const expected=new Set(eligible.map(p=>p.id));
 if(ids.length!==expected.size||!ids.every(id=>expected.delete(id))||expected.size)throw invalid();
}
const hashDraft=(r:Row)=>sha(JSON.stringify(dto(r,'draft')));
async function audit(tx:PoolClient,action:string){await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,result_code,correlation_id) VALUES('owner',$1,'success',$2)",[action,randomUUID()]);}
export async function readCuration():Promise<CurationState>{await checkDatabase();return withTransaction(async tx=>{await lockGeneration(tx);return state(tx,await row(tx))})}
export async function saveCuration(input:z.infer<typeof saveCurationSchema>):Promise<CurationState>{
 const parsed=saveCurationSchema.safeParse(input);if(!parsed.success)throw invalid();
 await checkDatabase();return withTransaction(async tx=>{
  await lockGeneration(tx);const r=await row(tx);const data=parsed.data;exact(r,data.version);const c=data.curation;
  validateEligible(c,await eligibleProjects(tx));
  await tx.query('UPDATE portfolio.project_curation SET draft_flagship_id=$1,draft_featured_ids=$2,draft_ordered_ids=$3,version=version+1,updated_at=now() WHERE singleton=true',[c.flagshipId,c.featuredIds,c.orderedIds]);
  await audit(tx,'project.curation_draft_saved');return state(tx,await row(tx));
 });
}
export async function reviewCuration(input:z.infer<typeof reviewCurationSchema>,scope:string):Promise<CurationReview>{
 const parsed=reviewCurationSchema.safeParse(input);if(!parsed.success)throw invalid();
 await checkDatabase();return withTransaction(async tx=>{
  await lockGeneration(tx);const r=await row(tx);exact(r,parsed.data.version);const eligible=await eligibleProjects(tx),draft=dto(r,'draft');validateEligible(draft,eligible);
  if(hashDraft(r)===sha(JSON.stringify(dto(r,'published'))))throw new AppError('CONFLICT','projects.curationUnchanged');
  await tx.query('DELETE FROM portfolio.project_curation_receipts WHERE expires_at<now()');
  const count=(await tx.query("SELECT count(*)::int AS n FROM portfolio.project_curation_receipts WHERE session_scope_digest=$1 AND consumed_at IS NULL",[sha(scope)])).rows[0].n;
  if(count>=20)throw new AppError('RATE_LIMITED','projects.curationReviewLimit',{retryAfter:60});
  const receipt=randomBytes(32).toString('hex');
  await tx.query("INSERT INTO portfolio.project_curation_receipts(digest,exact_version,draft_digest,session_scope_digest,expires_at) VALUES($1,$2,$3,$4,now()+interval '5 minutes')",[sha(receipt),r.version,hashDraft(r),sha(scope)]);
  return {version:r.version,draft,eligible,receipt};
 });
}
export async function publishCuration(input:z.infer<typeof publishCurationSchema>,scope:string,fresh:Fresh){
 const parsed=publishCurationSchema.safeParse(input);if(!parsed.success)throw invalid();
 const data=parsed.data;await checkDatabase();return withTransaction(async tx=>{
  // Same owner→generation→record lock order as project publication.
  await fresh(tx,curationScope(data.version,data.receipt),data.proof);
  await lockGeneration(tx);const r=await row(tx);exact(r,data.version);
  const used=await tx.query('UPDATE portfolio.project_curation_receipts SET consumed_at=now() WHERE digest=$1 AND exact_version=$2 AND draft_digest=$3 AND session_scope_digest=$4 AND consumed_at IS NULL AND expires_at>now() RETURNING digest',[sha(data.receipt),data.version,hashDraft(r),sha(scope)]);
  if(!used.rowCount)throw new AppError('CONFLICT','content.reviewExpired');
  const c=dto(r,'draft');validateEligible(c,await eligibleProjects(tx));
  await tx.query('UPDATE portfolio.project_curation SET published_flagship_id=$1,published_featured_ids=$2,published_ordered_ids=$3,published_at=now(),version=version+1,updated_at=now() WHERE singleton=true',[c.flagshipId,c.featuredIds,c.orderedIds]);
  const result=(await tx.query('UPDATE portfolio.publication_generation SET generation=generation+1 WHERE singleton=true RETURNING generation')).rows[0];
  await audit(tx,'project.curation_published');
  return {state:await state(tx,await row(tx)),generation:String(result.generation)};
 });
}
/** Standalone helper. Homepage integrates this row and project DTOs in one snapshot SQL. */
export async function readPublicCuration(tx?:PoolClient):Promise<PublicCuration>{
 if(!tx)await checkDatabase();
 const reader=tx??getPool();const r=(await reader.query<Row>('SELECT * FROM portfolio.project_curation WHERE singleton=true')).rows[0];
 const ids=(await reader.query<{id:string}>("SELECT id FROM portfolio.project_records WHERE state='published' AND published_revision_id IS NOT NULL ORDER BY id")).rows.map(r=>r.id);
 return sanitizePublicCuration(r?dto(r,'published'):null,ids);
}

export type EligibleRelations={skills:Array<{id:string;label:string}>;services:Array<{id:string;label:string}>;projects:Array<{id:string;label:string}>};
export async function readEligibleRelations():Promise<EligibleRelations>{
 await checkDatabase();return withTransaction(async tx=>{
  await lockGeneration(tx);
  const {eligibleSkills}=await import('../phase2/a');
  const {servicesPublicSchema}=await import('@/lib/shared/phase2/a');
  const {websiteLayout}=await import('@/lib/shared/phase2/c');
  const layout=(await tx.query("SELECT projection FROM portfolio.section_public_snapshots WHERE kind='layout' AND locale='en'")).rows[0]?.projection;
  const servicesRow=(await tx.query("SELECT s.projection FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.kind='services' AND s.locale='en' AND r.state='published' AND r.published_revision_id IS NOT NULL")).rows[0];
  const services=servicesRow?.projection?servicesPublicSchema.parse(servicesRow.projection).items:[];return {
    skills:websiteLayout(layout).hidden.includes('skills')?[]:(await eligibleSkills(tx,'en')).map(s=>({id:s.id,label:s.name})),
    services:services.map(s=>({id:s.id,label:s.title})),
    projects:(await eligibleProjects(tx)).map(p=>({id:p.id,label:p.label}))
  };
 });
}
