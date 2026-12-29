import 'server-only';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {checkDatabase,getPool,withTransaction} from '../db';
import {AppError} from '../http';
import {publishProfiles} from '../public-profile';
import {publicProfileSchema,type PublicProfile} from '@/lib/shared/public-profile';
import {profileDraftSchema,validationIssues,sourcePacketSchema,importSuggestionSchema,fieldLimits,type ProfileDraft,type EditorialState,type Revision,type ProfileField,type Suggestion} from '@/lib/shared/editorial';
import {assetForReference,publicAssetPath} from './media';
import {runtimeEnvironment} from '../config';

export const hash=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const canonical=(draft:ProfileDraft)=>JSON.stringify(profileDraftSchema.parse(draft));
type Row={id:string;version:number;state:EditorialState['state'];draft_revision_id:string|null;published_revision_id:string|null};
type RevRow={id:string;record_id:string;sequence:number;content:unknown;content_hash:string;created_at:Date;restored_from:string|null};
const missing=()=>new AppError('NOT_FOUND','content.notFound');
const stale=()=>new AppError('CONFLICT','content.revisionChanged');
export const versionSchema=z.number().int().nonnegative().max(2147483646);
export const saveSchema=z.object({version:versionSchema,content:profileDraftSchema}).strict();
export const reviewSchema=z.object({version:versionSchema,revisionId:z.uuid()}).strict();
export const publishSchema=reviewSchema.extend({receipt:z.string().regex(/^[0-9a-f]{64}$/),proof:z.string().min(1).max(2048),reviewed:z.literal(true)}).strict();
export const archiveSchema=z.object({version:versionSchema,revisionId:z.uuid(),proof:z.string().min(1).max(2048),confirmed:z.literal(true)}).strict();
export const restoreSchema=archiveSchema;
export function exactScope(action:'publish'|'archive'|'restore',revisionId:string,version:number){return 'content.'+action+':'+revisionId+':'+version}
function revision(r:RevRow):Revision{return {id:r.id,sequence:r.sequence,content:profileDraftSchema.parse(r.content),hash:r.content_hash,createdAt:r.created_at.toISOString(),restoredFrom:r.restored_from}}
async function revisionBy(tx:PoolClient,recordId:string,id:string|null){if(!id)return null;const r=(await tx.query<RevRow>('SELECT * FROM portfolio.editorial_revisions WHERE record_id=$1 AND id=$2',[recordId,id])).rows[0];if(!r)throw missing();return revision(r)}
async function lockRecord(tx:PoolClient,create=false){
 await tx.query('SELECT pg_advisory_xact_lock(85984112)');
 if(create)await tx.query("INSERT INTO portfolio.editorial_records(kind) VALUES('profile') ON CONFLICT(kind) DO NOTHING");
 return (await tx.query<Row>("SELECT * FROM portfolio.editorial_records WHERE kind='profile' FOR UPDATE")).rows[0];
}
function checkVersion(r:Row|undefined,v:number){
 if(!r)throw missing();if(r.version!==v)throw stale();return r;
}
async function stateFrom(tx:PoolClient,r:Row|undefined):Promise<EditorialState>{
 if(!r)return {id:null,version:0,state:'draft',draft:null,published:null};
 return {id:r.id,version:r.version,state:r.state,draft:await revisionBy(tx,r.id,r.draft_revision_id),published:await revisionBy(tx,r.id,r.published_revision_id)};
}
async function audit(tx:PoolClient,action:string,id:string){
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",[action,id,randomUUID()]);
}
async function addRevision(tx:PoolClient,r:Row,draft:ProfileDraft,restoredFrom:string|null=null){
 if(draft.portraitId)await assetForReference(tx,draft.portraitId);
 if(draft.brandId)await assetForReference(tx,draft.brandId,false,'brand');
 const serialized=canonical(draft);
 const seq=(await tx.query('SELECT COALESCE(max(sequence),0)+1 n FROM portfolio.editorial_revisions WHERE record_id=$1',[r.id])).rows[0].n;
 const id=randomUUID();
 await tx.query('INSERT INTO portfolio.editorial_revisions(id,record_id,sequence,content,content_hash,restored_from) VALUES($1,$2,$3,$4::jsonb,$5,$6)',[id,r.id,seq,serialized,hash(serialized),restoredFrom]);
 if(draft.portraitId)await tx.query("INSERT INTO portfolio.editorial_asset_references(revision_id,asset_id,role) VALUES($1,$2,'portrait')",[id,draft.portraitId]);
 if(draft.brandId)await tx.query("INSERT INTO portfolio.editorial_asset_references(revision_id,asset_id,role) VALUES($1,$2,'brand')",[id,draft.brandId]);
 // Archived content remains nonpublic. A new draft does not overwrite the published pointer.
 await tx.query("UPDATE portfolio.editorial_records SET draft_revision_id=$2,version=version+1,state=CASE WHEN published_revision_id IS NULL THEN 'draft' ELSE state END,updated_at=now() WHERE id=$1",[r.id,id]);
 return id;
}
export async function getEditorialState():Promise<EditorialState>{
 await checkDatabase();return withTransaction(async tx=>stateFrom(tx,(await tx.query<Row>("SELECT * FROM portfolio.editorial_records WHERE kind='profile'")).rows[0]));
}
export async function saveDraft(input:z.infer<typeof saveSchema>){
 const parsed=saveSchema.safeParse(input);if(!parsed.success)throw new AppError('INVALID_INPUT','content.invalidFields',{fieldErrors:Object.fromEntries(parsed.error.issues.map(i=>[i.path.join('.'),'Check this field and its length.']))});
 await checkDatabase();return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx,true),parsed.data.version);
  const id=await addRevision(tx,r,parsed.data.content);
  await audit(tx,'content.draft_saved',id);
  return stateFrom(tx,(await tx.query<Row>('SELECT * FROM portfolio.editorial_records WHERE id=$1',[r.id])).rows[0]);
 });
}
export async function history(recordId:string):Promise<Revision[]>{
 if(!z.uuid().safeParse(recordId).success)throw missing();await checkDatabase();
 const {rows}=await getPool().query<RevRow&{events:string[]}>(`SELECT rev.*,ARRAY(SELECT replace(action,'content.','') FROM portfolio.audit_events WHERE subject_reference=rev.id AND action LIKE 'content.%' ORDER BY occurred_at) events FROM portfolio.editorial_revisions rev WHERE record_id=$1 ORDER BY sequence DESC LIMIT 200`,[recordId]);
 if(!rows.length)throw missing();return rows.map(row=>({...revision(row),events:row.events}));
}
export async function exactPreview(recordId:string,revisionId?:string){
 const state=await getEditorialState();if(state.id!==recordId||!state.draft)throw missing();
 if(!revisionId)return {state,issues:validationIssues(state.draft.content),historical:false};
 if(!z.uuid().safeParse(revisionId).success)throw missing();
 const older=await withTransaction(tx=>revisionBy(tx,recordId,revisionId));if(!older)throw missing();
 return {state:{...state,draft:older},issues:validationIssues(older.content),historical:true};
}
async function projections(tx:PoolClient,content:ProfileDraft):Promise<{en:PublicProfile;fa:PublicProfile}>{
 const issues=validationIssues(content);
 if(Object.keys(issues).length)throw new AppError('INVALID_INPUT','content.incomplete',{fieldErrors:issues});
 const portrait=content.portraitId?await assetForReference(tx,content.portraitId,true):null;
 if(content.brandId)await assetForReference(tx,content.brandId,true,'brand'); // private reference; P02 owns public appearance.
 const project=(locale:'en'|'fa'):PublicProfile=>{
  const c=content[locale];
  return publicProfileSchema.parse({displayName:c.displayName,professionalTitle:c.professionalTitle,heroIntroduction:c.heroIntroduction,aboutSummary:c.aboutSummary,
   ...(c.longerNarrative?{longerNarrative:c.longerNarrative}:{}),...(c.location?{location:c.location}:{}),...(c.strengths?{strengths:c.strengths}:{}),
   ...(content.availability?{availability:{status:content.availability,...(c.availabilityLabel?{label:c.availabilityLabel}:{}),...(c.availabilityDescription?{description:c.availabilityDescription}:{})}}:{}),
   ...(portrait?{portrait:{path:publicAssetPath(portrait.id,portrait.hash,'960'),alt:c.portraitAlt}}:{})
  });
 };
 return {en:project('en'),fa:project('fa')};
}
export async function reviewDraft(recordId:string,input:z.infer<typeof reviewSchema>,sessionScope:string){
 await checkDatabase();
 return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),input.version);if(r.id!==recordId||r.draft_revision_id!==input.revisionId)throw stale();
  const rev=await revisionBy(tx,r.id,r.draft_revision_id);if(!rev)throw missing();
  await projections(tx,rev.content);
  await tx.query('DELETE FROM portfolio.editorial_preview_receipts WHERE expires_at<now() OR consumed_at IS NOT NULL');
  await tx.query('DELETE FROM portfolio.editorial_preview_receipts WHERE record_id=$1 AND session_scope_digest=$2',[r.id,hash(sessionScope)]);
  const receipt=randomBytes(32).toString('hex');
  await tx.query("INSERT INTO portfolio.editorial_preview_receipts(digest,record_id,revision_id,exact_version,session_scope_digest,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes')",[hash(receipt),r.id,rev.id,r.version,hash(sessionScope)]);
  return {receipt,revisionId:rev.id,version:r.version,scope:exactScope('publish',rev.id,r.version)};
 });
}
type FreshProof=(tx:PoolClient,scope:string)=>Promise<unknown>;
export async function publishDraft(recordId:string,input:z.infer<typeof publishSchema>,sessionScope:string,consumeProof:FreshProof){
 await checkDatabase();
 return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),input.version);if(r.id!==recordId||r.draft_revision_id!==input.revisionId)throw stale();
  if(r.published_revision_id===r.draft_revision_id&&r.state==='published')throw new AppError('CONFLICT','content.alreadyPublished');
  const rev=await revisionBy(tx,r.id,r.draft_revision_id);if(!rev)throw missing();
  const profile=await projections(tx,rev.content);
  const receipt=await tx.query(`UPDATE portfolio.editorial_preview_receipts SET consumed_at=now()
    WHERE digest=$1 AND record_id=$2 AND revision_id=$3 AND exact_version=$4 AND session_scope_digest=$5 AND consumed_at IS NULL AND expires_at>now() RETURNING digest`,[hash(input.receipt),r.id,rev.id,r.version,hash(sessionScope)]);
  if(!receipt.rowCount)throw new AppError('EXPIRED','content.reviewExpired');
  await consumeProof(tx,exactScope('publish',rev.id,r.version));
  const generation=await publishProfiles(tx,profile);
  await tx.query("UPDATE portfolio.editorial_records SET published_revision_id=$2,state='published',version=version+1,updated_at=now() WHERE id=$1",[r.id,rev.id]);
  await audit(tx,'content.published',rev.id);
  return {state:await stateFrom(tx,(await tx.query<Row>('SELECT * FROM portfolio.editorial_records WHERE id=$1',[r.id])).rows[0]),generation};
 });
}
export async function archiveProfile(recordId:string,input:z.infer<typeof archiveSchema>,consumeProof:FreshProof){
 await checkDatabase();return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),input.version);
  if(r.id!==recordId||r.state!=='published'||r.published_revision_id!==input.revisionId)throw stale();
  await consumeProof(tx,exactScope('archive',input.revisionId,r.version));
  const generation=await publishProfiles(tx,{en:null,fa:null});
  await tx.query("UPDATE portfolio.editorial_records SET published_revision_id=NULL,state='archived',version=version+1,updated_at=now() WHERE id=$1",[r.id]);
  await audit(tx,'content.archived',input.revisionId);
  return {state:await stateFrom(tx,(await tx.query<Row>('SELECT * FROM portfolio.editorial_records WHERE id=$1',[r.id])).rows[0]),generation};
 });
}
export async function restoreDraft(recordId:string,input:z.infer<typeof restoreSchema>,consumeProof:FreshProof){
 await checkDatabase();return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),input.version);if(r.id!==recordId)throw stale();
  const rev=await revisionBy(tx,r.id,input.revisionId);if(!rev)throw missing();
  await consumeProof(tx,exactScope('restore',rev.id,r.version));
  const id=await addRevision(tx,r,rev.content,rev.id);await audit(tx,'content.restored_as_draft',id);
  return stateFrom(tx,(await tx.query<Row>('SELECT * FROM portfolio.editorial_records WHERE id=$1',[r.id])).rows[0]);
 });
}
export const selectionSchema=sourcePacketSchema.pick({field:true,from:true,version:true});
export async function sourcePacket(selection:z.infer<typeof selectionSchema>){
 const state=await getEditorialState();if(state.version!==selection.version||!state.draft)throw stale();
 const text=state.draft.content[selection.from][selection.field];
 if(!text)throw new AppError('INVALID_INPUT','translation.emptySource');
 return {...selection,text,sourceHash:hash(text),engine:'manual'};
}
type SuggestionRow={id:string;record_id:string;revision_id:string;field_path:ProfileField;from_locale:'en'|'fa';source_hash:string;proposed_text:string;engine_label:string;state:string;expires_at:Date};
function suggested(s:SuggestionRow):Suggestion{return {id:s.id,field:s.field_path,from:s.from_locale,sourceHash:s.source_hash,proposedText:s.proposed_text,engine:s.engine_label}}
export async function importSuggestion(packet:z.infer<typeof importSuggestionSchema>){
 await checkDatabase();return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),packet.version),rev=await revisionBy(tx,r.id,r.draft_revision_id);
  if(!rev||hash(rev.content[packet.from][packet.field])!==packet.sourceHash||!rev.content[packet.from][packet.field])throw stale();
  if(packet.proposedText.length>fieldLimits[packet.field])throw new AppError('INVALID_INPUT','translation.tooLong');
  const row=(await tx.query<SuggestionRow>(`INSERT INTO portfolio.editorial_translation_suggestions(record_id,revision_id,field_path,from_locale,source_hash,proposed_text,engine_label)
   VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[r.id,rev.id,packet.field,packet.from,packet.sourceHash,packet.proposedText,packet.engine])).rows[0];
  return suggested(row);
 });
}
export async function applySuggestion(id:string,version:number,apply:boolean,editedText?:string){
 await checkDatabase();return withTransaction(async tx=>{
  const r=checkVersion(await lockRecord(tx),version);
  const s=(await tx.query<SuggestionRow>("SELECT * FROM portfolio.editorial_translation_suggestions WHERE id=$1 AND record_id=$2 AND state='pending' AND expires_at>now() FOR UPDATE",[id,r.id])).rows[0];
  if(!s)throw missing();
  if(!apply){await tx.query("UPDATE portfolio.editorial_translation_suggestions SET state='discarded' WHERE id=$1",[id]);return stateFrom(tx,r)}
  const rev=await revisionBy(tx,r.id,r.draft_revision_id);
  if(!rev||rev.id!==s.revision_id||hash(rev.content[s.from_locale][s.field_path])!==s.source_hash)throw stale();
  const target=s.from_locale==='en'?'fa':'en';
  const value=(editedText??s.proposed_text).trim();
  if(!value||value.length>fieldLimits[s.field_path])throw new AppError('INVALID_INPUT','translation.tooLong');
  // Explicit accept only returns the verified candidate to the editor. It does not save a revision.
  await tx.query("UPDATE portfolio.editorial_translation_suggestions SET state='applied',proposed_text=$2 WHERE id=$1",[id,value]);await audit(tx,'translation.reviewed_applied',id);
  return {version:r.version,field:s.field_path,target,value};
 });
}
export async function localSuggestion(selection:z.infer<typeof selectionSchema>){
 if(runtimeEnvironment()==='production'||process.env.PORTFOLIO_OLLAMA_ENABLED!=='true')throw new AppError('UNAVAILABLE','translation.localUnavailable');
 const packet=await sourcePacket(selection),model=process.env.PORTFOLIO_OLLAMA_MODEL;
 if(!model||!/^[a-zA-Z0-9_.:/-]{1,100}$/.test(model))throw new AppError('UNAVAILABLE','translation.localUnavailable');
 try{
  const response=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({model,stream:false,prompt:'Translate the provided portfolio text from '+(packet.from==='en'?'English into Dari Persian':'Dari Persian into English')+'. Return only the translation, preserving factual claims, without adding details. Text:\n'+packet.text,options:{num_predict:1200}})});
  if(!response.ok||!response.body)throw new Error();
  const reader=response.body.getReader();let length=0;const chunks:Uint8Array[]=[];
  try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>65536){await reader.cancel();throw new Error()}chunks.push(r.value)}}finally{reader.releaseLock()}
  const data=JSON.parse(Buffer.concat(chunks,length).toString('utf8'));
  const input=importSuggestionSchema.parse({field:packet.field,from:packet.from,version:packet.version,sourceHash:packet.sourceHash,proposedText:data.response,engine:'local Ollama'});
  return await importSuggestion(input);
 }catch(e){if(e instanceof AppError)throw e;throw new AppError('UNAVAILABLE','translation.localUnavailable')}
}
