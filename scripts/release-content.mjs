// Local-origin encrypted content handoff. No guest records or credentials are copied.
// Stop local dev before export. Production import is an explicit Code 7 operation.
import {mkdir,writeFile,readFile,lstat,realpath} from 'node:fs/promises';
import {createPrivateKey,randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {productionMigrationURL,productionDatabaseURL} from '../lib/shared/production-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),privateDir=path.join(root,'.portfolio-dev','production-owner'),transfers=path.join(root,'.portfolio-dev','production-transfer');
const [action,flag,bundleArg,manifestHash]=process.argv.slice(2);
const {backupPublicKey,sealBackup,openBackup,sha}=await import('../lib/server/phase5/backup-envelope.ts');
const {captureContent,verifyEmptyContentTarget,importContent}=await import('../lib/server/production/content-transfer.ts');
async function saneFile(p,max){const i=await lstat(p);if(!i.isFile()||i.size>max||await realpath(p)!==p)throw Error('transfer_file_invalid');return readFile(p);}
async function passphrase(){let s='';for await(const b of process.stdin){s+=b;if(s.length>1024)throw Error('transfer_passphrase_invalid')}s=s.replace(/\r?\n$/,'');if(s.length<16)throw Error('transfer_passphrase_invalid');return s;}
if(action==='export'){
 if(process.env.PORTFOLIO_RUNTIME_ENV==='production'||process.env.PORTFOLIO_RELEASE_APPROVED==='true'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')throw Error('Export must be local development only.');
 const key=backupPublicKey((await saneFile(path.join(privateDir,'archive-public.pem'),16384)).toString('utf8'));
 await mkdir(transfers,{recursive:true,mode:0o700});if(await realpath(transfers)!==transfers)throw Error('transfer_directory_invalid');
 const folder=path.join(transfers,randomUUID());await mkdir(folder,{mode:0o700});let db,pool;
 try{
  const {startDevelopmentDatabase}=await import('./dev-db.mjs');db=await startDevelopmentDatabase({kind:'development'});Object.assign(process.env,db.env);
  const {getPool}=await import('../lib/server/db.ts');pool=getPool();const tx=await pool.connect();let snapshot;
  try{await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');snapshot=await captureContent(tx);await tx.query('COMMIT');}catch(e){await tx.query('ROLLBACK').catch(()=>{});throw e;}finally{tx.release();}
  const {storage}=await import('../lib/server/editorial/storage.ts');
  for(const m of snapshot.media){const bytes=await storage().get(m.sourceKey);if(bytes.length!==m.size||sha(bytes)!==m.hash)throw Error('transfer_media_integrity_failed');const id=sha(m.sourceKey);await writeFile(path.join(folder,id+'.pba'),sealBackup(key,bytes,'promotion-media:'+id),{flag:'wx',mode:0o600});}
  const manifest=sealBackup(key,Buffer.from(JSON.stringify(snapshot)),'promotion-manifest');await writeFile(path.join(folder,'manifest.pba'),manifest,{flag:'wx',mode:0o600});
  console.log('Encrypted content transfer: '+folder);console.log('Manifest SHA-256: '+sha(manifest));console.log('Includes '+snapshot.media.length+' media entries; no account credentials or private guest data.');
 }finally{await pool?.end();await db?.stop();}
}else if(action==='import'){
 if(flag!=='--code7'||process.env.PORTFOLIO_CODE7_CONTENT_APPROVED!=='true'||process.env.NODE_ENV!=='production')throw Error('Explicit Code 7 content approval required.');productionMigrationURL(process.env.PORTFOLIO_MIGRATION_URL);productionDatabaseURL(process.env.PORTFOLIO_DATABASE_URL);
 if(!bundleArg||!manifestHash||!/^[a-f0-9]{64}$/.test(manifestHash))throw Error('Provide exact encrypted bundle directory and reviewed manifest SHA-256.');
 const folder=path.resolve(bundleArg);if(path.dirname(folder)!==transfers||!/^[0-9a-f-]{36}$/.test(path.basename(folder))||await realpath(folder)!==folder)throw Error('transfer_directory_invalid');
 const encrypted=await saneFile(path.join(folder,'manifest.pba'),64*1024*1024);if(sha(encrypted)!==manifestHash)throw Error('transfer_manifest_hash_mismatch');
 const privateKey=createPrivateKey({key:await saneFile(path.join(privateDir,'archive-private.pem'),16384),passphrase:await passphrase()});
 const snapshot=JSON.parse(openBackup(privateKey,encrypted,'promotion-manifest').toString('utf8'));if(snapshot.source!=='development')throw Error('Only owner-reviewed development content may be promoted.');
 const c=new pg.Client({connectionString:process.env.PORTFOLIO_MIGRATION_URL,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:10000,options:'-c search_path=portfolio,public -c statement_timeout=20000'});await c.connect();
 try{
  await c.query('SELECT pg_advisory_lock(85984110)');await verifyEmptyContentTarget(c,snapshot,'production');
  const {storage}=await import('../lib/server/editorial/storage.ts');
  const media=storage();
  // First validate exact encrypted source bytes; existing matching objects are safe to reuse on retry.
  for(const m of snapshot.media){const id=sha(m.sourceKey),bytes=openBackup(privateKey,await saneFile(path.join(folder,id+'.pba'),16*1024*1024),'promotion-media:'+id);if(bytes.length!==m.size||sha(bytes)!==m.hash)throw Error('transfer_media_integrity_failed');const dest=m.targetSuffix.startsWith('cv/')?'cv-production/'+m.targetSuffix.slice(3):'production/'+m.targetSuffix;
   let current;try{current=await media.get(dest)}catch{}if(current){if(sha(current)!==m.hash||current.length!==m.size)throw Error('transfer_existing_media_conflict');}else{await media.put(dest,bytes);const check=await media.get(dest);if(check.length!==m.size||sha(check)!==m.hash)throw Error('transfer_media_integrity_failed');}}
  await c.query('BEGIN');try{const result=await importContent(c,snapshot,'production');await c.query('COMMIT');console.log('Content and exact bilingual publications promoted: '+JSON.stringify(result));}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
 }finally{try{await c.query('SELECT pg_advisory_unlock(85984110)')}finally{await c.end()}}
}else throw Error('Use release-content.mjs export or import --code7 <bundle-dir> <manifest-sha256>.');
