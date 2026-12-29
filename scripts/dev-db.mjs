import { mkdir,readFile,writeFile,access,mkdtemp,readdir } from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,generateKeyPairSync,createPublicKey} from 'node:crypto';
import net from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import {windowsPostgresLifecycle} from './windows-dev-postgres.mjs';
import pg from 'pg';
import {migrateLocal} from './migrate.mjs';
import {createLocalDatabaseSQL,upgradeLocalEncoding,prepareLocalSchema} from './dev-db-encoding.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const base=path.join(ROOT,'.portfolio-dev');
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
const randomSecret=()=>randomBytes(32).toString('hex');
async function freePort(){const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
const cstr=(role,password,port,db)=>'postgresql://'+role+':'+encodeURIComponent(password)+'@127.0.0.1:'+port+'/'+db;
function quotedGenerated(secret){if(!/^[0-9a-f]{64}$/.test(secret))throw new Error('Invalid local credential file. Keep database and credentials together; do not reset.');return "'"+secret+"'";}

export async function startDevelopmentDatabase({kind='development',port,webPort=3000,upgradeEncoding=false,legacyEncodingFixture=false}={}){
 if(!['development','test'].includes(kind))throw new Error('Only isolated development and test databases may be started by this launcher.');
 if(legacyEncodingFixture&&(kind!=='test'||process.platform!=='win32'))throw new Error('Encoding fixture is test-only.');
 if(upgradeEncoding&&(kind!=='development'||process.platform!=='win32'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||process.env.PORTFOLIO_RUNTIME_ENV==='production'))throw new Error('Encoding upgrade is only for local Windows development.');
 await mkdir(base,{recursive:true,mode:0o700});
 const directory=kind==='test'?await mkdtemp(path.join(base,'test-')):path.join(base,'development');
 await mkdir(directory,{recursive:true,mode:0o700});
 const dataDir=path.join(directory,'postgres'),secretsPath=path.join(directory,'local-secrets.json');
 const selectedPort=port??(kind==='test'?await freePort():Number(process.env.PORTFOLIO_DEV_DB_PORT??55436));
 if(!Number.isInteger(selectedPort)||selectedPort<1024||selectedPort>65535)throw new Error('Invalid isolated PostgreSQL port.');
 let secrets;
 if(await exists(secretsPath)){secrets=JSON.parse(await readFile(secretsPath,'utf8'));for(const k of ['superPassword','migratorPassword','runtimePassword','authSecret'])quotedGenerated(secrets[k]);}
 else {
  if(await exists(path.join(dataDir,'PG_VERSION')))throw new Error('Existing development cluster has no local credential file; refuse destructive reset.');
  secrets={superPassword:randomSecret(),migratorPassword:randomSecret(),runtimePassword:randomSecret(),authSecret:randomSecret()};
  await writeFile(secretsPath,JSON.stringify(secrets,null,2)+'\n',{mode:0o600,flag:'wx'});
 }
 // Owner-held recovery key is separate from the auth/DB credentials.
 // Runtime receives only the public key; never the private key.
 const backupDirectory=kind==='test'?path.join(directory,'archive'):path.join(base,'archive-development');
 const privateBackupDirectory=path.join(directory,'private-backup');
 await mkdir(backupDirectory,{recursive:true,mode:0o700});
 await mkdir(privateBackupDirectory,{recursive:true,mode:0o700});
 const privateKeyPath=path.join(privateBackupDirectory,'recovery-key.pem'),publicKeyPath=path.join(privateBackupDirectory,'public-key.pem');
 if(!await exists(publicKeyPath)&&!await exists(privateKeyPath)){
  if((await readdir(backupDirectory)).length)throw new Error('Existing archive has no recovery public key. Preserve archive; restore the original public key.');
  const pair=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  await writeFile(privateKeyPath,pair.privateKey,{mode:0o600,flag:'wx'});
  await writeFile(publicKeyPath,pair.publicKey,{mode:0o600,flag:'wx'});
 }
 if(!await exists(publicKeyPath))await writeFile(publicKeyPath,createPublicKey(await readFile(privateKeyPath,'utf8')).export({type:'spki',format:'pem'}).toString(),{mode:0o600,flag:'wx'});
 const backupPublicKey=(await readFile(publicKeyPath,'utf8')).trim()+'\n';
 const parsedBackupKey=createPublicKey(backupPublicKey);
 if(parsedBackupKey.asymmetricKeyType!=='rsa'||(parsedBackupKey.asymmetricKeyDetails?.modulusLength??0)<3072)throw new Error('Invalid backup public key. Preserve the original archive and key.');
 if(await exists(privateKeyPath)&&createPublicKey(await readFile(privateKeyPath,'utf8')).export({type:'spki',format:'pem'}).toString().trim()!==parsedBackupKey.export({type:'spki',format:'pem'}).toString().trim())throw new Error('Backup key mismatch. Preserve the original archive and key; do not regenerate.');
 let startupLog='';
 const cluster=new EmbeddedPostgres({databaseDir:dataDir,user:'portfolio_local_admin',password:secrets.superPassword,port:selectedPort,persistent:true,autoRehydrateSymlinks:true,authMethod:'scram-sha-256',initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories=','-c','log_statement=none'],onLog:message=>{startupLog=(startupLog+String(message)).slice(-4000);},onError:()=>{}});
 const lifecycle=process.platform==='win32'?windowsPostgresLifecycle({dataDir,selectedPort}):cluster;
 let started=false;
 const dbName=kind==='test'?'portfolio_test':'portfolio_dev';
 const prepareTarget=async name=>{const client=new pg.Client({connectionString:cstr('portfolio_local_admin',secrets.superPassword,selectedPort,name)});await client.connect();try{await prepareLocalSchema({client,dbName:name})}finally{await client.end()}await migrateLocal({migrationURL:cstr('portfolio_migrator',secrets.migratorPassword,selectedPort,name),kind,encodingUpgradeTarget:name});};
 try{
  if(!(await exists(path.join(dataDir,'PG_VERSION'))))await cluster.initialise();
  try{await lifecycle.start();started=true;}catch(e){if(process.platform==='win32')throw e;throw new Error('Isolated PostgreSQL did not start: '+startupLog.split('\n').filter(line=>/FATAL|PANIC|ERROR|could not|permission denied/i.test(line)).join(' ' ).slice(0,800),{cause:e});}
  const admin=new pg.Client({connectionString:cstr('portfolio_local_admin',secrets.superPassword,selectedPort,'postgres')});
  await admin.connect();
  try {
   for(const [role,pw] of [['portfolio_migrator',secrets.migratorPassword],['portfolio_runtime',secrets.runtimePassword]]){
    const has=(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount;
    if(!has)await admin.query('CREATE ROLE '+role+' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '+quotedGenerated(pw));
   }
   if(!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[dbName])).rowCount)await admin.query(createLocalDatabaseSQL(dbName,legacyEncodingFixture?'WIN1252':'UTF8'));
   const encoding=(await admin.query('SELECT pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname=$1',[dbName])).rows[0]?.encoding;
   if(encoding!=='UTF8'&&!legacyEncodingFixture){
    if(upgradeEncoding)await upgradeLocalEncoding({admin,directory,port:selectedPort,password:secrets.superPassword,migratorPassword:secrets.migratorPassword,dbName,kind,prepareTarget});
    else throw new Error('Local database encoding is '+encoding+'. Stop the server and run npm run db:upgrade-utf8 to safely preserve and upgrade the Windows database. Do not delete .portfolio-dev.');
   }
   await admin.query('REVOKE ALL ON DATABASE '+dbName+' FROM PUBLIC');
   await admin.query('GRANT CONNECT ON DATABASE '+dbName+' TO portfolio_runtime, portfolio_migrator');
  } finally { await admin.end(); }
  const setup=new pg.Client({connectionString:cstr('portfolio_local_admin',secrets.superPassword,selectedPort,dbName)});
  await setup.connect();
  try{
   await setup.query('CREATE SCHEMA IF NOT EXISTS portfolio AUTHORIZATION portfolio_migrator');
   await setup.query('REVOKE ALL ON SCHEMA portfolio FROM PUBLIC');
   await setup.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
   await setup.query('GRANT USAGE ON SCHEMA portfolio TO portfolio_runtime');
   await setup.query('ALTER DEFAULT PRIVILEGES FOR ROLE portfolio_migrator IN SCHEMA portfolio GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO portfolio_runtime');
   await setup.query('ALTER DEFAULT PRIVILEGES FOR ROLE portfolio_migrator IN SCHEMA portfolio GRANT USAGE, SELECT ON SEQUENCES TO portfolio_runtime');
   await setup.query('ALTER ROLE portfolio_runtime IN DATABASE '+dbName+' SET search_path TO portfolio, public');
   await setup.query('ALTER ROLE portfolio_migrator IN DATABASE '+dbName+' SET search_path TO portfolio, public');
  }finally{await setup.end();}
  const migrationURL=cstr('portfolio_migrator',secrets.migratorPassword,selectedPort,dbName);
  await migrateLocal({migrationURL,kind});
  const runtimeURL=cstr('portfolio_runtime',secrets.runtimePassword,selectedPort,dbName);
  return {runtimeURL,migrationURL,directory,dataDir,backupPrivateKeyPath:privateKeyPath,port:selectedPort,...(legacyEncodingFixture?{upgradeEncodingForTest:async()=>{const a=new pg.Client({connectionString:cstr('portfolio_local_admin',secrets.superPassword,selectedPort,'postgres')});await a.connect();try{return await upgradeLocalEncoding({admin:a,directory,port:selectedPort,password:secrets.superPassword,migratorPassword:secrets.migratorPassword,dbName,kind,prepareTarget})}finally{await a.end()}}}:{}),stop:async()=>{if(started){await lifecycle.stop();started=false;}},
   env:{PORTFOLIO_RUNTIME_ENV:kind,PORTFOLIO_HOSTED_DEV_APPROVED:'false',PORTFOLIO_MEDIA_MODE:'local',PORTFOLIO_NEON_DEV_STORAGE_APPROVED:'false',...(kind==='test'?{PORTFOLIO_OLLAMA_ENABLED:'false'}:{}),PORTFOLIO_DATABASE_URL:runtimeURL,PORTFOLIO_APP_ORIGIN:'http://localhost:'+webPort,PORTFOLIO_AUTH_SECRET:secrets.authSecret,PORTFOLIO_RELEASE_APPROVED:'false',PORTFOLIO_MAIL_MODE:'local',PORTFOLIO_MAIL_SINK_DIRECTORY:path.join(directory,'mail'),PORTFOLIO_DEV_MEDIA_DIRECTORY:path.join(directory,'media'),PORTFOLIO_BACKUP_DIRECTORY:backupDirectory,PORTFOLIO_BACKUP_PUBLIC_KEY:backupPublicKey}};
 }catch(e){if(started){try{await lifecycle.stop();}catch{}}throw e;}
}
