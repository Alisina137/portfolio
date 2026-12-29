import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {checkDevelopmentRuntime} from './dev-runtime-check.mjs';
import {startConfiguredDevelopment} from './hosted-dev.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mode=process.argv.includes('--production-preview')?'start':'dev';
const port=Number(process.env.PORT??3000);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid Next.js port.');
if(process.env.PORTFOLIO_RUNTIME_ENV==='production')throw new Error('The local development launcher cannot run against production.');
checkDevelopmentRuntime();
const db=await startConfiguredDevelopment({webPort:port});
console.log(db.hosted?'[portfolio] approved separate hosted development database ready; preview http://localhost:'+port:'[portfolio] isolated PostgreSQL ready on 127.0.0.1:'+db.port+'; preview http://localhost:'+port);
const env={...process.env,...db.env,PORT:String(port)};
delete env.PORTFOLIO_MIGRATION_URL;delete env.DATABASE_URL;
const child=spawn(process.execPath,[path.join(ROOT,'node_modules','next','dist','bin','next'),mode,'--hostname','127.0.0.1','--port',String(port)],{cwd:ROOT,env,stdio:'inherit'});
// Use the already-open isolated local DB and local mail directory. Do not
// launch a second PostgreSQL instance or an unattended real/hosted mail sender.
const worker=!db.hosted&&env.PORTFOLIO_RUNTIME_ENV==='development'&&env.PORTFOLIO_MAIL_MODE==='local'
 ?spawn(process.execPath,['--conditions=react-server','--import','tsx',path.join(ROOT,'scripts','communication-local.mjs')],{cwd:ROOT,env,stdio:'inherit'}):null;
let finishing=false;
worker?.once('error',()=>{if(!finishing)console.warn('[portfolio] Local communication worker unavailable; use the private Delivery & jobs screen.')});
worker?.once('exit',code=>{if(!finishing&&code!==0)console.warn('[portfolio] Local communication worker stopped; use the private Delivery & jobs screen.')});
async function stopChild(process){
 if(!process||process.exitCode!==null||process.signalCode!==null)return;
 await new Promise(resolve=>{const timer=setTimeout(()=>{if(process.exitCode===null&&!process.signalCode)process.kill('SIGKILL');resolve()},5000);process.once('exit',()=>{clearTimeout(timer);resolve()});process.kill('SIGTERM')});
}
async function finish(code=0){
 if(finishing)return;finishing=true;
 // Wait for both children before closing the database, including Windows Ctrl+C.
 await Promise.all([stopChild(child),stopChild(worker)]);
 try{await db.stop();process.exitCode=code;}catch(error){console.error('[portfolio] Graceful local database shutdown failed:',error.message);process.exitCode=1;}
}
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>void finish(0));
child.once('error',()=>void finish(1));child.once('exit',code=>void finish(code??0));
