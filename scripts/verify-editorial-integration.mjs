import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {rm} from 'node:fs/promises';
import {startDevelopmentDatabase} from './dev-db.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const db=await startDevelopmentDatabase({kind:'test',webPort:3000});
try{
 const child=spawn(process.execPath,['--conditions=react-server','--import','tsx','--test',path.join(ROOT,'tests','editorial-auth-integration.ts')],{cwd:ROOT,env:{...process.env,...db.env},stdio:'inherit'});
 process.exitCode=await new Promise((resolve,reject)=>{child.once('exit',c=>resolve(c??1));child.once('error',reject)});
}finally{await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})}
