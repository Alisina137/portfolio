import 'server-only';
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {localOutbox} from '../auth/private-cli';
import {checkDatabase,getPool,withTransaction} from '../db';
import {runtimeEnvironment} from '../config';
import {productionJobsReady} from '@/lib/shared/production-providers';
import {AppError} from '../http';
import {communicationStillCurrent,expireConsultations,purgeConsultation,lockBookingCapacity} from './consultations';
import {contactCommunicationStillCurrent,applyContactCommunicationOutcome,purgeContact} from './contacts';
import {communicationMode,drainCommunications,drainProductionOwnerMail,reviewCommunication,pruneScrubbedLocalMail,type CurrentCheck} from './communications';
import {privacyCommunicationStillCurrent,purgeUnverified} from './retention';
import {pruneAnalytics} from '../phase5/analytics';
import {processQueuedExports} from '../phase5/exports';
import {runBackupMaintenance} from '../phase5/backup';
export const retentionHooks={purgeConsultation,purgeContact,lockBookingCapacity};
export const currentCommunication:CurrentCheck=async(tx,input)=>input.purpose.startsWith('booking_')?communicationStillCurrent(tx,input):input.purpose.startsWith('contact_')?contactCommunicationStillCurrent(tx,input):privacyCommunicationStillCurrent(tx,input);
export {applyContactCommunicationOutcome};
export async function runCommunicationLocal(maintenance=true){
 await checkDatabase();
 if(!['development','test'].includes(runtimeEnvironment())||communicationMode()!=='local'||process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')throw new AppError('FORBIDDEN','communications.localOnly');
 try{
 let legacyCount=0,legacyFailure=false;
 if(maintenance){await withTransaction(async tx=>{await expireConsultations(tx);await purgeUnverified(tx,retentionHooks);});
  // Preserve the existing owner reset/email-change format and private sink. Never start a second cluster.
  try{legacyCount=await localOutbox(process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!);}catch{legacyFailure=true;console.error('[communications] Owner local email sink unavailable. Review delivery health; no real email was sent.');}
 }
 const n=legacyCount+await drainCommunications({check:currentCommunication,hook:applyContactCommunicationOutcome,limit:25});
 await pruneScrubbedLocalMail();await getPool().query("INSERT INTO portfolio.communication_runtime_health(singleton,mode,state,checked_at,processed) VALUES(true,'local',$1,now(),$2) ON CONFLICT(singleton) DO UPDATE SET mode='local',state=EXCLUDED.state,checked_at=now(),processed=EXCLUDED.processed",[legacyFailure?'failed':'completed',n]);return n;
 }catch(e){await getPool().query("INSERT INTO portfolio.communication_runtime_health(singleton,mode,state,checked_at,processed) VALUES(true,'local','failed',now(),0) ON CONFLICT(singleton) DO UPDATE SET mode='local',state='failed',checked_at=now(),processed=0").catch(()=>{});throw e;}
}
const scheduledAuthEnabled=()=>productionJobsReady()||runtimeEnvironment()==='development'&&process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'&&process.env.PORTFOLIO_NEON_JOBS_DEV_APPROVED==='true';
const scheduledEnabled=()=>scheduledAuthEnabled()&&communicationMode()==='gmail';
export async function runScheduledCommunication(slot:Date){
 await checkDatabase();if(!scheduledEnabled())throw new AppError('FORBIDDEN','communications.scheduleDisabled');
 const lease=randomUUID();const started=await withTransaction(async tx=>(await tx.query("INSERT INTO portfolio.communication_job_runs(slot,state,lease_id,lease_until) VALUES($1,'running',$2,now()+interval '15 minutes') ON CONFLICT(slot) DO NOTHING RETURNING slot",[slot,lease])).rowCount);
 if(!started)return {processed:0,duplicate:true};
 try{
  await withTransaction(async tx=>{await expireConsultations(tx);await purgeUnverified(tx,retentionHooks);});
  await withTransaction(pruneAnalytics);await processQueuedExports();
  const processed=await drainProductionOwnerMail()+await drainCommunications({check:currentCommunication,hook:applyContactCommunicationOutcome});
  if(runtimeEnvironment()==='production')await runBackupMaintenance();
  await getPool().query("UPDATE portfolio.communication_job_runs SET state='completed',finished_at=now(),processed=$3 WHERE slot=$1 AND lease_id=$2",[slot,lease,processed]);
  return {processed,duplicate:false};
 }catch{await getPool().query("UPDATE portfolio.communication_job_runs SET state='failed',finished_at=now() WHERE slot=$1 AND lease_id=$2",[slot,lease]);throw new AppError('UNAVAILABLE','communications.jobFailed');}
}
export function validateScheduledForward(request:Request,input:unknown,now=Date.now()){
 const secret=process.env.PORTFOLIO_NEON_JOB_SECRET;if(!scheduledAuthEnabled()||!secret||secret.length<32)throw new AppError('FORBIDDEN','communications.scheduleDisabled');
 if(!input||typeof input!=='object')throw new AppError('INVALID_INPUT','communications.invalid');const {scheduledAt,invocationId}=input as {scheduledAt:unknown,invocationId:unknown};
 if(typeof scheduledAt!=='string'||typeof invocationId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(invocationId))throw new AppError('INVALID_INPUT','communications.invalid');
 const t=new Date(scheduledAt);
 if(!Number.isFinite(+t)||![7,37].includes(t.getUTCMinutes())||t.getUTCSeconds()!==0||t.getUTCMilliseconds()!==0||+t>now+60_000||now-+t>10*60_000)throw new AppError('INVALID_INPUT','communications.slotInvalid');
 const supplied=request.headers.get('x-portfolio-job-signature')??'',expected=createHmac('sha256',secret).update(scheduledAt+'\n'+invocationId).digest('hex');
 if(!/^[a-f0-9]{64}$/.test(supplied)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))throw new AppError('FORBIDDEN','communications.jobUnauthorized');return t;
}
export async function getJobStatus(){
 const r=(await getPool().query("SELECT slot,state,started_at,finished_at,lease_until,processed FROM portfolio.communication_job_runs ORDER BY slot DESC LIMIT 1")).rows[0];
 const local=(await getPool().query('SELECT mode,state,checked_at,processed FROM portfolio.communication_runtime_health WHERE singleton=true')).rows[0];
 return {local:local?{state:local.state,checkedAt:local.checked_at.toISOString(),processed:local.processed,stale:Date.now()-+local.checked_at>60_000}:null,configured:scheduledAuthEnabled(),last:r?{slot:r.slot.toISOString(),state:r.state==='running'&&+r.lease_until<Date.now()?'failed':r.state,startedAt:r.started_at.toISOString(),finishedAt:r.finished_at?.toISOString()??null,processed:r.processed,stale:Date.now()-+r.slot>60*60*1000}:null};
}
