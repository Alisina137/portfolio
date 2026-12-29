import 'server-only';
import sharp from 'sharp';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {checkDatabase,getPool,withTransaction} from '../db';
import {AppError} from '../http';
import {runtimeEnvironment} from '../config';
import {storage} from './storage';
import {assetClassifications,type AssetDetails,type AssetPage} from '@/lib/shared/editorial';

export const maxImageBytes=10*1024*1024;
const variants=['full','480','960','1600'] as const;
type Variant=typeof variants[number];
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
export const mediaStageSchema=z.object({kind:z.enum(['portrait','brand','project']),label:z.string().trim().min(1).max(140),rights:z.string().trim().min(1).max(300),rightsConfirmed:z.literal(true),classification:z.enum(assetClassifications).default('reviewed_still')}).strict();
type Stage=z.input<typeof mediaStageSchema>;
export const mediaMetadataSchema=z.object({version:z.number().int().positive(),label:z.string().trim().min(1).max(140),labelFa:z.string().trim().max(140),classification:z.enum(assetClassifications),altEn:z.string().trim().max(300),altFa:z.string().trim().max(300),captionEn:z.string().trim().max(600),captionFa:z.string().trim().max(600),rights:z.string().trim().min(1).max(300),rightsConfirmed:z.literal(true)}).strict().refine(v=>Boolean(v.altEn)===Boolean(v.altFa)&&Boolean(v.captionEn)===Boolean(v.captionFa),{message:'Supply both language equivalents or leave both empty.'});
type AssetRow={id:string;kind:AssetDetails['kind'];label:string;label_fa:string;classification:AssetDetails['classification'];alt_en:string;alt_fa:string;caption_en:string;caption_fa:string;rights:string;state:AssetDetails['state'];content_hash:string|null;byte_size:string|null;width:number|null;height:number|null;variants:Record<Variant,{size:number;hash:string}>|null;version:number;created_at:Date;reference_count:string};
const assetSelect=`SELECT a.*, ((SELECT count(*) FROM portfolio.editorial_asset_references r WHERE r.asset_id=a.id)+(SELECT count(*) FROM portfolio.section_asset_references r WHERE r.asset_id=a.id)+(SELECT count(*) FROM portfolio.project_asset_references r WHERE r.asset_id=a.id))::text AS reference_count FROM portfolio.editorial_assets a`;
const uuid=(x:string)=>z.uuid().safeParse(x).success;
const known=(x:string):x is Variant=>(variants as readonly string[]).includes(x);
const notFound=()=>new AppError('NOT_FOUND','media.notFound');
const bad=()=>new AppError('UNSUPPORTED_MEDIA','media.invalidImage');
function assetDto(a:AssetRow):AssetDetails{return {id:a.id,label:a.label,labelFa:a.label_fa,classification:a.classification,altEn:a.alt_en,altFa:a.alt_fa,captionEn:a.caption_en,captionFa:a.caption_fa,kind:a.kind,rights:a.rights,state:a.state,version:a.version,size:a.byte_size?Number(a.byte_size):null,width:a.width,height:a.height,createdAt:a.created_at.toISOString(),referenceCount:Number(a.reference_count),previewPath:a.state==='validated'?'/api/admin/media/'+a.id+'/preview':null}}
function key(id:string,hash:string,variant:Variant){return runtimeEnvironment()+'/'+id+'/'+hash+'/'+variant+'.webp'}
export function publicAssetPath(id:string,hash:string,variant?:Exclude<Variant,'full'>){return '/api/public/media/'+id+'/'+hash+(variant?'/'+variant:'')}
export async function assetsList():Promise<AssetDetails[]>{await checkDatabase();return (await getPool().query<AssetRow>(assetSelect+' ORDER BY created_at DESC LIMIT 200')).rows.map(assetDto)}
export async function assetsPage(params:URLSearchParams):Promise<AssetPage>{
 const input=z.object({kind:z.enum(['all','portrait','brand','project']).default('all'),state:z.enum(['active','all','validated','staging','blocked','retired']).default('active'),classification:z.union([z.literal('all'),z.enum(assetClassifications)]).default('all'),q:z.string().trim().max(120).default(''),page:z.coerce.number().int().min(0).max(10000).default(0)}).strict().safeParse(Object.fromEntries(params));
 if(!input.success)throw new AppError('INVALID_INPUT','media.invalidMetadata');
 const v=input.data,where:string[]=[];const values:unknown[]=[];
 const eq=(column:string,value:string)=>{values.push(value);where.push('a.'+column+'=$'+values.length)};
 if(v.kind!=='all')eq('kind',v.kind);
 if(v.state==='active')where.push("a.state<>'retired'");else if(v.state!=='all')eq('state',v.state);
 if(v.classification!=='all')eq('classification',v.classification);
 if(v.q){values.push(v.q);where.push("(strpos(lower(a.label),lower($"+values.length+"))>0 OR strpos(lower(a.label_fa),lower($"+values.length+"))>0)")}
 const filter=where.length?' WHERE '+where.join(' AND '):'',pageSize=12;
 await checkDatabase();return withTransaction(async tx=>{
  // Repeatable snapshot of list and count (consistent when another tab uploads).
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const total=(await tx.query<{n:number}>('SELECT count(*)::int n FROM portfolio.editorial_assets a'+filter,values)).rows[0].n;
  const page=Math.min(v.page,Math.max(0,Math.ceil(total/pageSize)-1)),index=values.length;
  const items=(await tx.query<AssetRow>(assetSelect+filter+' ORDER BY a.created_at DESC,a.id DESC LIMIT $'+(index+1)+' OFFSET $'+(index+2),[...values,pageSize,page*pageSize])).rows.map(assetDto);
  return {items,total,page,pageSize};
 });
}

