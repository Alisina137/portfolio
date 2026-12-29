import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import pg from 'pg';
import {hostedDevURL} from '../lib/shared/hosted-dev.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const loopback=new Set(['localhost','127.0.0.1','[::1]','::1']);
function assertDevMigrationTarget(raw,kind,encodingUpgradeTarget){
 if(kind==='development'&&process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'){hostedDevURL(raw,'portfolio_migrator');return true;}
 const parsed=new URL(raw);const name=decodeURIComponent(parsed.pathname.slice(1));
 const allowedName='portfolio_'+(kind==='test'?'test':'dev');
 const validName=name===allowedName||(process.platform==='win32'&&name===encodingUpgradeTarget&&new RegExp('^'+allowedName+'_utf8[0-9a-f]{12}$').test(name));
 if(!['development','test'].includes(kind)||!loopback.has(parsed.hostname)||!validName||decodeURIComponent(parsed.username)!=='portfolio_migrator')throw new Error('Refusing migration: target is not the isolated portfolio development/test database.');
 return false;
}
export async function migrateLocal({migrationURL,kind,encodingUpgradeTarget}){
 const hosted=assertDevMigrationTarget(migrationURL,kind,encodingUpgradeTarget);
 const client=new pg.Client({connectionString:migrationURL,...(hosted?{ssl:{rejectUnauthorized:true}}:{}),connectionTimeoutMillis:7000,options:'-c search_path=portfolio,public -c statement_timeout=20000'});
 await client.connect();
 try {
  await client.query('SELECT pg_advisory_lock(85984110)');
  if(hosted){
   const preflight=(await client.query(`SELECT current_user AS role,current_database() AS db, (SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname=current_user) AS privileged,(SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='portfolio') AS schema_owner`)).rows[0];
   if(preflight.role!=='portfolio_migrator'||preflight.db!=='portfolio_dev'||preflight.privileged||preflight.schema_owner!=='portfolio_migrator')throw new Error('Hosted development role/schema preflight rejected.');
   const hasMarker=(await client.query("SELECT to_regclass('portfolio.portfolio_environment') AS marker")).rows[0].marker;
   if(hasMarker){const m=(await client.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;if(m!=='development')throw new Error('Hosted development marker mismatch.');}
   else{const n=(await client.query("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='portfolio' AND c.relkind IN ('r','p','v','m','S')")).rows[0].n;if(n!==0)throw new Error('Refusing non-empty unmarked hosted schema.');}
  }
  await client.query('CREATE TABLE IF NOT EXISTS portfolio.schema_migrations(filename text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
  await client.query('REVOKE ALL PRIVILEGES ON portfolio.schema_migrations FROM portfolio_runtime');
  const entries=(await readdir(path.join(ROOT,'migrations'))).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const existing=new Map((await client.query('SELECT filename,sha256 FROM portfolio.schema_migrations')).rows.map(r=>[r.filename,r.sha256]));
  for(const name of entries){
   const source=await readFile(path.join(ROOT,'migrations',name),'utf8');const digest=createHash('sha256').update(source).digest('hex');
   if(existing.has(name)){if(existing.get(name)!==digest)throw new Error('Migration hash mismatch: '+name+'; preserve history and add a new migration.');continue;}
   await client.query('BEGIN');
   try{await client.query(source);
    if(name==='0001_foundation.sql')await client.query('INSERT INTO portfolio.portfolio_environment(singleton,environment_kind) VALUES(true,$1)',[kind]);
    await client.query('INSERT INTO portfolio.schema_migrations(filename,sha256) VALUES($1,$2)',[name,digest]);await client.query('COMMIT');
    console.log('[portfolio-db] applied '+name);
   }catch(error){try{await client.query('ROLLBACK');}catch{}throw error;}
  }
  const marker=(await client.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;
  if(marker!==kind)throw new Error('Isolated database environment marker mismatch; refusing to continue.');
  console.log('[portfolio-db] migration ledger verified ('+entries.length+' files).');
 }finally{try{await client.query('SELECT pg_advisory_unlock(85984110)');}finally{await client.end();}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 await migrateLocal({migrationURL:process.env.PORTFOLIO_MIGRATION_URL,kind:process.env.PORTFOLIO_RUNTIME_ENV??'development'});
}
).test(name)))||decodeURIComponent(parsed.username)!=='portfolio_migrator')throw new Error('Refusing migration: target is not the isolated portfolio development/test database.');
 return false;
}
export async function migrateLocal({migrationURL,kind}){
 const hosted=assertDevMigrationTarget(migrationURL,kind);
 const client=new pg.Client({connectionString:migrationURL,...(hosted?{ssl:{rejectUnauthorized:true}}:{}),connectionTimeoutMillis:7000,options:'-c search_path=portfolio,public -c statement_timeout=20000'});
 await client.connect();
 try {
  await client.query('SELECT pg_advisory_lock(85984110)');
  if(hosted){
   const preflight=(await client.query(`SELECT current_user AS role,current_database() AS db, (SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname=current_user) AS privileged,(SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='portfolio') AS schema_owner`)).rows[0];
   if(preflight.role!=='portfolio_migrator'||preflight.db!=='portfolio_dev'||preflight.privileged||preflight.schema_owner!=='portfolio_migrator')throw new Error('Hosted development role/schema preflight rejected.');
   const hasMarker=(await client.query("SELECT to_regclass('portfolio.portfolio_environment') AS marker")).rows[0].marker;
   if(hasMarker){const m=(await client.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;if(m!=='development')throw new Error('Hosted development marker mismatch.');}
   else{const n=(await client.query("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='portfolio' AND c.relkind IN ('r','p','v','m','S')")).rows[0].n;if(n!==0)throw new Error('Refusing non-empty unmarked hosted schema.');}
  }
  await client.query('CREATE TABLE IF NOT EXISTS portfolio.schema_migrations(filename text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
  await client.query('REVOKE ALL PRIVILEGES ON portfolio.schema_migrations FROM portfolio_runtime');
  const entries=(await readdir(path.join(ROOT,'migrations'))).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const existing=new Map((await client.query('SELECT filename,sha256 FROM portfolio.schema_migrations')).rows.map(r=>[r.filename,r.sha256]));
  for(const name of entries){
   const source=await readFile(path.join(ROOT,'migrations',name),'utf8');const digest=createHash('sha256').update(source).digest('hex');
   if(existing.has(name)){if(existing.get(name)!==digest)throw new Error('Migration hash mismatch: '+name+'; preserve history and add a new migration.');continue;}
   await client.query('BEGIN');
   try{await client.query(source);
    if(name==='0001_foundation.sql')await client.query('INSERT INTO portfolio.portfolio_environment(singleton,environment_kind) VALUES(true,$1)',[kind]);
    await client.query('INSERT INTO portfolio.schema_migrations(filename,sha256) VALUES($1,$2)',[name,digest]);await client.query('COMMIT');
    console.log('[portfolio-db] applied '+name);
   }catch(error){try{await client.query('ROLLBACK');}catch{}throw error;}
  }
  const marker=(await client.query('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0]?.environment_kind;
  if(marker!==kind)throw new Error('Isolated database environment marker mismatch; refusing to continue.');
  console.log('[portfolio-db] migration ledger verified ('+entries.length+' files).');
 }finally{try{await client.query('SELECT pg_advisory_unlock(85984110)');}finally{await client.end();}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 await migrateLocal({migrationURL:process.env.PORTFOLIO_MIGRATION_URL,kind:process.env.PORTFOLIO_RUNTIME_ENV??'development'});
}
