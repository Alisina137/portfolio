import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {startConfiguredDevelopment} from './hosted-dev.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mode=process.argv.includes('--production-preview')?'start':'dev';
const port=Number(process.env.PORT??3000);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid Next.js port.');
if(process.env.PORTFOLIO_RUNTIME_ENV==='production')throw new Error('The local development launcher cannot run against production.');
const db=await startConfiguredDevelopment({webPort:port});
console.log(db.hosted?'[portfolio] approved separate hosted development database ready; preview http://localhost:'+port:'[portfolio] isolated PostgreSQL ready on 127.0.0.1:'+db.port+'; preview http://localhost:'+port);
const env={...process.env,...db.env,PORT:String(port)};
delete env.PORTFOLIO_MIGRATION_URL;delete env.DATABASE_URL;
const child=spawn(process.execPath,[path.join(ROOT,'node_modules','next','dist','bin','next'),mode,'--hostname','127.0.0.1','--port',String(port)],{cwd:ROOT,env,stdio:'inherit'});
let finishing=false;
async function finish(code=0){
 if(finishing)return;finishing=true;
 if(!child.killed&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);child.once('exit',()=>{clearTimeout(timer);r();});});}
 await db.stop();process.exitCode=code;
}
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>void finish(0));
child.once('error',()=>void finish(1));child.once('exit',code=>void finish(code??0));
