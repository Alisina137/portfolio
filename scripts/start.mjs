// Production runtime only after separate explicit Code 7 configuration.
// Without that configuration, start a local PostgreSQL-backed production build preview.
import {productionDatabaseURL} from '../lib/shared/production-db.mjs';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if(process.env.PORTFOLIO_RUNTIME_ENV==='production'){
 if(process.env.PORTFOLIO_RELEASE_APPROVED!=='true'||!process.env.PORTFOLIO_DATABASE_URL||!process.env.PORTFOLIO_APP_ORIGIN?.startsWith('https://'))throw new Error('Production launch is not approved/configured.');
 productionDatabaseURL(process.env.PORTFOLIO_DATABASE_URL);
 const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','0.0.0.0','--port',process.env.PORT||'10000'],{cwd:root,stdio:'inherit',env:{...process.env,NODE_ENV:'production'}});
 child.once('exit',c=>{process.exitCode=c??1;});
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>child.kill(sig));
}else{
 const child=spawn(process.execPath,[path.join(root,'scripts','dev.mjs'),'--production-preview'],{cwd:root,env:process.env,stdio:'inherit'});
 child.once('exit',c=>{process.exitCode=c??1;});
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>child.kill(sig));
}
