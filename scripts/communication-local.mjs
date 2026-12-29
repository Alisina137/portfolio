// Inherits the existing development server's isolated DB credentials; never starts a cluster.
if(process.env.PORTFOLIO_RUNTIME_ENV!=='development'||process.env.PORTFOLIO_MAIL_MODE!=='local'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw new Error('Local development communication worker only.');
const {runCommunicationLocal}=await import('../lib/server/phase4/runtime.ts');
const {getPool}=await import('../lib/server/db.ts');
let stopping=false,timer,active=Promise.resolve(),lastMaintenance=0;
async function run(){
 if(stopping)return;
 try{const maintenance=Date.now()-lastMaintenance>30_000;await runCommunicationLocal(maintenance);if(maintenance)lastMaintenance=Date.now();}catch{console.error('[communications] Local processing unavailable. See owner delivery status.');}
 if(!stopping)timer=setTimeout(()=>{active=run()},3000);
}
async function stop(){if(stopping)return;stopping=true;clearTimeout(timer);await active;await getPool().end();process.exitCode=0;}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
active=run();
