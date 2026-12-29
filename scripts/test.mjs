import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readdir,rm} from 'node:fs/promises';
import {startDevelopmentDatabase} from './dev-db.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const db=await startDevelopmentDatabase({kind:'test',webPort:3000});
try {
 const tests=(await readdir(path.join(ROOT,'tests'))).filter(n=>/\.test\.(ts|tsx|mjs)$/.test(n)).map(n=>path.join(ROOT,'tests',n));
 if(!tests.length)throw new Error('No applicable verification tests found.');
 const child=spawn(process.execPath,['--conditions=react-server','--import','tsx','--test','--test-concurrency=1',...tests],{cwd:ROOT,env:{...process.env,...db.env},stdio:'inherit'});
 process.exitCode=await new Promise((r,j)=>{child.once('exit',c=>r(c??1));child.once('error',j);});
}finally{
 await db.stop();
 // Only remove the fresh per-run test cluster, never the persistent development cluster or any external data.
 if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});
}