export async function assetDetails(id:string):Promise<AssetDetails>{if(!uuid(id))throw notFound();await checkDatabase();const a=(await getPool().query<AssetRow>(assetSelect+' WHERE a.id=$1',[id])).rows[0];if(!a)throw notFound();const refs=(await getPool().query<NonNullable<AssetDetails['references']>[number]>(`SELECT * FROM (SELECT rev.record_id AS "recordId",rev.id AS "revisionId",rev.sequence,(rec.published_revision_id=rev.id) IS TRUE AS published,(rec.draft_revision_id=rev.id) IS TRUE AS draft,NULL::text AS "sectionKind",false AS "projectReference" FROM portfolio.editorial_asset_references ref JOIN portfolio.editorial_revisions rev ON rev.id=ref.revision_id JOIN portfolio.editorial_records rec ON rec.id=rev.record_id WHERE ref.asset_id=$1 UNION SELECT rev.record_id,rev.id,rev.sequence,(rec.published_revision_id=rev.id) IS TRUE,(rec.draft_revision_id=rev.id) IS TRUE,rec.kind,false FROM portfolio.section_asset_references ref JOIN portfolio.section_revisions rev ON rev.id=ref.revision_id JOIN portfolio.section_records rec ON rec.id=rev.record_id WHERE ref.asset_id=$1 UNION SELECT rev.record_id,rev.id,rev.sequence,(rec.published_revision_id=rev.id) IS TRUE,(rec.draft_revision_id=rev.id) IS TRUE,NULL::text,true FROM portfolio.project_asset_references ref JOIN portfolio.project_revisions rev ON rev.id=ref.revision_id JOIN portfolio.project_records rec ON rec.id=rev.record_id WHERE ref.asset_id=$1) refs ORDER BY sequence DESC LIMIT 200`,[id])).rows;return {...assetDto(a),references:refs}}
export async function stageMedia(input:Stage):Promise<AssetDetails>{
 await checkDatabase();
 const parsed=mediaStageSchema.safeParse(input);if(!parsed.success)throw new AppError('INVALID_INPUT','media.metadataInvalid');
 const id=randomUUID();
 await withTransaction(async tx=>{
  // Hard bound orphan stages; a cancelled upload can be resumed or retired.
  await tx.query('SELECT pg_advisory_xact_lock(85984113)');
  const n=(await tx.query("SELECT count(*)::int n FROM portfolio.editorial_assets WHERE state='staging'")).rows[0].n;
  if(n>=20)throw new AppError('RATE_LIMITED','media.tooManyPending',{retryAfter:60});
  await tx.query('INSERT INTO portfolio.editorial_assets(id,label,kind,rights,state,classification) VALUES($1,$2,$3,$4,$5,$6)',[id,parsed.data.label,parsed.data.kind,parsed.data.rights,'staging',parsed.data.classification]);
 });
 return assetDetails(id);
}
function formatOf(bytes:Buffer,mime:string,filename:string):'jpeg'|'png'|'webp'{
 const extension=filename.split('.').pop()?.toLowerCase();
 if(bytes.length<16||bytes.length>maxImageBytes||filename.length>180||/[\\/\0\r\n]/.test(filename))throw bad();
 if(mime==='image/jpeg'&&['jpg','jpeg'].includes(extension??'')&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217)return 'jpeg';
 if(mime==='image/png'&&extension==='png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(-12).equals(Buffer.from([0,0,0,0,73,69,78,68,174,66,96,130])))return 'png';
 if(mime==='image/webp'&&extension==='webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length)return 'webp';
 throw bad();
}
export async function sanitizeRaster(bytes:Buffer,mime:string,filename:string){
 const format=formatOf(bytes,mime,filename);
 try{
  const input=sharp(bytes,{limitInputPixels:25_000_000,failOn:'warning',animated:false});
  const info=await input.metadata();
  if(info.format!==format||!info.width||!info.height||info.width*info.height>25_000_000||(info.pages??1)!==1)throw bad();
  const full=await input.rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).webp({quality:84}).toBuffer({resolveWithObject:true});
  if(full.data.length>maxImageBytes)throw bad();
  const encoded:Record<Variant,Buffer>={full:full.data,480:Buffer.alloc(0),960:Buffer.alloc(0),1600:Buffer.alloc(0)};
  for(const n of [480,960,1600] as const)encoded[String(n) as Variant]=await sharp(full.data,{limitInputPixels:25_000_000,failOn:'warning'}).resize({width:n,height:n,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
  return {encoded,width:full.info.width,height:full.info.height,hash:digest(full.data)};
 }catch(e){if(e instanceof AppError)throw e;throw bad()}
}
let activeUploads=0;
export async function completeMedia(id:string,bytes:Buffer,mime:string,filename:string,expectedVersion:number):Promise<AssetDetails>{
 if(!uuid(id))throw notFound();
 if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)throw new AppError('INVALID_INPUT','media.versionInvalid');
 if(activeUploads>=2)throw new AppError('RATE_LIMITED','media.busy',{retryAfter:3});
 activeUploads+=1;
 const written:string[]=[];
 let provider:ReturnType<typeof storage>|undefined;let committed=false;
 try{
  await checkDatabase();
  const result=await sanitizeRaster(bytes,mime,filename);
  provider=storage();const store=provider;
  await withTransaction(async tx=>{
   const a=(await tx.query<AssetRow>('SELECT * FROM portfolio.editorial_assets WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!a)throw notFound();
   if(a.state!=='staging'||a.version!==expectedVersion)throw new AppError('CONFLICT','media.changed');
   const descriptors={} as Record<Variant,{size:number;hash:string}>;
   for(const variant of variants){
    const data=result.encoded[variant],objectKey=key(id,result.hash,variant);
    await store.put(objectKey,data);written.push(objectKey);
    const observed=await store.get(objectKey);
    if(digest(observed)!==digest(data)||observed.length!==data.length)throw new AppError('UNAVAILABLE','media.integrityFailed');
    descriptors[variant]={size:data.length,hash:digest(data)};
   }
   await tx.query("UPDATE portfolio.editorial_assets SET state='validated',version=version+1,content_hash=$2,byte_size=$3,width=$4,height=$5,mime_type='image/webp',variants=$6::jsonb WHERE id=$1",[id,result.hash,result.encoded.full.length,result.width,result.height,JSON.stringify(descriptors)]);
   await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner','media.validated',$1,'success',$2)",[id,randomUUID()]);
  });
  committed=true;return assetDetails(id);
 }catch(e){
  if(!committed)for(const k of written){try{await provider?.remove(k)}catch{/* private orphan awaits controlled cleanup; never made public */}}
  if(e instanceof AppError)throw e;throw new AppError('UNAVAILABLE','media.uploadFailed');
 }finally{activeUploads--}
}
export async function readBoundedImage(request:Request):Promise<Buffer>{
 const len=Number(request.headers.get('content-length')??0);
 if(!Number.isFinite(len)||len<0||len>maxImageBytes)throw new AppError('PAYLOAD_TOO_LARGE','media.tooLarge');
 if(!request.body)throw new AppError('INVALID_INPUT','media.empty');
 const reader=request.body.getReader();const chunks:Uint8Array[]=[];let count=0;
 try{for(;;){const r=await reader.read();if(r.done)break;count+=r.value.byteLength;if(count>maxImageBytes){await reader.cancel();throw new AppError('PAYLOAD_TOO_LARGE','media.tooLarge')}chunks.push(r.value)}}
 finally{reader.releaseLock()}
 if(count===0)throw new AppError('INVALID_INPUT','media.empty');return Buffer.concat(chunks,count);
}
export async function assetForReference(tx:PoolClient,id:string,verifyObject=false,kind:AssetDetails['kind']='portrait'):Promise<{id:string;hash:string;classification:AssetDetails['classification']}>{
 const a=(await tx.query<AssetRow>('SELECT * FROM portfolio.editorial_assets WHERE id=$1 FOR SHARE',[id])).rows[0];
 if(!a||a.state!=='validated'||!a.content_hash||a.kind!==kind)throw new AppError('INVALID_INPUT','media.selectValidatedAsset');
 if(verifyObject)await verifiedBytes(a,'960');
 return {id:a.id,hash:a.content_hash,classification:a.classification};
}
async function verifiedBytes(a:AssetRow,variant:Variant){
 if(!a.content_hash||!a.variants||!a.variants[variant])throw notFound();
 const data=await storage().get(key(a.id,a.content_hash,variant));
 if(data.length!==a.variants[variant].size||digest(data)!==a.variants[variant].hash)throw new AppError('UNAVAILABLE','media.integrityFailed');
 return {data,etag:'"'+a.variants[variant].hash+'"'}
}
export async function privateImage(id:string,variant='480'){
 if(!uuid(id)||!known(variant))throw notFound();await checkDatabase();
 const a=(await getPool().query<AssetRow>("SELECT * FROM portfolio.editorial_assets WHERE id=$1 AND state='validated'",[id])).rows[0];
 if(!a)throw notFound();return verifiedBytes(a,variant);
}
export async function publishedImage(id:string,hash:string,variant='full'){
 if(!uuid(id)||!/^[0-9a-f]{64}$/.test(hash)||!known(variant))throw notFound();await checkDatabase();
 // Exact hash must be referenced by the currently published editorial revision. Historical/private revisions do not authorize a read.
 const a=(await getPool().query<AssetRow>(`SELECT a.* FROM portfolio.editorial_assets a
 WHERE a.id=$1 AND a.content_hash=$2 AND a.state='validated' AND (
 EXISTS(SELECT 1 FROM portfolio.editorial_asset_references ref JOIN portfolio.editorial_records rec ON rec.published_revision_id=ref.revision_id WHERE ref.asset_id=a.id AND ref.role='portrait' AND rec.state='published')
 OR EXISTS(SELECT 1 FROM portfolio.section_public_media_paths path JOIN portfolio.section_records rec ON rec.kind=path.kind JOIN portfolio.section_public_snapshots snap ON snap.kind=path.kind AND snap.locale=path.locale WHERE path.asset_id=a.id AND path.path=$3 AND rec.state='published' AND rec.published_revision_id IS NOT NULL AND snap.projection IS NOT NULL)
 OR EXISTS(SELECT 1 FROM portfolio.project_asset_references ref JOIN portfolio.project_records rec ON rec.published_revision_id=ref.revision_id JOIN portfolio.project_public_snapshots snap ON snap.project_id=rec.id WHERE ref.asset_id=a.id AND a.kind='project' AND rec.state='published' AND snap.projection IS NOT NULL AND (
   snap.projection->'cover'->>'url'=$4 OR
   EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(snap.projection->'walkthrough')='array' THEN snap.projection->'walkthrough' ELSE '[]'::jsonb END) block WHERE block->>'url'=$4) OR
   EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(snap.projection->'gallery')='array' THEN snap.projection->'gallery' ELSE '[]'::jsonb END) block WHERE block->>'url'=$4))))
 `,[id,hash,publicAssetPath(id,hash,variant==='full'?undefined:variant),publicAssetPath(id,hash,'960')])).rows[0];
 if(!a)throw notFound();return verifiedBytes(a,variant);
}
export async function retireMedia(tx:PoolClient,id:string,version:number){
 if(!uuid(id))throw notFound();
 const a=(await tx.query<AssetRow>('SELECT * FROM portfolio.editorial_assets WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!a)throw notFound();if(a.version!==version||a.state==='retired')throw new AppError('CONFLICT','media.changed');
 const refs=(await tx.query('SELECT ((SELECT count(*) FROM portfolio.editorial_asset_references WHERE asset_id=$1)+(SELECT count(*) FROM portfolio.section_asset_references WHERE asset_id=$1)+(SELECT count(*) FROM portfolio.project_asset_references WHERE asset_id=$1))::int n',[id])).rows[0].n;
 if(refs>0)throw new AppError('CONFLICT','media.assetReferenced');
 // Retire availability only. Do not delete immutable objects without reference/backup cleanup review.
 await tx.query("UPDATE portfolio.editorial_assets SET state='retired',version=version+1 WHERE id=$1",[id]);
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner','media.retired',$1,'success',$2)",[id,randomUUID()]);
}

export async function updateMediaMetadata(id:string,input:z.infer<typeof mediaMetadataSchema>){
 if(!uuid(id))throw notFound();
 const parsed=mediaMetadataSchema.safeParse(input);if(!parsed.success)throw new AppError('INVALID_INPUT','media.invalidMetadata');
 await checkDatabase();
 await withTransaction(async tx=>{
  const row=(await tx.query<AssetRow>('SELECT * FROM portfolio.editorial_assets WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!row)throw notFound();if(row.version!==parsed.data.version||row.state!=='validated')throw new AppError('CONFLICT','media.changed');
  const d=parsed.data;
  await tx.query('UPDATE portfolio.editorial_assets SET label=$2,label_fa=$3,classification=$4,alt_en=$5,alt_fa=$6,caption_en=$7,caption_fa=$8,rights=$9,version=version+1 WHERE id=$1',[id,d.label,d.labelFa,d.classification,d.altEn,d.altFa,d.captionEn,d.captionFa,d.rights]);
  await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner','media.metadata_saved',$1,'success',$2)",[id,randomUUID()]);
 });
 return assetDetails(id);
}
