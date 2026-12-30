import 'server-only';
import type {Client,PoolClient} from 'pg';
import {backupSchemaHash,type Row} from '../phase5/backup-snapshot';
import {productionApproved} from '@/lib/shared/production-providers';
type DB=Client|PoolClient;
// Only editorial content, exact reviewed bilingual projections, and availability.
// No auth, email, sessions, capability tokens, guest records, analytics, or logs.
export const transferTables=['editorial_assets','cv_documents','editorial_records','editorial_revisions','editorial_asset_references','section_records','section_revisions','section_asset_references','project_records','project_revisions','project_asset_references','project_slug_aliases','public_snapshots','section_public_snapshots','section_public_media_paths','project_public_snapshots','publication_generation','project_curation','availability_policy','weekly_windows','date_exceptions'] as const;
type TransferTable=typeof transferTables[number];
export type MediaTransfer={sourceKey:string;targetSuffix:string;hash:string;size:number};
export type ContentTransfer={format:1;schemaHash:string;source:'development'|'test';tables:Record<TransferTable,Row[]>;media:MediaTransfer[]};
const seeds:Partial<Record<TransferTable,string[]>>={publication_generation:['generation'],project_curation:['version','draft_flagship_id','draft_featured_ids','draft_ordered_ids','published_flagship_id','published_featured_ids','published_ordered_ids','published_at','updated_at'],availability_policy:['version','enabled','horizon_days','notice_hours','buffer_min','max_daily','updated_at']};
const pointers=[['editorial_records','editorial_revisions'],['section_records','section_revisions'],['project_records','project_revisions']] as const;
const idPattern=/^[0-9a-f-]{36}$/;
const hashPattern=/^[a-f0-9]{64}$/;
function safeMedia(tables:ContentTransfer['tables'],source:ContentTransfer['source']):MediaTransfer[]{
 const result:MediaTransfer[]=[];
 const add=(sourceKey:string,targetSuffix:string,hash:unknown,size:unknown)=>{if(typeof hash!=='string'||!hashPattern.test(hash)||!Number.isSafeInteger(Number(size))||Number(size)<1||Number(size)>15*1024*1024)throw Error('transfer_media_metadata_invalid');result.push({sourceKey,targetSuffix,hash,size:Number(size)})};
 for(const row of tables.editorial_assets){
  if(!['validated','retired'].includes(String(row.state)))continue;
  if(!row.variants||!row.content_hash){if(row.state==='validated')throw Error('transfer_media_metadata_invalid');continue;}
  if(!idPattern.test(String(row.id))||!hashPattern.test(String(row.content_hash)))throw Error('transfer_media_metadata_invalid');
  for(const variant of ['full','480','960','1600']){const v=(row.variants as Record<string,{hash:unknown;size:unknown}>)[variant];if(!v)throw Error('transfer_media_metadata_invalid');const rel=row.id+'/'+row.content_hash+'/'+variant+'.webp';add(source+'/'+rel,rel,v.hash,v.size);}
 }
 for(const row of tables.cv_documents){if(!idPattern.test(String(row.id))||!hashPattern.test(String(row.content_hash)))throw Error('transfer_media_metadata_invalid');const rel=row.id+'/'+row.content_hash+'/document.pdf';add('cv-'+source+'/'+rel,'cv/'+rel,row.content_hash,row.byte_size);}
 if(result.length>4000||result.reduce((s,m)=>s+m.size,0)>1024*1024*1024)throw Error('transfer_media_scope_limit');
 return result;
}
function validate(t:ContentTransfer){
 if(t.format!==1||!['development','test'].includes(t.source)||!hashPattern.test(t.schemaHash)||!t.tables||Object.keys(t.tables).length!==transferTables.length||!Array.isArray(t.media))throw Error('transfer_manifest_invalid');
 let rows=0,bytes=0;
 for(const n of transferTables){const data=t.tables[n];if(!Array.isArray(data)||data.length>50000||data.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('transfer_manifest_invalid');rows+=data.length;bytes+=Buffer.byteLength(JSON.stringify(data));}
 if(rows>100000||bytes>32*1024*1024)throw Error('transfer_scope_limit');
 if(JSON.stringify(safeMedia(t.tables,t.source))!==JSON.stringify(t.media))throw Error('transfer_media_metadata_invalid');
 for(const n of Object.keys(seeds) as TransferTable[])if(t.tables[n].length!==1||t.tables[n][0].singleton!==true)throw Error('transfer_seed_invalid');
}
export async function captureContent(tx:DB):Promise<ContentTransfer>{
 const marker=(await tx.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;
 if(marker!=='development'&&marker!=='test')throw Error('transfer_source_not_local');
 const tables={} as ContentTransfer['tables'];let total=0,bytes=0;
 for(const n of transferTables){const r=(await tx.query<{data:string}>('SELECT row_to_json(t)::text data FROM portfolio.'+n+' t ORDER BY row_to_json(t)::text LIMIT 50001')).rows;total+=r.length;if(r.length>50000||total>100000)throw Error('transfer_scope_limit');tables[n]=r.map(v=>{bytes+=Buffer.byteLength(v.data);if(bytes>32*1024*1024)throw Error('transfer_scope_limit');return JSON.parse(v.data) as Row});}
 const schemaHash=await backupSchemaHash(tx as PoolClient,transferTables);
 const snapshot:ContentTransfer={format:1,schemaHash,source:marker,tables,media:safeMedia(tables,marker)};validate(snapshot);return snapshot;
}
export async function verifyEmptyContentTarget(tx:DB,snapshot:ContentTransfer,target:'test'|'production'){
 validate(snapshot);
 if(target==='production'&&(!productionApproved()||process.env.PORTFOLIO_CODE7_CONTENT_APPROVED!=='true'||snapshot.source!=='development'))throw Error('transfer_production_not_approved');
 const r=(await tx.query("SELECT current_user role,current_database() db,(SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true) marker")).rows[0];
 if(r.role!=='portfolio_migrator'||r.marker!==target||r.db!==(target==='production'?process.env.PORTFOLIO_PRODUCTION_DATABASE_NAME:'portfolio_test'))throw Error('transfer_target_rejected');
 if(await backupSchemaHash(tx as PoolClient,transferTables)!==snapshot.schemaHash)throw Error('transfer_schema_mismatch');
 for(const n of transferTables){if(seeds[n])continue;const count=Number((await tx.query('SELECT count(*) n FROM portfolio.'+n)).rows[0].n);if(count!==0)throw Error('transfer_target_not_empty');}
 for(const n of ['owner_identity','consultations','contact_submissions','privacy_requests','email_outbox','communication_outbox','audit_events'])if(Number((await tx.query('SELECT count(*) n FROM portfolio.'+n)).rows[0].n)!==0)throw Error('transfer_target_not_empty');
 for(const n of ['publication_generation','availability_policy','project_curation'] as const){const column=n==='publication_generation'?'generation':'version';if(Number((await tx.query('SELECT '+column+' n FROM portfolio.'+n+' WHERE singleton')).rows[0].n)!==0)throw Error('transfer_target_not_empty');}
}
async function insert(tx:DB,n:TransferTable,rows:Row[]){for(let i=0;i<rows.length;i+=250)await tx.query('INSERT INTO portfolio.'+n+' SELECT * FROM jsonb_populate_recordset(NULL::portfolio.'+n+',$1::jsonb)',[JSON.stringify(rows.slice(i,i+250))]);}
export async function importContent(tx:DB,snapshot:ContentTransfer,target:'test'|'production'){
 // Caller holds an exclusive release advisory lock and a transaction; no delete/overwrite.
 await verifyEmptyContentTarget(tx,snapshot,target);
 const t=snapshot.tables;
 await insert(tx,'editorial_assets',t.editorial_assets);await insert(tx,'cv_documents',t.cv_documents);
 for(const [record,revision] of pointers){
  await insert(tx,record,t[record].map(r=>({...r,state:'draft',draft_revision_id:null,published_revision_id:null})));
  await insert(tx,revision,[...t[revision]].sort((a,b)=>String(a.record_id).localeCompare(String(b.record_id))||Number(a.sequence)-Number(b.sequence)));
  for(const r of t[record])await tx.query('UPDATE portfolio.'+record+' SET state=$2,draft_revision_id=$3,published_revision_id=$4 WHERE id=$1',[r.id,r.state,r.draft_revision_id,r.published_revision_id]);
 }
 for(const n of ['editorial_asset_references','section_asset_references','project_asset_references','project_slug_aliases','public_snapshots','section_public_snapshots','section_public_media_paths','project_public_snapshots','weekly_windows','date_exceptions'] as const)await insert(tx,n,t[n]);
 // Restore exact curation after eligibility triggers and exact generation/schedule seeds.
 for(const n of Object.keys(seeds) as TransferTable[]){const cols=seeds[n]!;await tx.query('UPDATE portfolio.'+n+' SET '+cols.map(c=>c+'=src.'+c).join(',')+' FROM jsonb_populate_record(NULL::portfolio.'+n+',$1::jsonb) src WHERE portfolio.'+n+'.singleton=true',[JSON.stringify(t[n][0])]);}
 for(const n of transferTables){const count=Number((await tx.query('SELECT count(*) n FROM portfolio.'+n)).rows[0].n);if(count!==t[n].length)throw Error('transfer_count_mismatch');}
 return {tables:transferTables.length,records:Object.values(t).reduce((sum,rows)=>sum+rows.length,0),media:snapshot.media.length};
}
