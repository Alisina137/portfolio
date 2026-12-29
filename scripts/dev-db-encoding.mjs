import path from 'node:path';
import {mkdir,writeFile,open} from 'node:fs/promises';
import {randomBytes,createHash,createCipheriv} from 'node:crypto';
import pg from 'pg';
const q=s=>'"'+String(s).replaceAll('"','""')+'"';
export function createLocalDatabaseSQL(name,encoding='UTF8'){
 if(!/^portfolio_(dev|test)(_[a-z0-9]+)?$/.test(name)||!['UTF8','WIN1252'].includes(encoding))throw new Error('Invalid isolated database target.');
 return 'CREATE DATABASE '+q(name)+" OWNER portfolio_migrator TEMPLATE template0 ENCODING '"+encoding+"' LC_COLLATE 'C' LC_CTYPE 'C'";
}
async function tableList(client){
 return (await client.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_temp_%' ORDER BY schemaname COLLATE \"C\",tablename COLLATE \"C\"")).rows;
}
async function sequenceList(client){return (await client.query("SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname COLLATE \"C\",sequencename COLLATE \"C\"")).rows}
const tableName=t=>q(t.schemaname)+'.'+q(t.tablename);
const seqName=t=>q(t.schemaname)+'.'+q(t.sequencename);
async function snapshot(client){
 const tables={};
 for(const t of await tableList(client)){
  const sql='SELECT count(*)::text AS records, md5(COALESCE(string_agg(d,\',\' ORDER BY d COLLATE "C"),\'\')) AS digest FROM (SELECT md5(convert_to(row_to_json(t)::text,\'UTF8\')) d FROM '+tableName(t)+' t) x';
  tables[tableName(t)]=(await client.query(sql)).rows[0];
 }
 const sequences={};
 for(const t of await sequenceList(client))sequences[seqName(t)]=(await client.query('SELECT last_value::text,is_called FROM '+seqName(t))).rows[0];
 return {tables,sequences};
}
async function ledger(client){return (await client.query('SELECT filename,sha256 FROM portfolio.schema_migrations ORDER BY filename COLLATE "C"')).rows}
export async function prepareLocalSchema({client,dbName}){
 await client.query('CREATE SCHEMA IF NOT EXISTS portfolio AUTHORIZATION portfolio_migrator');
 await client.query('REVOKE ALL ON SCHEMA portfolio FROM PUBLIC');
 await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
 await client.query('GRANT USAGE ON SCHEMA portfolio TO portfolio_runtime');
 await client.query('ALTER DEFAULT PRIVILEGES FOR ROLE portfolio_migrator IN SCHEMA portfolio GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO portfolio_runtime');
 await client.query('ALTER DEFAULT PRIVILEGES FOR ROLE portfolio_migrator IN SCHEMA portfolio GRANT USAGE, SELECT ON SEQUENCES TO portfolio_runtime');
 await client.query('ALTER ROLE portfolio_runtime IN DATABASE '+q(dbName)+' SET search_path TO portfolio, public');
 await client.query('ALTER ROLE portfolio_migrator IN DATABASE '+q(dbName)+' SET search_path TO portfolio, public');
}
export async function upgradeLocalEncoding({admin,directory,port,password,migratorPassword,dbName,kind,prepareTarget}){
 if(process.platform!=='win32'||!['development','test'].includes(kind)||dbName!==(kind==='test'?'portfolio_test':'portfolio_dev')||!Number.isInteger(port)||port<1024||port>65535)throw new Error('UTF-8 upgrade is restricted to isolated Windows portfolio database.');
 const check=(await admin.query("SELECT pg_encoding_to_char(encoding) AS encoding,pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1",[dbName])).rows[0];
 if(check?.encoding==='UTF8')return {alreadyUTF8:true};
 if(check?.encoding!=='WIN1252'||check.owner!=='portfolio_migrator')throw new Error('Unexpected local database encoding or owner. Original data was not changed.');
 const connect=name=>new pg.Client({host:'127.0.0.1',port,user:'portfolio_local_admin',password,database:name,connectionTimeoutMillis:7000});
 const suffix=randomBytes(6).toString('hex'),target=dbName+'_utf8'+suffix,old=dbName+'_legacy'+suffix;
 const backupDir=path.join(directory,'private-utf8-upgrade',suffix);
 await mkdir(backupDir,{recursive:true,mode:0o700});
 async function ensureIdle(names){const r=await admin.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname=ANY($1::text[]) AND pid<>pg_backend_pid() AND backend_type=\'client backend\'',[names]);if(r.rows[0].n!==0)throw new Error('Close other portfolio database sessions before upgrading.')}
 await ensureIdle([dbName]);
 await admin.query(createLocalDatabaseSQL(target));
 await admin.query('REVOKE ALL ON DATABASE '+q(target)+' FROM PUBLIC');
 await admin.query('GRANT CONNECT ON DATABASE '+q(target)+' TO portfolio_runtime, portfolio_migrator');
 // Rebuild exact, versioned schema and its access controls in an empty target.
 await prepareTarget(target);
 const source=connect(dbName),restored=connect(target);
 await source.connect();let before,after;
 try{
  await restored.connect();
  const marker=(await source.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;
  if(marker!==kind)throw new Error('Local database environment marker mismatch.');
  if(JSON.stringify(await ledger(source))!==JSON.stringify(await ledger(restored)))throw new Error('Source migration ledger differs from the approved schema. Original database preserved.');
  const tables=await tableList(source),seqs=await sequenceList(source);
  if(JSON.stringify(tables)!==JSON.stringify(await tableList(restored))||JSON.stringify(seqs)!==JSON.stringify(await sequenceList(restored)))throw new Error('Source table or sequence inventory differs from the approved schema. Original database preserved.');
  before=await snapshot(source);
  // Backup encrypted under a key derived from the existing private randomly
  // generated local database credential. Never print or transmit row contents.
  const iv=randomBytes(12),key=createHash('sha256').update('portfolio-local-utf8-backup-v1:'+password).digest(),cipher=createCipheriv('aes-256-gcm',key,iv),archive=await open(path.join(backupDir,'rows.aesgcm'),'wx',0o600),hash=createHash('sha256');
  async function append(bytes){if(bytes.length){await archive.writeFile(bytes);hash.update(bytes)}}
  async function record(value){await append(cipher.update(JSON.stringify(value)+'\n','utf8'))}
  let archiveSha256;
  try{
   await append(iv);
   await record({format:'portfolio-local-utf8-v1',source:dbName,tableCount:tables.length,sequenceCount:seqs.length});
   await restored.query('BEGIN');
   try{
    // Only fresh target; original is read-only. Disable FK/immutable-audit
    // triggers during exact import of a previously constrained source.
    await restored.query("SET LOCAL session_replication_role='replica'");
    if(tables.length)await restored.query('TRUNCATE '+tables.map(tableName).join(',')+' CASCADE');
    for(const t of tables){
     const columns=(await source.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' ORDER BY attnum",[tableName(t)])).rows.map(x=>q(x.attname));
     const targetColumns=(await restored.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' ORDER BY attnum",[tableName(t)])).rows.map(x=>q(x.attname));
     if(JSON.stringify(columns)!==JSON.stringify(targetColumns))throw new Error('Source column inventory differs from approved schema.');
     const rows=(await source.query('SELECT row_to_json(t)::text AS payload FROM '+tableName(t)+' t')).rows;
     const cols=columns.join(',');
     const insert='INSERT INTO '+tableName(t)+' ('+cols+') OVERRIDING SYSTEM VALUE SELECT '+cols+' FROM json_populate_record(NULL::'+tableName(t)+',$1::json)';
     for(const row of rows){await record({table:tableName(t),row:row.payload});await restored.query(insert,[row.payload])}
    }
    for(const t of seqs){const state=before.sequences[seqName(t)];await record({sequence:seqName(t),...state});await restored.query('SELECT setval($1::regclass,$2::bigint,$3::boolean)',[seqName(t),state.last_value,state.is_called])}
    await restored.query('COMMIT');
   }catch(e){await restored.query('ROLLBACK');throw e}
   await append(cipher.final());await append(cipher.getAuthTag());await archive.sync();archiveSha256=hash.digest('hex');
  }finally{await archive.close()}
  if((await restored.query('SHOW server_encoding')).rows[0].server_encoding!=='UTF8')throw new Error('Restored database is not UTF-8.');
  after=await snapshot(restored);
  await restored.query('CREATE TEMP TABLE encoding_probe(value jsonb)');
  await restored.query('INSERT INTO encoding_probe VALUES($1)',[JSON.stringify({name:'علی‌سینا سروری'})]);
  if((await restored.query('SELECT value FROM encoding_probe')).rows[0].value.name!=='علی‌سینا سروری')throw new Error('Dari round trip failed.');
  if(JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(before)!==JSON.stringify(await snapshot(source)))throw new Error('Restored or source data differs. No database switch performed.');
  await writeFile(path.join(backupDir,'verification.json'),JSON.stringify({source:dbName,originalBackupDatabase:old,restoredDatabase:target,archiveSha256,tableCount:tables.length,sequenceCount:seqs.length,encoding:'UTF8',verified:true},null,2),{mode:0o600,flag:'wx'});
 }finally{await source.end();await restored.end().catch(()=>{})}
 await ensureIdle([dbName,target]);
 // Atomic switch; original database remains intact and inaccessible to runtime.
 await admin.query('BEGIN');
 try{
  await admin.query('ALTER DATABASE '+q(dbName)+' RENAME TO '+q(old));
  await admin.query('ALTER DATABASE '+q(old)+' ALLOW_CONNECTIONS false');
  await admin.query('ALTER DATABASE '+q(target)+' RENAME TO '+q(dbName));
  await admin.query('REVOKE ALL ON DATABASE '+q(dbName)+' FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE '+q(dbName)+' TO portfolio_runtime, portfolio_migrator');
  await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e}
 console.log('[portfolio-db] UTF-8 upgrade verified; original database and encrypted private backup retained. '+Object.keys(before.tables).length+' tables verified.');
 return {alreadyUTF8:false,tableCount:Object.keys(before.tables).length,old,backupDir};
}
