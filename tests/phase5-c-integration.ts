import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {readFile,writeFile,cp} from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import sharp from 'sharp';
import {Client} from 'pg';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {getPool,withTransaction} from '../lib/server/db';
import {issueActivation,localOutbox} from '../lib/server/auth/private-cli';
import {POST as authEntry} from '../app/api/owner/[action]/route';
import {POST as authAdmin} from '../app/api/admin/[action]/route';
import {GET,POST} from '../app/api/admin/backups/[[...path]]/route';
import {backupStatus,backupArchive,runDailyBackup,runBackupMaintenance,readArchive,checkBackupHealth,type SealedManifest} from '../lib/server/phase5/backup';
import {verifyIsolatedRestore,type RecoveryTarget} from '../lib/server/phase5/backup-restore';
import {openBackup,sha} from '../lib/server/phase5/backup-envelope';
import {backupRetryScope} from '../lib/shared/phase5/backup';
import {stageMedia,completeMedia} from '../lib/server/editorial/media';
import {saveDraft,reviewDraft,publishDraft} from '../lib/server/editorial/content';
import {blankProfile} from '../lib/shared/editorial';
import {digest,encrypt} from '../lib/server/auth/crypto';
import {mutateRetention} from '../lib/server/phase4/retention';
import {retentionHooks} from '../lib/server/phase4/runtime';
import {saveSection,reviewSection,publishSection} from '../lib/server/phase2/sections';
import {policiesDefinition} from '../lib/server/phase2/c';
import {blankPolicies} from '../lib/shared/phase2/c';
import {analyticsConfig,updateAnalytics,readConsent,chooseConsent,acceptEvent} from '../lib/server/phase5/analytics';
import {previewExport,requestExport,processQueuedExports} from '../lib/server/phase5/exports';
const origin='http://localhost:3000',email='backup-owner@test.invalid',password='Synthetic-backup-owner-73!',jar=new Map<string,string>();
const request=(url:string,method='GET',body?:unknown,auth=true,from=origin)=>new Request(origin+url,{method,headers:{origin:from,...(auth?{cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')}:{}),'content-type':'application/json','user-agent':'Chrome/149.0 Linux'},body:body===undefined?undefined:JSON.stringify(body)});
async function decode(r:Response,status:number){const b=await r.json();assert.equal(r.status,status,JSON.stringify(b));for(const c of r.headers.getSetCookie()){const [k,...rest]=c.split(';')[0].split('='),v=rest.join('=');if(v)jar.set(k,v);else jar.delete(k)}return b.data}
const entry=(action:string,body:unknown,status=200)=>authEntry(request('/api/owner/'+action,'POST',body),{params:Promise.resolve({action})}).then(r=>decode(r,status));
const admin=(action:string,body:unknown,status=200)=>authAdmin(request('/api/admin/'+action,'POST',body),{params:Promise.resolve({action})}).then(r=>decode(r,status));
const api=(p:string[],m:'GET'|'POST'='GET',body?:unknown,auth=true,from=origin)=>({GET,POST}[m])(request('/api/admin/backups'+(p.length?'/'+p.join('/'):''),m,body,auth,from),{params:Promise.resolve({path:p})});
after(()=>getPool().end());
test('Phase 5 C exact owner authorization, encrypted snapshot, deduplicated media, actual isolated recovery and quota/incident evidence',async()=>{
 assert.equal(process.env.PORTFOLIO_RUNTIME_ENV,'test');const pool=getPool();const privateKey=Buffer.from(process.env.PORTFOLIO_BACKUP_TEST_PRIVATE_KEY!);delete process.env.PORTFOLIO_BACKUP_TEST_PRIVATE_KEY;
 const target=JSON.parse(process.env.PORTFOLIO_BACKUP_TEST_TARGET!) as RecoveryTarget;
 const realNow=Date.now,frozen=realNow();let advanced=0;Date.now=()=>frozen+advanced;
 try{
  assert.equal((await api([],'GET',undefined,false)).status,401);assert.equal((await api(['retry'],'POST',{},false,'https://other.invalid')).status,403);
  const invitation=await issueActivation(email);await entry('exchange',{purpose:'invitation',token:new URLSearchParams(new URL(invitation).hash.slice(1)).get('token')});const setup=await entry('activation-password',{password,confirm:password});const otp=createOTP(base32.decode(setup.manualKey)),code=async(offset=0)=>otp.hotp(Math.floor(Date.now()/30000)+offset);await entry('verify-factor',{code:await code(-1)});await entry('ack',{stored:true});await entry('sign-in',{email,password,remember:true});assert.equal((await api([])).status,401);await entry('mfa',{code:await code()});
  // Real media pipeline and public profile publication; restore still starts private.
  const md=await stageMedia({kind:'portrait',label:'Synthetic restore media',rights:'Generated test fixture',rightsConfirmed:true});const image=await sharp({create:{width:300,height:250,channels:3,background:'#2579c1'}}).png().toBuffer();const asset=await completeMedia(md.id,image,'image/png','fixture.png',md.version);
  const draft=blankProfile();draft.en={...draft.en,displayName:'Synthetic Backup Fixture',professionalTitle:'Engineer',heroIntroduction:'Synthetic restore only',aboutSummary:'Private backup test'};draft.fa={...draft.fa,displayName:'نمونه آزمون',professionalTitle:'مهندس',heroIntroduction:'آزمون بازیابی',aboutSummary:'نمونه'};draft.portraitId=asset.id;draft.en.portraitAlt='Synthetic portrait';draft.fa.portraitAlt='تصویر نمونه';
  const s=await saveDraft({version:0,content:draft});const rev=s.draft!.id,review=await reviewDraft(s.id!,{version:s.version,revisionId:rev},'synthetic-scope');await publishDraft(s.id!,{version:s.version,revisionId:rev,receipt:review.receipt,proof:'synthetic',reviewed:true},'synthetic-scope',async()=>{});
  // Integrated A/B/C scenario: reviewed policy + active consent, an aggregate
  // counter and exact owner-authorized encrypted export all exist at capture.
  // The isolated restore must retain only eligible aggregate data, never grants
  // or export artifacts, and must force consent off and policy back to draft.
  const policy=blankPolicies();for(const key of ['privacy','consent'] as const)policy[key]={en:{title:key+' local notice',summary:'',body:'Synthetic local privacy and optional analytics policy.'},fa:{title:'سیاست آزمایشی',summary:'',body:'متن آزمایشی محلی برای حفظ حریم خصوصی.'}};policy.reviewedAccuracy=true;
  const pd=await saveSection(policiesDefinition,{version:0,content:policy});const pr=await reviewSection(policiesDefinition,{version:pd.version,revisionId:pd.draft!.id},'synthetic-scope');await publishSection(policiesDefinition,{version:pd.version,revisionId:pd.draft!.id,receipt:pr.receipt,proof:'x'.repeat(43),reviewed:true},'synthetic-scope',async()=>{});
  const cfg=await analyticsConfig();assert.equal(cfg.policyReady,true);await withTransaction(tx=>updateAnalytics(tx,{action:'enable',version:cfg.version,policyRevision:cfg.policyRevision,reviewed:true,proof:'x'.repeat(43)},async()=>{}));
  const consent=await readConsent(null);assert.equal(consent.enabled,true);const allowed=await chooseConsent(null,{choice:'allow',binding:consent.binding!});assert.ok(allowed.token);
  for(let i=0;i<5;i++)await acceptEvent(allowed.token,{locale:'en',surface:'home',metric:'page_view',nonce:randomUUID()});
  const day=new Date().toISOString().slice(0,10),exportRequest=request('/api/admin/exports','POST',{});const exportReview=await previewExport(exportRequest,{scope:'content',from:day,to:day,fields:['kind','locale','content'],purpose:''});
  advanced+=30000;const exportProof=await admin('reauth',{scope:exportReview.scope,password,totp:await code()});const exportJob=await requestExport(request('/api/admin/exports','POST',{}),exportReview.reviewId,exportProof.proof);await processQueuedExports();assert.equal((await pool.query('SELECT state FROM portfolio.export_jobs WHERE id=$1',[exportJob.id])).rows[0].state,'ready');
  // Verified closed privacy record to be purged AFTER capture; unverified draft and raw token excluded.
  const futureTombstone=randomUUID(),unverified=randomUUID();
  const pii='erase-after-backup@example.invalid';
  await pool.query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,state,token_expires_at,verified_at,closed_at) VALUES($1,$2,$3,'delete','en','closed',now(),now()-interval '13 months',now()-interval '13 months')",[futureTombstone,digest('privacy-email',pii),encrypt('privacy:'+futureTombstone,JSON.stringify({email:pii,details:'Synthetic private text'}))]);
  await pool.query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,token_digest,token_expires_at) VALUES($1,$2,$3,'access','en',$4,now()+interval '1 hour')",[unverified,digest('privacy-email','pending@example.invalid'),encrypt('privacy:'+unverified,'{}'),'a'.repeat(64)]);
  // Keep real synthetic verified records through backup, re-key and authenticated recovery.
  const retained={booking:randomUUID(),contact:randomUUID(),privacy:randomUUID(),reply:randomUUID(),email:'retained-fixture@example.invalid'};
  const details={name:'Retained Example',email:retained.email,phone:'+1000000000',company:'Synthetic Co',purpose:'Recovery consultation',budget:{kind:'undecided'},timeline:'undecided',context:null};
  const meeting={instructions:'Retained synthetic meeting',link:'https://example.invalid/meeting'};
  const bookingCipher=encrypt('test:consultation:'+retained.booking+':details',JSON.stringify(details));
  await pool.query("INSERT INTO portfolio.consultations(id,email_digest,private_cipher,meeting_cipher,locale,timezone,mode,start_at,end_at,state,availability_version,verified_at,confirmed_at) VALUES($1,$2,$3,$4,'en','Asia/Kabul','online',now()+interval '3 days',now()+interval '3 days 30 minutes','confirmed',0,now(),now())",[retained.booking,digest('booking-address:test',retained.email),bookingCipher,encrypt('test:consultation:'+retained.booking+':meeting',JSON.stringify(meeting))]);
  await pool.query("INSERT INTO portfolio.consultation_reservations(booking_id,local_date,start_at,end_at,block_end,state) SELECT id,(start_at AT TIME ZONE 'Asia/Kabul')::date,start_at,end_at,end_at+interval '15 minutes','confirmed' FROM portfolio.consultations WHERE id=$1",[retained.booking]);
  const contactPayload={name:details.name,email:retained.email,subject:'Synthetic retained subject',message:'Retained synthetic message',related:null};
  const contactCipher=encrypt('contacts:'+retained.contact,JSON.stringify(contactPayload));
  await pool.query("INSERT INTO portfolio.contact_submissions(id,client_digest,email_digest,payload_digest,payload_cipher,locale,state,is_unread,verified_at,expires_at,reply_draft_cipher) VALUES($1,$2,$3,$4,$5,'en','unread',true,now(),now(),$6)",[retained.contact,digest('contact-client',randomUUID()),digest('contact-email',retained.email),digest('contact-payload',JSON.stringify({locale:'en',...contactPayload})),contactCipher,encrypt('contact-draft:'+retained.contact,JSON.stringify({subject:'Retained draft',text:'Synthetic draft'}))]);
  const retainedOutbox=randomUUID();
  await pool.query("INSERT INTO portfolio.communication_outbox(id,dedup_key,purpose,record_id,record_version,payload_cipher,payload_digest,state,disposition,completed_at) VALUES($1,$2,'contact_reply',$3,1,$4,$5,'accepted','local',now())",[retainedOutbox,'fixture-'+retainedOutbox,retained.contact,encrypt('fixture-never-replayed','Synthetic outbox ciphertext'),digest('test-outbox',retainedOutbox)]);
  await pool.query("INSERT INTO portfolio.message_replies(id,contact_id,contact_version,payload_cipher,outbox_id,state,completed_at) VALUES($1,$2,1,$3,$4,'accepted',now())",[retained.reply,retained.contact,encrypt('contact-reply:'+retained.reply,JSON.stringify({subject:'Retained prior reply',text:'Synthetic accepted reply'})),retainedOutbox]);
  await pool.query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,state,token_expires_at,verified_at) VALUES($1,$2,$3,'access','en','verified',now(),now())",[retained.privacy,digest('privacy-email',retained.email),encrypt('privacy:'+retained.privacy,JSON.stringify({email:retained.email,details:'Retained private request'}))]);
  const first=await decode(await api([]),200);assert.equal(first.lastSuccess,null);assert.equal(first.archiveMode,'local');assert.equal(first.independentArchiveVerified,false);assert.equal(first.canRetry,true);
  const payload={day:first.currentDay,version:first.retryVersion,proof:'x'.repeat(43),confirmed:true};assert.equal((await api(['retry'],'POST',payload)).status,403);
  advanced+=30000;const bad=await admin('reauth',{scope:backupRetryScope(first.currentDay,first.retryVersion+1),password,totp:await code()});assert.equal((await api(['retry'],'POST',{...payload,proof:bad.proof})).status,403);
  advanced+=30000;const proof=await admin('reauth',{scope:backupRetryScope(first.currentDay,first.retryVersion),password,totp:await code()});const backup=await decode(await api(['retry'],'POST',{...payload,proof:proof.proof}),200);assert.equal(backup.state,'verified',JSON.stringify(backup));assert.equal(backup.media,4);assert.ok(backup.newMedia<=4);assert.ok(backup.manifestHash);assert.equal((await api(['retry'],'POST',{...payload,proof:proof.proof})).status,403);
  const a=backupArchive(),sealed=await readArchive(a,'manifest',backup.id,backup.manifestHash);assert.equal(sealed.includes(Buffer.from('Synthetic Backup Fixture')),false);assert.equal(sha(sealed),backup.manifestHash);
  const manifest=JSON.parse(openBackup(privateKey,sealed,'manifest:'+backup.id).toString('utf8')) as SealedManifest;assert.equal(manifest.snapshot.tables.owner_identity,undefined);assert.equal(manifest.snapshot.tables.owner_challenge,undefined);assert.equal(manifest.snapshot.tables.public_snapshots,undefined);assert.equal(manifest.snapshot.tables.export_jobs,undefined);assert.equal(manifest.snapshot.tables.analytics_consent_grants,undefined);assert.equal(manifest.snapshot.tables.analytics_event_receipts,undefined);assert.equal(manifest.snapshot.tables.analytics_config[0].enabled,true);assert.equal(Number(manifest.snapshot.tables.analytics_aggregate_metrics[0].tally),5);assert.equal(manifest.snapshot.tables.privacy_requests.some(r=>r.id===unverified),false);assert.equal(manifest.snapshot.tables.privacy_requests[0].token_digest,null);
  assert.equal((await backupStatus()).integrity,'verified');assert.equal((await checkBackupHealth()).code,'backup_local_verified');assert.ok(Date.parse(backup.expiresAt)-Date.parse(backup.startedAt)>=29*86400000);
  await withTransaction(tx=>mutateRetention(tx,{id:futureTombstone,kind:'privacy_request',version:1,action:'purge'},retentionHooks));
  // Wrong key and source-as-target rejection; independent target physically rebuilt and compared.
  await assert.rejects(verifyIsolatedRestore(backup.id,privateKey,{...target,port:Number(new URL(process.env.PORTFOLIO_DATABASE_URL!).port)}),/recovery_target_rejected/);
  const wrong=generateKeyPairSync('rsa',{modulusLength:3072,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});await assert.rejects(verifyIsolatedRestore(backup.id,Buffer.from(wrong.privateKey),target),/recovery_key_mismatch/);
  const originalArchive=process.env.PORTFOLIO_BACKUP_DIRECTORY!,copyArchive=path.join(path.dirname(originalArchive),'archive-copy');await cp(originalArchive,copyArchive,{recursive:true,errorOnExist:true,force:false});process.env.PORTFOLIO_BACKUP_DIRECTORY=copyArchive;const restored=await verifyIsolatedRestore(backup.id,privateKey,target);process.env.PORTFOLIO_BACKUP_DIRECTORY=originalArchive;assert.equal(restored.passed,true);assert.equal(restored.media,4);assert.ok(restored.tombstones>=1);assert.ok(restored.permissionChecks>=8);assert.ok(restored.durationMs>0);console.log('Isolated recovery measured duration: '+restored.durationMs+' ms; verified rows: '+restored.rows+'; media: '+restored.media);assert.equal((await backupStatus()).restore?.state,'passed');
  const t=new Client({connectionString:target.runtimeURL});await t.connect();try{assert.equal((await t.query('SELECT state,published_revision_id FROM portfolio.editorial_records')).rows[0].state,'draft');assert.equal((await t.query('SELECT count(*)::int n FROM portfolio.privacy_requests WHERE id=$1',[futureTombstone])).rows[0].n,0);assert.equal((await t.query('SELECT count(*)::int n FROM portfolio.owner_identity')).rows[0].n,0);assert.equal((await t.query('SELECT enabled FROM portfolio.analytics_config WHERE singleton')).rows[0].enabled,false);assert.equal(Number((await t.query('SELECT tally FROM portfolio.analytics_aggregate_metrics')).rows[0].tally),5);assert.equal((await t.query('SELECT count(*)::int n FROM portfolio.analytics_consent_grants')).rows[0].n,0);assert.equal((await t.query('SELECT count(*)::int n FROM portfolio.export_jobs')).rows[0].n,0);assert.equal((await t.query('SELECT count(*)::int n FROM portfolio.retention_ledger WHERE record_id=$1',[futureTombstone])).rows[0].n,1);assert.notEqual((await t.query('SELECT private_cipher FROM portfolio.consultations WHERE id=$1',[retained.booking])).rows[0].private_cipher,bookingCipher);assert.notEqual((await t.query('SELECT payload_cipher FROM portfolio.contact_submissions WHERE id=$1',[retained.contact])).rows[0].payload_cipher,contactCipher);assert.equal((await t.query('SELECT state FROM portfolio.consultation_reservations WHERE booking_id=$1',[retained.booking])).rows[0].state,'confirmed');}finally{await t.end();}
  // Exercise the actual one-time owner re-bootstrap path in a separate process
  // pointed at the disposable recovered target, never the source.
  const targetEnv=JSON.parse(process.env.PORTFOLIO_BACKUP_TEST_TARGET_ENV!) as NodeJS.ProcessEnv;
  const child=spawn(process.execPath,['--conditions=react-server','--import','tsx','tests/phase5-c-restore-owner.ts'],{env:{...process.env,...targetEnv,PORTFOLIO_BACKUP_DIRECTORY:path.join(target.directory,'archive'),PORTFOLIO_BACKUP_TEST_TARGET:undefined,PORTFOLIO_BACKUP_TEST_TARGET_ENV:undefined,PORTFOLIO_BACKUP_TEST_RETAINED:JSON.stringify(retained)},stdio:'inherit'});
  const result=await new Promise<number>((resolve,reject)=>{child.once('exit',c=>resolve(c??1));child.once('error',reject)});assert.equal(result,0);assert.equal((await pool.query('SELECT private_cipher FROM portfolio.consultations WHERE id=$1',[retained.booking])).rows[0].private_cipher,bookingCipher);assert.equal((await pool.query('SELECT payload_cipher FROM portfolio.contact_submissions WHERE id=$1',[retained.contact])).rows[0].payload_cipher,contactCipher);
  assert.equal((await pool.query('SELECT state FROM portfolio.editorial_records')).rows[0].state,'published');await assert.rejects(pool.query("UPDATE portfolio.backup_manifests SET manifest_hash=repeat('a',64) WHERE id=$1",[backup.id]));
  // Advance only JS calendar to exercise next UTC daily slot with unchanged media.
  const RealDate=Date;const next=+new RealDate()+86400000;
  function dateAt(ms:number){const Fake=function(...args:unknown[]){return Reflect.construct(RealDate,args.length?args:[ms])};Object.setPrototypeOf(Fake,RealDate);Fake.prototype=RealDate.prototype;Object.defineProperty(Fake,'now',{value:()=>ms});return Fake as unknown as DateConstructor;}
  try{globalThis.Date=dateAt(next);const second=await runDailyBackup();assert.equal(second?.state,'verified',JSON.stringify(second));assert.equal(second?.newMedia,0);assert.equal(second?.media,4);
   globalThis.Date=dateAt(next+86400000);
   process.env.PORTFOLIO_BACKUP_QUOTA_BYTES='1024';const failure=await runDailyBackup();assert.equal(failure?.state,'failed');assert.equal(failure?.code,'backup_quota_full');assert.equal((await checkBackupHealth()).code,'backup_quota_full');await runBackupMaintenance();await runBackupMaintenance();const notices=(await pool.query("SELECT count(*)::int n FROM portfolio.backup_alert_notices n JOIN portfolio.operational_alerts a ON a.id=n.alert_id WHERE a.provider='backup' AND n.safe_code='backup_quota_full'")).rows[0];assert.equal(notices.n,1);await localOutbox(process.env.PORTFOLIO_MAIL_SINK_DIRECTORY!);assert.ok((await backupStatus()).noticeCounts.accepted>=1);
  }finally{globalThis.Date=RealDate;delete process.env.PORTFOLIO_BACKUP_QUOTA_BYTES;}
  // Corrupted encrypted object fails refresh integrity and is never presented as healthy.
  const blob=manifest.mediaObjects[0];const f=path.join(a.root,'objects',blob.objectId+'.pba');const bytes=await readFile(f);bytes[bytes.length-1]^=1;await writeFile(f,bytes);assert.equal((await backupStatus()).integrity,'failed');assert.equal((await checkBackupHealth()).code,'backup_integrity_failed');
 }finally{Date.now=realNow;privateKey.fill(0)}
});
