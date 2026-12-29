import {spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source=await startDevelopmentDatabase({kind:'test',webPort:3000});let target;
try{
 target=await startDevelopmentDatabase({kind:'test',webPort:3000});const keys=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
 const child=spawn(process.execPath,['--conditions=react-server','--import','tsx','--test','tests/phase5-c-integration.ts'],{cwd:root,env:{...process.env,...source.env,PORTFOLIO_BACKUP_DIRECTORY:path.join(source.directory,'archive'),PORTFOLIO_BACKUP_PUBLIC_KEY:keys.publicKey,PORTFOLIO_BACKUP_TEST_PRIVATE_KEY:keys.privateKey,PORTFOLIO_BACKUP_TEST_TARGET:JSON.stringify({migrationURL:target.migrationURL,runtimeURL:target.runtimeURL,directory:target.directory,port:target.port}),PORTFOLIO_BACKUP_TEST_TARGET_ENV:JSON.stringify(target.env)},stdio:'inherit'});
 process.exitCode=await new Promise((resolve,reject)=>{child.once('exit',c=>resolve(c??1));child.once('error',reject)});
}finally{for(const db of [target,source])if(db){await db.stop();if(path.dirname(db.directory)===path.join(root,'.portfolio-dev')&&path.basename(db.directory).startsWith('test-'))await rm(db.directory,{recursive:true,force:true});}}
