// Private offline verification after Code 7. Production source is read and only
// the resulting verification record is appended; restored data never goes live.
import {createPrivateKey} from 'node:crypto';
import {lstat,readFile,realpath,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {productionDatabaseURL} from '../lib/shared/production-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),[flag,id]=process.argv.slice(2);
if(flag!=='--isolated-code7'||!id||!/^[a-f0-9-]{36}$/.test(id)||process.env.PORTFOLIO_CODE7_RESTORE_VERIFY_APPROVED!=='true'||process.env.NODE_ENV!=='production')throw Error('Explicit production recovery verification approval required.');
productionDatabaseURL(process.env.PORTFOLIO_DATABASE_URL);
const file=path.join(root,'.portfolio-dev','production-owner','archive-private.pem'),info=await lstat(file);if(!info.isFile()||info.size>16384||await realpath(file)!==file)throw Error('Unsafe private recovery key file.');
let pass='';for await(const chunk of process.stdin){pass+=chunk;if(pass.length>1024)throw Error('Passphrase too long');}pass=pass.replace(/\r?\n$/,'');if(pass.length<16)throw Error('Private passphrase required.');
const key=createPrivateKey({key:await readFile(file),passphrase:pass});let target,pool;
try{
 target=await startDevelopmentDatabase({kind:'test'});
 const {getPool}=await import('../lib/server/db.ts');pool=getPool();
 const {verifyIsolatedRestore}=await import('../lib/server/phase5/backup-restore.ts');
 const result=await verifyIsolatedRestore(id,key,target,true);
 console.log('Isolated production archive restore evidence: '+JSON.stringify(result));
}finally{await pool?.end();await target?.stop();if(target&&path.dirname(target.directory)===path.join(root,'.portfolio-dev')&&path.basename(target.directory).startsWith('test-'))await rm(target.directory,{recursive:true,force:true});}
