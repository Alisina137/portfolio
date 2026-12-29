// Owner-only offline-key procedure. Stop the local dev server first.
// Never copy credentials or archives to a production target.
import {readFile,rm,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [flag,keyPath,backupId]=process.argv.slice(2);
if(flag!=='--isolated-test'||!keyPath)throw new Error('Usage: node --conditions=react-server --import tsx scripts/backup-restore-local.mjs --isolated-test <private-key-file> [backup-id]');
if(process.env.PORTFOLIO_RUNTIME_ENV==='production'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw new Error('Local isolated restore only.');
const keyFile=path.resolve(keyPath);const info=await lstat(keyFile);
if(!info.isFile()||info.size>16384||await realpath(keyFile)!==keyFile)throw new Error('Invalid recovery key file.');
const key=await readFile(keyFile);let source,target,pool;
try{
 source=await startDevelopmentDatabase({kind:'development'});Object.assign(process.env,source.env);
 const {getPool}=await import('../lib/server/db.ts');pool=getPool();
 const {verifyIsolatedRestore}=await import('../lib/server/phase5/backup-restore.ts');
 const {runDailyBackup}=await import('../lib/server/phase5/backup.ts');
 let exact=backupId??(await pool.query("SELECT id FROM portfolio.backup_manifests WHERE state='verified' AND expires_at>now() ORDER BY day DESC LIMIT 1")).rows[0]?.id;
 if(!exact){const b=await runDailyBackup();if(b?.state!=='verified')throw new Error('A verified encrypted backup is required.');exact=b.id;}
 target=await startDevelopmentDatabase({kind:'test'});const result=await verifyIsolatedRestore(exact,key,target);
 console.log('[portfolio recovery] Verified isolated recovery evidence:',JSON.stringify(result));console.log('[portfolio recovery] Disposable target is removed. No active database changed, no mail replayed; no production restore authorized.');
}catch(e){console.error('[portfolio recovery] '+(e instanceof Error&&/^recovery_[a-z_]{1,60}$/.test(e.message)?e.message:'Verification unavailable or rejected. Review private evidence.'));process.exitCode=1}
finally{key.fill(0);await pool?.end();await target?.stop();if(target&&path.basename(target.directory).startsWith('test-')&&path.dirname(target.directory)===path.join(root,'.portfolio-dev'))await rm(target.directory,{recursive:true,force:true});await source?.stop();}
