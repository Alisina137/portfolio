import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {AppError} from '../http';
import {checkDatabase,getPool,withTransaction} from '../db';
import {runtimeEnvironment} from '../config';
import {storage} from '../editorial/storage';
import {validatePdf} from './pdf';
import {blankCv,cvDraftSchema,cvPublicSchema,cvIssues,blankContact,contactDraftSchema,contactPublicSchema,contactIssues,projectContact,type CvFile,type CvDraft,type PublicCv,type ContactDraft,type PublicContact} from '@/lib/shared/phase2/b';
import type {Locale} from '@/lib/shared/i18n';
import type {SectionDefinition} from './definition';

type Row={id:string;filename:string;byte_size:number;mime_type:'application/pdf';content_hash:string;pages:number;created_at:Date};
const metadata=(a:Row):CvFile=>({id:a.id,filename:a.filename,size:a.byte_size,mime:a.mime_type,hash:a.content_hash,pages:a.pages,createdAt:a.created_at.toISOString()});
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const notFound=()=>new AppError('NOT_FOUND','cv.notFound');
const unavailable=()=>new AppError('UNAVAILABLE','cv.storageUnavailable');
const key=(a:Row)=>'cv-'+runtimeEnvironment()+'/'+a.id+'/'+a.content_hash+'/document.pdf';
async function byId(tx:Pick<PoolClient,'query'>,id:string):Promise<Row>{
 if(!z.uuid().safeParse(id).success)throw notFound();
 const r=(await tx.query<Row>('SELECT * FROM portfolio.cv_documents WHERE id=$1',[id])).rows[0];
 if(!r)throw notFound();return r;
}
export async function listCvFiles():Promise<CvFile[]>{await checkDatabase();return (await getPool().query<Row>('SELECT * FROM portfolio.cv_documents ORDER BY created_at DESC,id LIMIT 60')).rows.map(metadata)}
export async function cvFile(id:string):Promise<CvFile>{await checkDatabase();return metadata(await byId(getPool(),id))}
let activeImports=0;
export async function uploadCv(bytes:Buffer,mime:string,filename:string){
 if(activeImports>=2)throw new AppError('RATE_LIMITED','cv.busy',{retryAfter:3});activeImports++;
 let written:Row|null=null;let committed=false;
 try{
  // Never enqueue or store a PDF before its structure and exact bytes are validated.
  const result=await validatePdf(bytes,mime,filename);
  const contentHash=sha(bytes);await checkDatabase();
  const dto=await withTransaction(async tx=>{
   await tx.query('SELECT pg_advisory_xact_lock(85984128)');
   const existing=(await tx.query<Row>('SELECT * FROM portfolio.cv_documents WHERE content_hash=$1',[contentHash])).rows[0];
   if(existing)return metadata(existing);
   if((await tx.query('SELECT count(*)::int n FROM portfolio.cv_documents')).rows[0].n>=60)throw new AppError('RATE_LIMITED','cv.fileLimit');
   const asset:Row={id:randomUUID(),filename:filename.trim(),byte_size:bytes.length,mime_type:'application/pdf',content_hash:contentHash,pages:result.pages,created_at:new Date()};
   // Object key and hash immutable; never remove a possible committed file after an
   // uncertain commit. Unreferenced objects are retained for later verified cleanup.
   await storage().put(key(asset),bytes);written=asset;
   const inserted=(await tx.query<Row>('INSERT INTO portfolio.cv_documents(id,filename,mime_type,byte_size,content_hash,pages) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[asset.id,asset.filename,asset.mime_type,asset.byte_size,asset.content_hash,asset.pages])).rows[0];
   await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner','cv.document_validated',$1,'success',$2)",[asset.id,randomUUID()]);
   return metadata(inserted);
  });
  committed=true;return dto;
 }catch(e){
  // Do not delete a possibly published file if transaction completion is ambiguous.
  // No database reference means any orphan remains private, inaccessible to public routes.
  if(written&&!committed&&e instanceof AppError) {/* retained for safe later cleanup */}
  throw e;
 }finally{activeImports--}
}
async function verifiedBytes(row:Row){
 const bytes=await storage().get(key(row));
 if(bytes.length!==row.byte_size||sha(bytes)!==row.content_hash)throw unavailable();
 return bytes;
}
export async function privateCv(id:string){await checkDatabase();const row=await byId(getPool(),id);return {bytes:await verifiedBytes(row),file:metadata(row)}}
function localeHash(path:string,locale:Locale){const m=path.match(/^\/(en|fa)\/cv\?v=([0-9a-f]{64})$/);if(!m||m[1]!==locale)throw notFound();return m[2]}
export async function publicCv(locale:Locale,version:string|null){
 if(version!==null&&!/^[0-9a-f]{64}$/.test(version))throw notFound();
 await checkDatabase();
 // Lookup only the current guest projection, not the private working revision.
 // Recheck authorization after fetching bytes so a concurrent withdrawal or replacement
 // cannot expose a stale version. No conditional response can bypass this lookup.
 const current=async()=>{
  const row=(await getPool().query<{projection:unknown}>("SELECT projection FROM portfolio.section_public_snapshots WHERE kind='cv' AND locale=$1",[locale])).rows[0];
  const p=cvPublicSchema.safeParse(row?.projection);
  if(!p.success)throw notFound();const hash=localeHash(p.data.path,locale);
  if(version!==null&&version!==hash)throw notFound();return {projection:p.data,hash};
 };
 const first=await current();
 const row=(await getPool().query<Row>('SELECT * FROM portfolio.cv_documents WHERE content_hash=$1',[first.hash])).rows[0];if(!row)throw notFound();
 const bytes=await verifiedBytes(row);const last=await current();if(last.hash!==first.hash||last.projection.language!==first.projection.language)throw notFound();
 return {bytes,language:last.projection.language,hash:first.hash};
}
export const cvDefinition:SectionDefinition<CvDraft,PublicCv>={
 kind:'cv',schema:cvDraftSchema,publicSchema:cvPublicSchema,blank:blankCv,
 async validate(draft,tx){
  const issues=cvIssues(draft);
  for(const [name,id] of [['primaryId',draft.primaryId],['secondaryId',draft.secondaryId]] as const)if(id){try{await byId(tx,id)}catch(e){if(e instanceof AppError&&e.code==='NOT_FOUND')issues[name]='Choose a validated PDF.';else throw e;}}
  return issues;
 },
 async project(draft,locale,tx){
  if(!draft.primaryLanguage||!draft.primaryId||!draft.rightsReviewed)return null;
  const secondary=locale!==draft.primaryLanguage&&draft.secondaryId;
  const id=secondary||draft.primaryId,language=secondary?(draft.primaryLanguage==='en'?'fa':'en'):draft.primaryLanguage;
  const file=await byId(tx,id);
  // Verify actual private data exists and matches validated bytes before publication.
  await verifiedBytes(file);
  return cvPublicSchema.parse({path:'/'+locale+'/cv?v='+file.content_hash,language,label:draft.label[locale]||(locale==='en'?'CV':'رزومه')});
 }
};
export const contactDefinition:SectionDefinition<ContactDraft,PublicContact>={
 kind:'contact',schema:contactDraftSchema,publicSchema:contactPublicSchema,blank:blankContact,
 async validate(draft,tx){
  const issues=contactIssues(draft);
  const privateIdentity=(await tx.query<{email:string}>('SELECT email FROM portfolio.owner_identity WHERE singleton=true')).rows[0]?.email?.toLowerCase();
  for(const c of draft.channels)if(c.visible&&c.kind==='email'&&privateIdentity&&c.address.trim().toLowerCase()===privateIdentity)issues['channels.'+c.id+'.address']='Use a separate approved public contact email, not the private login identity.';
  return issues;
 },
 project(draft,locale){return projectContact(draft,locale)}
};
export function pdfResponse(result:{bytes:Buffer;language:Locale},download:boolean,privateResponse=false){
 const filename='alisina-sarwari-cv-'+result.language+'.pdf';
 return new Response(new Uint8Array(result.bytes),{headers:{
  'Content-Type':'application/pdf','Content-Length':String(result.bytes.length),
  'Content-Disposition':(download?'attachment':'inline')+'; filename="'+filename+'"',
  'Cache-Control':privateResponse?'private, no-store, max-age=0':'public, no-store, max-age=0, must-revalidate',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"
 }});
}
