import 'server-only';
import {mkdir,writeFile,readFile,unlink,realpath,lstat,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand,ListObjectsV2Command} from '@aws-sdk/client-s3';
import {runtimeEnvironment} from '../config';
import {productionApproved} from '@/lib/shared/production-providers';
import {AppError} from '../http';
const max=10*1024*1024;
const pdfMax=15*1024*1024;
const keyPattern=/^[a-z-]+\/[0-9a-f-]{36}\/[0-9a-f]{64}\/(?:full|480|960|1600)\.webp$/;
export interface Storage {put(key:string,bytes:Buffer):Promise<void>;get(key:string):Promise<Buffer>;remove(key:string):Promise<void>;probe():Promise<'local_access'|'local_not_initialized'|'neon_access'>}
const cvKeyPattern=/^cv-(development|test|production)\/[0-9a-f-]{36}\/[0-9a-f]{64}\/document\.pdf$/;
function isCvKey(key:string){return cvKeyPattern.test(key)&&key.startsWith('cv-'+runtimeEnvironment()+'/')}
function guardKey(key:string){if(!keyPattern.test(key)&&!isCvKey(key))throw new AppError('INVALID_INPUT','media.invalidKey');}
function sizeLimit(key:string){guardKey(key);return isCvKey(key)?pdfMax:max;}
function contentType(key:string){guardKey(key);return isCvKey(key)?'application/pdf':'image/webp';}
function unavailable():never{throw new AppError('UNAVAILABLE','media.storageUnavailable');}
export function storage():Storage {
 const env=runtimeEnvironment(), mode=process.env.PORTFOLIO_MEDIA_MODE??'local';
 if(mode==='local'){
  if(env==='production')unavailable();
  const raw=process.env.PORTFOLIO_DEV_MEDIA_DIRECTORY;
  if(!raw||!isAbsolute(raw))unavailable();
  const root=resolve(raw);
  // Store outside the Next public directory, and only inside launcher-managed workspace.
  const devRoot=resolve(process.cwd(),'.portfolio-dev');
  const rel=relative(devRoot,root);
  if(!rel||rel.startsWith('..')||isAbsolute(rel)||!root.endsWith('/media')&& !root.endsWith('\\media'))unavailable();
  async function filename(key:string){
   guardKey(key);await mkdir(root,{recursive:true,mode:0o700});
   if(await realpath(root)!==root)unavailable();
   const file=join(root,key);return file;
  }
  return {
   async probe(){try{await access(root,constants.R_OK|constants.W_OK);if(await realpath(root)!==root)unavailable();return 'local_access'}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')unavailable();try{await access(dirname(root),constants.R_OK|constants.W_OK);return 'local_not_initialized'}catch{unavailable()}}},
   async put(key,bytes){if(bytes.length>sizeLimit(key))unavailable();const file=await filename(key);await mkdir(dirname(file),{recursive:true,mode:0o700});if(await realpath(dirname(file))!==dirname(file))unavailable();try{await writeFile(file,bytes,{flag:'wx',mode:0o600});}catch{unavailable()}},
   async get(key){try{const file=await filename(key);const info=await lstat(file);if(!info.isFile()||info.size>sizeLimit(key)||await realpath(file)!==file)unavailable();return await readFile(file);}catch{unavailable()}},
   async remove(key){try{const file=await filename(key);if(await realpath(file)!==file)unavailable();await unlink(file);}catch{unavailable()}}
  };
 }
 if(mode!=='neon'||env==='test')unavailable();
 const approved=env==='production'?productionApproved():process.env.PORTFOLIO_NEON_DEV_STORAGE_APPROVED==='true';
 if(!approved)unavailable();
 // Explicit environment-specific branch configuration. No fallback to ambient/default AWS credentials.
 const prefix=env==='production'?'PORTFOLIO_NEON_STORAGE_':'PORTFOLIO_NEON_DEV_STORAGE_';
 const endpoint=process.env[prefix+'ENDPOINT'],region=process.env[prefix+'REGION'],accessKeyId=process.env[prefix+'ACCESS_KEY'],secretAccessKey=process.env[prefix+'SECRET_KEY'],bucket=process.env[prefix+'BUCKET'],branch=process.env[prefix+'BRANCH_ID'];
 if(!endpoint||!region||!accessKeyId||!secretAccessKey||!bucket||!/^portfolio-[a-z0-9-]+$/.test(bucket)||!branch||!/^br-[a-z0-9-]+$/.test(branch))unavailable();
 if(env==='production'&&(branch==='br-hidden-grass-bg1ah5xn'||branch===process.env.PORTFOLIO_NEON_BACKUP_STORAGE_BRANCH_ID||bucket!=='portfolio-media-private'))unavailable();
 if(env==='development'&&(branch!=='br-hidden-grass-bg1ah5xn'||endpoint.replace(/\/$/,'')!=='https://br-hidden-grass-bg1ah5xn.storage.c-9.eu-central-1.aws.neon.tech'||region!=='eu-central-1'||bucket!=='portfolio-media-private'))unavailable();
 try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname.endsWith('.neon.tech')||!u.hostname.startsWith(branch+'.storage.')||u.pathname!=='/')unavailable();}catch{unavailable();}
 const client=new S3Client({endpoint,region,forcePathStyle:true,credentials:{accessKeyId,secretAccessKey},maxAttempts:2});
 return {
  async probe(){try{await client.send(new ListObjectsV2Command({Bucket:bucket,MaxKeys:1}),{abortSignal:AbortSignal.timeout(5000)});return 'neon_access'}catch{unavailable()}},
  async put(key,bytes){guardKey(key);if(bytes.length>sizeLimit(key))unavailable();try{await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:contentType(key),CacheControl:'private, no-store',IfNoneMatch:'*'}),{abortSignal:AbortSignal.timeout(15000)})}catch{unavailable()}},
  async get(key){guardKey(key);try{const r=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(10000)});if(!r.Body||!r.ContentLength||r.ContentLength>sizeLimit(key))unavailable();const out=Buffer.from(await r.Body.transformToByteArray());if(out.length!==r.ContentLength)unavailable();return out}catch{unavailable()}},
  async remove(key){guardKey(key);try{await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(10000)})}catch{unavailable()}}
 };
}
