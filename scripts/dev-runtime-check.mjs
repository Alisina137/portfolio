import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function checkDevelopmentRuntime(){
 // Test the actual compiler in a separate process before opening persistent PG.
 // A partial npm install or broken native module must not strand a DB process.
 const next=path.join(root,'node_modules','next','dist','bin','next');
 const probes=[[next,'--version']];
 if(process.platform==='win32'&&process.arch==='x64'){
  probes.unshift(['-e',"require('@next/swc-win32-x64-msvc')"]);
 }
 for(const args of probes){
  const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',windowsHide:true,timeout:30000});
  if(result.status!==0||result.error){
   const detail=(result.stderr||result.error?.message||'Runtime dependency check failed.').slice(-1200);
   throw new Error('Portfolio dependencies are incomplete or incompatible. PostgreSQL has NOT been started. Stop any existing portfolio server, then run npm ci --include=optional and try again.\n'+detail);
  }
 }
}
