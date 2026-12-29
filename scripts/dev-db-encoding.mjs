import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {spawn} from 'node:child_process';
import pg from 'pg';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bin=path.join(root,'node_modules','@embedded-postgres','windows-x64','native','bin');
const q=s=>'"'+String(s).replaceAll('"','""')+'"';
export function createLocalDatabaseSQL(name,encoding='UTF8'){
 if(!/^portfolio_(dev|test)(_[a-z0-9]+)?$/.test(name)||!['UTF8','WIN1252'].includes(encoding))throw new Error('Invalid isolated database target.');
 return 'CREATE DATABASE '+q(name)+" OWNER portfolio_migrator TEMPLATE template0 ENCODING '"+encoding+"' LC_COLLATE 'C' LC_CTYPE 'C'";
}
async function checksum(file){const h=createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);return h.digest('hex')}
async function snapshot(client){
 const names=(await client.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_temp_%' ORDER BY schemaname,tablename")).rows;
 const tables={};
 for(const {schemaname,tablename} of names){
  const sql='SELECT count(*)::text AS records, md5(COALESCE(string_agg(d,\',\' ORDER BY d COLLATE "C"),\'\')) AS digest FROM (SELECT md5(convert_to(row_to_json(t)::text,\'UTF8\')) d FROM '+q(schemaname)+'.'+q(tablename)+' t) x';
  tables[schemaname+'.'+tablename]=(await client.query(sql)).rows[0];
 }
 const sequences={};
 for(const {schemaname,sequencename} of (await client.query("SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname,sequencename")).rows){
  sequences[schemaname+'.'+sequencename]=(await client.query('SELECT last_value::text,is_called FROM '+q(schemaname)+'.'+q(sequencename))).rows[0];
 }
 return {tables,sequences};
}
function native(name,args,password){
 return new Promise((resolve,reject)=>{
  const child=spawn(path.join(bin,name+'.exe'),args,{windowsHide:true,stdio:'ignore',env:{...process.env,PGPASSWORD:password,PGCLIENTENCODING:'UTF8'}});
  child.once('error',reject);child.once('exit',(code,signal)=>code===0?resolve():reject(new Error(name+' failed with status '+(signal??code)+'. Original data is preserved.')));
 });
}
export async function upgradeLocalEncoding({admin,directory,port,password,dbName,kind}){
 if(process.platform!=='win32'||!['development','test'].includes(kind)||dbName!==(kind==='test'?'portfolio_test':'portfolio_dev')||!Number.isInteger(port)||port<1024||port>65535)throw new Error('UTF-8 upgrade is restricted to the isolated Windows portfolio database.');
 const check=(await admin.query("SELECT pg_encoding_to_char(encoding) AS encoding,pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1",[dbName])).rows[0];
 if(check?.encoding==='UTF8')return {alreadyUTF8:true};
 if(check?.encoding!=='WIN1252'||check.owner!=='portfolio_migrator')throw new Error('Unexpected local database encoding or owner. Original data was not changed.');
 const connect=name=>new pg.Client({host:'127.0.0.1',port,user:'portfolio_local_admin',password,database:name,connectionTimeoutMillis:7000});
 const common=['--host','127.0.0.1','--port',String(port),'--username','portfolio_local_admin','--no-password'];
 const suffix=randomBytes(6).toString('hex'),target=dbName+'_utf8'+suffix,old=dbName+'_legacy'+suffix;
 const backupDir=path.join(directory,'private-utf8-upgrade',suffix),archive=path.join(backupDir,'portfolio.dump');
 await mkdir(backupDir,{recursive:true,mode:0o700});
 const source=connect(dbName);await source.connect();let before;
 try{
  const marker=(await source.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;
  if(marker!==kind)throw new Error('Local database environment marker mismatch.');
  before=await snapshot(source);
 }finally{await source.end()}
 // The dev launcher owns the local cluster. Refuse concurrent database clients.
 async function ensureIdle(names){const r=await admin.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname=ANY($1::text[]) AND pid<>pg_backend_pid() AND backend_type=\'client backend\'',[names]);if(r.rows[0].n!==0)throw new Error('Close other portfolio database sessions before upgrading.')}
 await ensureIdle([dbName]);
 await native('pg_dump',[...common,'--format=custom','--encoding=UTF8','--file',archive,dbName],password);
 if((await stat(archive)).size<100)throw new Error('Backup file is unexpectedly small. Original database preserved.');
 const archiveSha256=await checksum(archive);
 await admin.query(createLocalDatabaseSQL(target));
 await admin.query('REVOKE ALL ON DATABASE '+q(target)+' FROM PUBLIC');
 await native('pg_restore',[...common,'--exit-on-error','--single-transaction','--dbname',target,archive],password);
 const restored=connect(target);await restored.connect();let after;
 try{
  if((await restored.query("SHOW server_encoding")).rows[0].server_encoding!=='UTF8')throw new Error('Restored database is not UTF-8.');
  after=await snapshot(restored);
  await restored.query('CREATE TEMP TABLE encoding_probe(value text)');
  await restored.query('INSERT INTO encoding_probe VALUES($1)',['علی‌سینا سروری']);
  if((await restored.query('SELECT value FROM encoding_probe')).rows[0].value!=='علی‌سینا سروری')throw new Error('Dari round trip failed.');
 }finally{await restored.end()}
 if(JSON.stringify(before)!==JSON.stringify(after))throw new Error('Restored data differs from source. No database switch performed.');
 await ensureIdle([dbName,target]);
 await writeFile(path.join(backupDir,'verification.json'),JSON.stringify({source:dbName,originalBackupDatabase:old,restoredDatabase:target,archiveSha256,tableCount:Object.keys(before.tables).length,sequenceCount:Object.keys(before.sequences).length,encoding:'UTF8',verified:true},null,2),{mode:0o600,flag:'wx'});
 // Atomic switch; original database remains intact and is kept offline.
 await admin.query('BEGIN');
 try{
  await admin.query('ALTER DATABASE '+q(dbName)+' RENAME TO '+q(old));
  await admin.query('ALTER DATABASE '+q(old)+' ALLOW_CONNECTIONS false');
  await admin.query('ALTER DATABASE '+q(target)+' RENAME TO '+q(dbName));
  await admin.query('REVOKE ALL ON DATABASE '+q(dbName)+' FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE '+q(dbName)+' TO portfolio_runtime, portfolio_migrator');
  await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e}
 console.log('[portfolio-db] UTF-8 upgrade verified; original database and private backup retained. '+Object.keys(before.tables).length+' tables verified.');
 return {alreadyUTF8:false,tableCount:Object.keys(before.tables).length,old,backupDir};
}
