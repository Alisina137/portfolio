// Inherits the existing development server's isolated DB credentials; never starts a cluster.
if(process.env.PORTFOLIO_RUNTIME_ENV!=='development'||process.env.PORTFOLIO_MAIL_MODE!=='local'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw new Error('Local development communication worker only.');
const {runCommunicationLocal}=await import('../lib/server/phase4/runtime.ts');
const {getPool,withTransaction}=await import('../lib/server/db.ts');
const {pruneAnalytics}=await import('../lib/server/phase5/analytics.ts');
const {processQueuedExports}=await import('../lib/server/phase5/exports.ts');
const {runBackupMaintenance}=await import('../lib/server/phase5/backup.ts');
let stopping=false,timer,active=Promise.resolve(),lastMaintenance=0;
async function run(){
 if(stopping)return;
 const maintenance=Date.now()-lastMaintenance>30_000;
 try{await runCommunicationLocal(maintenance);}catch{console.error('[communications] Local processing unavailable. See owner delivery status.');}
 if(maintenance){
  try{await withTransaction(pruneAnalytics);}catch{console.error('[analytics] Bounded retention check unavailable.');}
  try{await processQueuedExports();}catch{console.error('[exports] Local processing unavailable. Review Data exports.');}
  try{await runBackupMaintenance();}catch{console.error('[backup] Local processing unavailable. Review Backup & recovery.');}
  lastMaintenance=Date.now();
 }
 if(!stopping)timer=setTimeout(()=>{active=run()},3000);
}
async function stop(){if(stopping)return;stopping=true;clearTimeout(timer);await active;await getPool().end();process.exitCode=0;}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
active=run();
