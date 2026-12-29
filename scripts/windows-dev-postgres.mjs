import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ctl=path.join(root,'node_modules','@embedded-postgres','windows-x64','native','bin','pg_ctl.exe');

// PostgreSQL must shut down via its own fast-shutdown protocol on Windows.
// embedded-postgres.stop() uses an asynchronous taskkill /f /t and can leave
// fork children holding the shared memory mapping after the parent exits.
export function windowsPostgresLifecycle({dataDir,selectedPort}){
 if(process.platform!=='win32'||process.arch!=='x64')throw new Error('Windows PostgreSQL lifecycle requires the x64 Windows binary.');
 const directory=path.resolve(dataDir),log=path.join(path.dirname(directory),'postgres-startup.log');
 if(!Number.isInteger(selectedPort)||selectedPort<1024||selectedPort>65535)throw new Error('Invalid isolated PostgreSQL port.');
 let owned=false;
 // A descendant may inherit pipe handles on Windows; wait for pg_ctl itself,
// not for every descendant to release a captured stdout/stderr pipe.
 const command=(...args)=>new Promise((resolve,reject)=>{
  const child=spawn(ctl,['-D',directory,...args],{windowsHide:true,stdio:'ignore'});
  child.once('error',reject);
  child.once('exit',(code,signal)=>code===0?resolve():reject(Object.assign(new Error('pg_ctl exited: '+(signal??code)),{code})));
 });
 async function status(){
  try{await command('status');return true}
  catch(e){if(e.code===3)return false;throw new Error('Cannot inspect the local PostgreSQL cluster. Check the installed dependencies and directory permissions.',{cause:e})}
 }
 async function start(){
  if(await status())throw new Error('Portfolio PostgreSQL is already running. Close the other portfolio development or owner CLI session before starting again.');
  const flags='-p '+selectedPort+' -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c log_statement=none';
  try{await command('start','-l',log,'-o',flags,'-w','-t','60');owned=true}
  catch(e){
   // No removal of lock files, databases, or forced termination of other processes.
   const detail=await readFile(log,'utf8').catch(()=>'');
   const errors=detail.split(/\r?\n/).filter(line=>/FATAL|PANIC|ERROR|could not|permission denied/i.test(line)).slice(-4).join(' ').slice(0,800);
   throw new Error('Isolated PostgreSQL did not start: '+(errors||'pg_ctl startup failed.')+' Close other portfolio sessions. For an orphaned shared-memory block, restart Windows once, then run the updated launcher. Do not delete database files.',{cause:e})
  }
 }
 async function stop(){
  if(!owned)return;
  if(await status())await command('stop','-m','fast','-w','-t','60');
  owned=false;
 }
 return {start,stop,status};
}
