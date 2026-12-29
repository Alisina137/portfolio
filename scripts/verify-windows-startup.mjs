import assert from 'node:assert/strict';
import path from 'node:path';
import {rm} from 'node:fs/promises';
import pg from 'pg';
import {checkDevelopmentRuntime} from './dev-runtime-check.mjs';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {windowsPostgresLifecycle} from './windows-dev-postgres.mjs';

assert.equal(process.platform,'win32');
checkDevelopmentRuntime();
const db=await startDevelopmentDatabase({kind:'test'});
const restart=windowsPostgresLifecycle({dataDir:db.dataDir,selectedPort:db.port});
async function read(){const c=new pg.Client({connectionString:db.runtimeURL});try{await c.connect();return (await c.query("SELECT current_database() AS database_name, environment_kind FROM portfolio.portfolio_environment WHERE singleton=true")).rows[0]}finally{await c.end()}}
try{
 assert.deepEqual(await read(),{database_name:'portfolio_test',environment_kind:'test'});
 assert.equal(await restart.status(),true);
 await assert.rejects(restart.start(),/already running/);
 await db.stop();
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
