import 'server-only';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {checkDatabase,withTransaction,getPool} from '../db';
import {AppError} from '../http';
import {assetForReference} from '../editorial/media';
import type {Locale} from '@/lib/shared/i18n';
import {sectionActionScope,type SectionState,type SectionRevision,type SectionReview,type SectionKind} from '@/lib/shared/phase2/sections';
import type {SectionDefinition} from './definition';

const version=z.number().int().min(0).max(2147483646);
export const sectionReviewInput=z.object({version,revisionId:z.uuid()}).strict();
export const sectionPublishInput=sectionReviewInput.extend({receipt:z.string().regex(/^[0-9a-f]{64}$/),proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/),reviewed:z.literal(true)}).strict();
export const sectionArchiveInput=sectionReviewInput.extend({proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/),confirmed:z.literal(true)}).strict();
export type SectionReviewInput=z.infer<typeof sectionReviewInput>;
export type SectionPublishInput=z.infer<typeof sectionPublishInput>;
export type SectionArchiveInput=z.infer<typeof sectionArchiveInput>;
type Definition<T extends object,P extends object>=SectionDefinition<T,P>;
type Row={id:string;kind:SectionKind;version:number;state:'draft'|'published'|'archived';draft_revision_id:string|null;published_revision_id:string|null};
type Rev={id:string;record_id:string;sequence:number;content:unknown;content_hash:string;created_at:Date;restored_from:string|null};
type Fresh=(tx:PoolClient,scope:string,proof:string)=>Promise<unknown>;
const hash=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const missing=()=>new AppError('NOT_FOUND','content.notFound');
const stale=()=>new AppError('CONFLICT','content.revisionChanged');
function parse<T>(schema:z.ZodType<T>,input:unknown):T{const p=schema.safeParse(input);if(!p.success)throw new AppError('INVALID_INPUT','content.invalidFields',{fieldErrors:Object.fromEntries(p.error.issues.map(i=>[i.path.join('.'),'Check this field and its length.']))});return p.data;}
function revision<T extends object,P extends object>(def:Definition<T,P>,r:Rev):SectionRevision<T>{return{id:r.id,sequence:r.sequence,content:parse(def.schema,r.content),hash:r.content_hash,createdAt:r.created_at.toISOString(),restoredFrom:r.restored_from}}
async function record(tx:PoolClient,kind:SectionKind,lock=false,create=false):Promise<Row|undefined>{
 if(create)await tx.query('INSERT INTO portfolio.section_records(kind) VALUES($1) ON CONFLICT(kind) DO NOTHING',[kind]);
 return (await tx.query<Row>('SELECT * FROM portfolio.section_records WHERE kind=$1'+(lock?' FOR UPDATE':''),[kind])).rows[0];
}
async function revBy<T extends object,P extends object>(tx:PoolClient,def:Definition<T,P>,recordId:string,id:string|null):Promise<SectionRevision<T>|null>{if(!id)return null;const row=(await tx.query<Rev>('SELECT * FROM portfolio.section_revisions WHERE record_id=$1 AND id=$2',[recordId,id])).rows[0];if(!row)throw missing();return revision(def,row)}
function exact(row:Row|undefined,v:number){if(!row)throw missing();if(row.version!==v)throw stale();return row;}
async function state<T extends object,P extends object>(tx:PoolClient,def:Definition<T,P>,r:Row|undefined):Promise<SectionState<T>>{
 if(!r)return{kind:def.kind,id:null,version:0,state:'draft',draft:null,published:null};
 return {kind:def.kind,id:r.id,version:r.version,state:r.state,draft:await revBy(tx,def,r.id,r.draft_revision_id),published:await revBy(tx,def,r.id,r.published_revision_id)};
}
async function audit(tx:PoolClient,kind:SectionKind,event:string,id:string){await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['section.'+kind+'.'+event,id,randomUUID()])}
async function addRevision<T extends object,P extends object>(tx:PoolClient,def:Definition<T,P>,r:Row,value:T,restoredFrom:string|null=null){
 const serial=JSON.stringify(parse(def.schema,value));
 if(Buffer.byteLength(serial)>1024*1024)throw new AppError('PAYLOAD_TOO_LARGE','form.tooLarge');
 const seq=(await tx.query<{n:number}>('SELECT (COALESCE(max(sequence),0)+1)::int n FROM portfolio.section_revisions WHERE record_id=$1',[r.id])).rows[0].n;
 const id=randomUUID();await tx.query('INSERT INTO portfolio.section_revisions(id,record_id,sequence,content,content_hash,restored_from) VALUES($1,$2,$3,$4::jsonb,$5,$6)',[id,r.id,seq,serial,hash(serial),restoredFrom]);
 const refs=def.assetReferences?.(value)??[];
 if(refs.length>500)throw new AppError('INVALID_INPUT','media.invalidMetadata');
 for(const ref of refs){if(!z.uuid().safeParse(ref.assetId).success||!/^[a-z][a-z0-9_.-]{0,79}$/.test(ref.role))throw new AppError('INVALID_INPUT','media.invalidMetadata');
  await assetForReference(tx,ref.assetId,false,'brand');
  await tx.query('INSERT INTO portfolio.section_asset_references(revision_id,asset_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,ref.assetId,ref.role]);
 }

 await tx.query("UPDATE portfolio.section_records SET draft_revision_id=$2,version=version+1,state=CASE WHEN published_revision_id IS NULL THEN 'draft' ELSE state END,updated_at=now() WHERE id=$1",[r.id,id]);return id;
}
/** Every public write replaces both languages and increments the shared homepage generation in the same transaction. */
async function publishProjection<T extends object,P extends object>(tx:PoolClient,def:Definition<T,P>,content:T|null,revisionId?:string){
 const outputs:Array<P|null>=[];for(const l of ['en','fa'] as Locale[]){if(content===null){outputs.push(null);continue;}const v=await def.project(content,l,tx);outputs.push(v===null?null:parse(def.publicSchema,v));}
 if((outputs[0]===null)!==(outputs[1]===null))throw new AppError('INVALID_INPUT','content.bilingualRequired');
 const g=(await tx.query<{generation:string}>('UPDATE portfolio.publication_generation SET generation=generation+1 WHERE singleton=true RETURNING generation')).rows[0];if(!g)throw new AppError('UNAVAILABLE','service.unavailable');
 await tx.query(`INSERT INTO portfolio.section_public_snapshots(kind,locale,projection,generation,published_at)
 VALUES($1,'en',$2::jsonb,$4,now()),($1,'fa',$3::jsonb,$4,now())
 ON CONFLICT(kind,locale) DO UPDATE SET projection=EXCLUDED.projection,generation=EXCLUDED.generation,published_at=EXCLUDED.published_at`,[def.kind,outputs[0]===null?null:JSON.stringify(outputs[0]),outputs[1]===null?null:JSON.stringify(outputs[1]),g.generation]);
 await tx.query('DELETE FROM portfolio.section_public_media_paths WHERE kind=$1',[def.kind]);
 for(const [index,l] of (['en','fa'] as Locale[]).entries()){
  const projection=outputs[index];if(projection===null)continue;
  const paths=def.publicMediaPaths?.(projection)??[];if(paths.length>500)throw new AppError('INVALID_INPUT','media.invalidMetadata');
  for(const p of new Set(paths)){
   const parts=p.match(/^\/api\/public\/media\/([0-9a-f-]{36})\/([0-9a-f]{64})(?:\/(480|960|1600))?$/);if(!parts||!revisionId)throw new AppError('INVALID_INPUT','media.invalidMetadata');
   const a=(await tx.query<{content_hash:string}>(`SELECT a.content_hash FROM portfolio.section_asset_references r JOIN portfolio.editorial_assets a ON a.id=r.asset_id WHERE r.revision_id=$1 AND r.asset_id=$2 AND a.state='validated' FOR SHARE OF a`,[revisionId,parts[1]])).rows[0];
   if(!a||a.content_hash!==parts[2])throw new AppError('INVALID_INPUT','media.selectValidatedAsset');
   await tx.query('INSERT INTO portfolio.section_public_media_paths(kind,locale,path,asset_id) VALUES($1,$2,$3,$4)',[def.kind,l,p,parts[1]]);
  }
 }
 return String(g.generation);
}
export async function readSection<T extends object,P extends object>(def:Definition<T,P>){await checkDatabase();return withTransaction(async tx=>state(tx,def,await record(tx,def.kind,true)));}
export async function saveSection<T extends object,P extends object>(def:Definition<T,P>,input:unknown){
 const data=parse(z.object({version,content:def.schema}).strict(),input);
 await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,def.kind,true,true),data.version);const id=await addRevision(tx,def,r,data.content);await audit(tx,def.kind,'draft_saved',id);return state(tx,def,await record(tx,def.kind));});
}
export async function sectionHistory<T extends object,P extends object>(def:Definition<T,P>):Promise<SectionRevision<T>[]>{await checkDatabase();const rows=(await getPool().query<Rev>('SELECT v.* FROM portfolio.section_revisions v JOIN portfolio.section_records r ON r.id=v.record_id WHERE r.kind=$1 ORDER BY v.sequence DESC LIMIT 200',[def.kind])).rows;return rows.map(r=>revision(def,r));}
export async function reviewSection<T extends object,P extends object>(def:Definition<T,P>,input:SectionReviewInput,sessionScope:string):Promise<SectionReview<T>>{
 const data=parse(sectionReviewInput,input);await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,def.kind,true),data.version);
 if(r.draft_revision_id!==data.revisionId||r.published_revision_id===data.revisionId)throw stale();
 const rev=await revBy(tx,def,r.id,data.revisionId);if(!rev)throw missing();const issues=await def.validate(rev.content,tx);if(Object.keys(issues).length)return{version:r.version,revision:rev,receipt:'',issues};
 // Verify projection before issuing review receipt, then revalidate at commit.
 for(const l of ['en','fa'] as const){const p=await def.project(rev.content,l,tx);if(p!==null)parse(def.publicSchema,p);}
 const receipt=randomBytes(32).toString('hex');await tx.query('INSERT INTO portfolio.section_preview_receipts(digest,record_id,revision_id,exact_version,session_scope_digest,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval \'5 minutes\')',[hash(receipt),r.id,rev.id,r.version,hash(sessionScope)]);
 return{version:r.version,revision:rev,receipt,issues:{}};
 });
}
export async function publishSection<T extends object,P extends object>(def:Definition<T,P>,input:SectionPublishInput,sessionScope:string,fresh:Fresh){
 const data=parse(sectionPublishInput,input);await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,def.kind,true),data.version);if(r.draft_revision_id!==data.revisionId||r.published_revision_id===data.revisionId)throw stale();const rev=await revBy(tx,def,r.id,data.revisionId);if(!rev)throw missing();
 const used=await tx.query('UPDATE portfolio.section_preview_receipts SET consumed_at=now() WHERE digest=$1 AND record_id=$2 AND revision_id=$3 AND exact_version=$4 AND session_scope_digest=$5 AND expires_at>now() AND consumed_at IS NULL RETURNING digest',[hash(data.receipt),r.id,rev.id,r.version,hash(sessionScope)]);if(!used.rowCount)throw new AppError('CONFLICT','content.reviewExpired');
 await fresh(tx,sectionActionScope(def.kind,'publish',rev.id,r.version),data.proof);
 const issues=await def.validate(rev.content,tx);if(Object.keys(issues).length)throw new AppError('INVALID_INPUT','content.incomplete',{fieldErrors:issues});
 for(const ref of def.assetReferences?.(rev.content)??[])await assetForReference(tx,ref.assetId,true,'brand');
 const generation=await publishProjection(tx,def,rev.content,rev.id);
 await tx.query("UPDATE portfolio.section_records SET published_revision_id=$2,state='published',version=version+1,updated_at=now() WHERE id=$1",[r.id,rev.id]);await audit(tx,def.kind,'published',rev.id);
 return {state:await state(tx,def,await record(tx,def.kind)),generation};
 });
}
export async function archiveSection<T extends object,P extends object>(def:Definition<T,P>,input:SectionArchiveInput,fresh:Fresh){
 const data=parse(sectionArchiveInput,input);await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,def.kind,true),data.version);if(!r.published_revision_id||r.published_revision_id!==data.revisionId)throw stale();
 await fresh(tx,sectionActionScope(def.kind,'archive',data.revisionId,r.version),data.proof);
 const generation=await publishProjection(tx,def,null);await tx.query("UPDATE portfolio.section_records SET published_revision_id=NULL,state='archived',version=version+1,updated_at=now() WHERE id=$1",[r.id]);await audit(tx,def.kind,'archived',data.revisionId);
 return {state:await state(tx,def,await record(tx,def.kind)),generation};
 });
}
export async function restoreSection<T extends object,P extends object>(def:Definition<T,P>,input:SectionArchiveInput,fresh:Fresh){
 const data=parse(sectionArchiveInput,input);await checkDatabase();return withTransaction(async tx=>{const r=exact(await record(tx,def.kind,true),data.version);const old=await revBy(tx,def,r.id,data.revisionId);if(!old||r.draft_revision_id===data.revisionId)throw stale();await fresh(tx,sectionActionScope(def.kind,'restore',old.id,r.version),data.proof);
 const id=await addRevision(tx,def,r,old.content,old.id);await audit(tx,def.kind,'restored_as_draft',id);return state(tx,def,await record(tx,def.kind));
 });
}
