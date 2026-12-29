// Explicit opt-in only. Never run in CI or against production. Uses no owner/content writes.
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {S3Client,ListObjectsV2Command} from '@aws-sdk/client-s3';
import {hostedDevURL,HOSTED_DEV} from '../lib/shared/hosted-dev.mjs';
const env=process.env;
if(env.PORTFOLIO_HOSTED_DEV_SMOKE_APPROVED!=='true')throw new Error('Explicit isolated hosted development smoke approval required.');
hostedDevURL(env.PORTFOLIO_DATABASE_URL,'portfolio_runtime');
if(env.PORTFOLIO_MEDIA_MODE!=='neon'||env.PORTFOLIO_NEON_DEV_STORAGE_APPROVED!=='true'||env.PORTFOLIO_NEON_DEV_STORAGE_BRANCH_ID!==HOSTED_DEV.branch||
 env.PORTFOLIO_NEON_DEV_STORAGE_ENDPOINT?.replace(/\/$/,'')!=='https://br-hidden-grass-bg1ah5xn.storage.c-9.eu-central-1.aws.neon.tech'||env.PORTFOLIO_NEON_DEV_STORAGE_BUCKET!=='portfolio-media-private'||env.PORTFOLIO_NEON_DEV_STORAGE_REGION!=='eu-central-1'||!env.PORTFOLIO_NEON_DEV_STORAGE_ACCESS_KEY||!env.PORTFOLIO_NEON_DEV_STORAGE_SECRET_KEY)throw new Error('Refusing an unapproved hosted development storage target.');
const {checkDatabase,getPool}=await import('../lib/server/db.ts');
const {storage}=await import('../lib/server/editorial/storage.ts');
const adapter=storage();
const endpoint=env.PORTFOLIO_NEON_DEV_STORAGE_ENDPOINT.replace(/\/$/,''),bucket=env.PORTFOLIO_NEON_DEV_STORAGE_BUCKET;
const client=new S3Client({endpoint,region:'eu-central-1',forcePathStyle:true,credentials:{accessKeyId:env.PORTFOLIO_NEON_DEV_STORAGE_ACCESS_KEY,secretAccessKey:env.PORTFOLIO_NEON_DEV_STORAGE_SECRET_KEY},maxAttempts:1});
const data=await sharp({create:{width:8,height:8,channels:3,background:'#356fa9'}}).webp().toBuffer();
const hash=createHash('sha256').update(data).digest('hex'),key='development/'+randomUUID()+'/'+hash+'/full.webp';
let stage='database marker and least privileges',written=false,failed=false;
try{
 await checkDatabase();
 const roles=(await getPool().query("SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('portfolio_runtime','portfolio_migrator')")).rows;
 assert.equal(roles.length,2);for(const r of roles)assert.ok(!r.rolsuper&&!r.rolcreatedb&&!r.rolcreaterole&&!r.rolreplication&&!r.rolbypassrls);
 const privileges=(await getPool().query(`SELECT current_user AS role,current_database() AS db,
   (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='portfolio') AS schema_owner,
   has_schema_privilege(current_user,'portfolio','CREATE') AS ddl,
   has_table_privilege(current_user,'portfolio.schema_migrations','SELECT') AS ledger,
   has_table_privilege(current_user,'portfolio.portfolio_environment','UPDATE') AS marker,
   has_table_privilege(current_user,'portfolio.audit_events','UPDATE') AS audit,
   has_table_privilege(current_user,'portfolio.editorial_revisions','UPDATE') AS revisions,
   has_table_privilege(current_user,'portfolio.operational_alerts','DELETE') AS alerts`)).rows[0];
 assert.ok(privileges.role==='portfolio_runtime'&&privileges.db==='portfolio_dev'&&privileges.schema_owner==='portfolio_migrator'&&!privileges.ddl&&!privileges.ledger&&!privileges.marker&&!privileges.audit&&!privileges.revisions&&!privileges.alerts);
 console.log('PASS: isolated development database verified via direct TLS, marker and least-privilege roles.');
 stage='private object write';written=true;await adapter.put(key,data);
 stage='authenticated object read and integrity';const observed=await adapter.get(key);assert.ok(data.equals(observed));
 console.log('PASS: authenticated synthetic private WebP upload/read and exact byte integrity.');
 stage='anonymous object denial';const anonymous=await fetch(endpoint+'/'+bucket+'/'+key,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000)});assert.ok([401,403,404].includes(anonymous.status));await anonymous.body?.cancel();
 console.log('PASS: anonymous request could not access the verified private synthetic object.');
}catch{failed=true;console.error('FAIL: hosted development provider smoke at '+stage+'. No raw provider response or credentials printed.')}
finally{
 if(written){
  try{await adapter.remove(key);const listing=await client.send(new ListObjectsV2Command({Bucket:bucket,Prefix:key,MaxKeys:2}),{abortSignal:AbortSignal.timeout(10000)});assert.ok(!listing.Contents?.some(o=>o.Key===key));console.log('PASS: exact synthetic object removed and authenticated prefix check found no residue.')}
  catch{failed=true;console.error('FAIL: synthetic cleanup could not be verified. Only this generated test key may need manual cleanup: '+key)}
 }
 client.destroy();await getPool().end().catch(()=>{});
}
if(failed)process.exitCode=1;else console.log('Hosted development provider verification passed; no owner or editorial rows changed.');
