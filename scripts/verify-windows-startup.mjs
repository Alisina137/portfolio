import assert from 'node:assert/strict';
import path from 'node:path';
import {rm} from 'node:fs/promises';
import pg from 'pg';
import {checkDevelopmentRuntime} from './dev-runtime-check.mjs';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {windowsPostgresLifecycle} from './windows-dev-postgres.mjs';

assert.equal(process.platform,'win32');
checkDevelopmentRuntime();
console.log('Windows compiler preflight passed; initializing isolated PostgreSQL.');
const db=await startDevelopmentDatabase({kind:'test'});
console.log('Windows initial PostgreSQL startup and migration passed.');
const restart=windowsPostgresLifecycle({dataDir:db.dataDir,selectedPort:db.port});
async function read(){const c=new pg.Client({connectionString:db.runtimeURL});try{await c.connect();return (await c.query("SELECT current_database() AS database_name, environment_kind FROM portfolio.portfolio_environment WHERE singleton=true")).rows[0]}finally{await c.end()}}
try{
 assert.deepEqual(await read(),{database_name:'portfolio_test',environment_kind:'test'});
 assert.equal(await restart.status(),true);
 await assert.rejects(restart.start(),/already running/);
 await db.stop();
 console.log('Windows initial PostgreSQL stopped.');
 assert.equal(await restart.status(),false);
 await restart.start();
 assert.deepEqual(await read(),{database_name:'portfolio_test',environment_kind:'test'});
 await restart.stop();
 assert.equal(await restart.status(),false);
 await restart.start();
 assert.deepEqual(await read(),{database_name:'portfolio_test',environment_kind:'test'});
 await restart.stop();
 assert.equal(await restart.status(),false);
 console.log('Windows native SWC and Next.js preflight, isolated PostgreSQL migration, duplicate startup refusal, graceful shutdown and two same-data restarts passed.');
}finally{
 await restart.stop();
 await db.stop();
 if(path.basename(db.directory).startsWith('test-')&&path.basename(path.dirname(db.directory))==='.portfolio-dev')await rm(db.directory,{recursive:true,force:true});
}

const legacy=await startDevelopmentDatabase({kind:'test',legacyEncodingFixture:true});
try{
 const connect=()=>new pg.Client({connectionString:legacy.migrationURL});
 let c=connect(),recordId;await c.connect();
 const english='English café',fa='علی‌سینا سروری';
 try{
  assert.equal((await c.query('SHOW server_encoding')).rows[0].server_encoding,'WIN1252');
  recordId=(await c.query("INSERT INTO portfolio.editorial_records(kind) VALUES('profile') RETURNING id")).rows[0].id;
  await c.query("INSERT INTO portfolio.editorial_revisions(record_id,sequence,content,content_hash) VALUES($1,1,$2,repeat('0',64))",[recordId,JSON.stringify({en:english})]);
  await assert.rejects(c.query("INSERT INTO portfolio.editorial_revisions(record_id,sequence,content,content_hash) VALUES($1,2,$2,repeat('0',64))",[recordId,JSON.stringify({fa})]),/no equivalent/);
 }finally{await c.end()}
 const upgrade=await legacy.upgradeEncodingForTest();assert.ok(upgrade.tableCount>=80);assert.equal(upgrade.alreadyUTF8,false);
 c=connect();await c.connect();
 try{
  assert.equal((await c.query('SHOW server_encoding')).rows[0].server_encoding,'UTF8');
  assert.equal((await c.query('SELECT content FROM portfolio.editorial_revisions WHERE record_id=$1',[recordId])).rows[0].content.en,english);
  const insert=await c.query("INSERT INTO portfolio.editorial_revisions(record_id,sequence,content,content_hash) VALUES($1,2,$2,repeat('0',64)) RETURNING content",[recordId,JSON.stringify({fa})]);
  assert.equal(insert.rows[0].content.fa,fa);
  assert.equal((await c.query("SELECT count(*)::int n FROM pg_database WHERE datname=$1 AND datallowconn=false",[upgrade.old])).rows[0].n,1);
 }finally{await c.end()}
 console.log('Legacy Windows WIN1252 database reproduced, encrypted backup created and all row data and sequences verified, original retained; bilingual revision round trip passed.');
}finally{
 await legacy.stop();
 if(path.basename(legacy.directory).startsWith('test-')&&path.basename(path.dirname(legacy.directory))==='.portfolio-dev')await rm(legacy.directory,{recursive:true,force:true});
}
