import 'server-only';
import {randomUUID,createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import QRCode from 'qrcode';
import sharp from 'sharp';
import {storage} from '../editorial/storage';
import {getPool,withTransaction,checkDatabase} from '../db';
import {AppError} from '../http';
import {configuredOrigin,runtimeEnvironment} from '../config';
import {ENTRY_COOKIE,SESSION_COOKIE,cookieToken,ownerFromHeaders,requireFreshOwner,requireOwner,unauth} from '../owner-auth';
import {checkedEmail,checkedPassword,hashPassword,randomToken,digest,encrypt,decrypt,newFactor,otpUri,acceptedStep,newRecoveryCodes,recoveryDigest} from './crypto';
import {checkBetterCredential} from './better';
import {reauthModeForScope,reauthModeSchema,reauthPolicyScope,type ReauthMode,type ReauthPolicy} from '@/lib/shared/reauth-policy';
type Body=Record<string,unknown>;
type Purpose='invitation'|'activation'|'password'|'repair'|'reset'|'reset-link'|'email-link'|'fresh'|'replace-factor'|'rotate-codes';
type Identity={id:string;email:string;auth_user_id:string|null;status:'invited'|'active'|'repair';epoch:number;version:number};
type Challenge={id:string;owner_id:string;purpose:Purpose;stage:string;epoch:number;attempts:number;session_id:string|null;remembered:boolean;staged_hash:string|null;factor_cipher:string|null;verified_step:number|null;pending_email_cipher:string|null};
export type CookieUpdate={name:string;value:string;seconds:number;path:string};
type Result={data:unknown;cookies?:CookieUpdate[]};
const invalid=()=>new AppError('UNAUTHORIZED','security.invalidOrExpired');
const bad=()=>new AppError('INVALID_INPUT','form.invalid');
const conflict=()=>new AppError('CONFLICT','security.stateChanged');
const fresh=()=>new AppError('FORBIDDEN','security.freshProofRequired');
const out=(data:unknown,cookies?:CookieUpdate[]):Result=>({data,cookies});
const entry=(value:string,seconds:number):CookieUpdate=>({name:ENTRY_COOKIE(),value,seconds,path:'/api/owner'});
const session=(value:string,seconds:number):CookieUpdate=>({name:SESSION_COOKIE(),value,seconds,path:'/'});
function object(value:unknown):Body{if(!value||Array.isArray(value)||typeof value!=='object')throw bad();return value as Body;}
function token(value:unknown){if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw invalid();return value;}
function password(value:unknown){if(typeof value!=='string'||!value||Buffer.byteLength(value)>512)throw invalid();return value;}
function nameField(value:unknown){if(typeof value!=='string'||!value.trim()||value.trim().length>100||/[\u0000-\u001f]/.test(value))throw bad();return value.trim();}
function uuid(value:unknown){if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw bad();return value;}
function scope(value:unknown){if(typeof value!=='string'||!/^[a-z][a-z0-9_.:-]{0,219}$/i.test(value))throw bad();return value;}
function pgInterval(seconds:number){return seconds+' seconds';}
async function audit(tx:PoolClient,action:string,code:string,owner:string|null=null,restricted=false){await tx.query('INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES($1,$2,$3,$4,$5)',[restricted?'restricted':'owner',action,owner,code,randomUUID()]);}
async function identity(tx:PoolClient,lock=true){return (await tx.query<Identity>('SELECT id,email,auth_user_id,status,epoch,version FROM portfolio.owner_identity WHERE singleton=true'+(lock?' FOR UPDATE':''))).rows[0]??null;}
async function createChallenge(tx:PoolClient,o:Identity,purpose:Purpose,stage:string,seconds:number,opts:{sessionId?:string;scope?:string;remembered?:boolean;pending?:string;factor?:string}={}){
 const t=randomToken();const r=await tx.query<{id:string}>('INSERT INTO portfolio.owner_challenge(owner_id,digest,purpose,stage,epoch,expires_at,session_id,exact_scope,remembered,pending_email_cipher,factor_cipher) VALUES($1,$2,$3,$4,$5,now()+$6::interval,$7,$8,$9,$10,$11) RETURNING id',[o.id,digest('challenge',t),purpose,stage,o.epoch,pgInterval(seconds),opts.sessionId??null,opts.scope??null,opts.remembered??false,opts.pending??null,opts.factor??null]);return {token:t,id:r.rows[0].id};
}
async function getChallenge(tx:PoolClient,o:Identity,t:string|null,purpose:Purpose|Purpose[],stage?:string,sessionId?:string){if(!t)throw invalid();const purposes=Array.isArray(purpose)?purpose:[purpose];
 const ch=(await tx.query<Challenge>(`SELECT * FROM portfolio.owner_challenge WHERE digest=$1 AND owner_id=$2 AND epoch=$3 AND purpose=ANY($4::text[]) AND consumed_at IS NULL AND expires_at>now() AND attempts<5 FOR UPDATE`,[digest('challenge',t),o.id,o.epoch,purposes])).rows[0];if(!ch||(stage&&ch.stage!==stage)||(sessionId&&ch.session_id!==sessionId))throw invalid();return ch;
}
async function spend(tx:PoolClient,id:string){await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now(),staged_hash=NULL,factor_cipher=NULL,pending_email_cipher=NULL WHERE id=$1",[id]);}
async function failed(tx:PoolClient,id:string){await tx.query("UPDATE portfolio.owner_challenge SET attempts=LEAST(attempts+1,5),consumed_at=CASE WHEN attempts>=4 THEN now() ELSE consumed_at END WHERE id=$1",[id]);}
async function revokeAll(tx:PoolClient,o:Identity,status:'active'|'repair'='active'){const updated=await tx.query<{epoch:number}>("UPDATE portfolio.owner_identity SET epoch=epoch+1,version=version+1,status=$2 WHERE id=$1 RETURNING epoch",[o.id,status]);await tx.query("UPDATE portfolio.owner_session SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL",[o.id]);await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now(),staged_hash=NULL,factor_cipher=NULL,pending_email_cipher=NULL WHERE owner_id=$1 AND consumed_at IS NULL",[o.id]);await tx.query('DELETE FROM portfolio.ba_session WHERE "userId"=$1',[o.auth_user_id]);return {...o,epoch:updated.rows[0].epoch,status};}
async function rate(name:string,subject:string,max:number,seconds:number){const d=digest('rate:'+name,subject);
 const n=await withTransaction(async tx=>{
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[name+':'+d]);
  await tx.query('DELETE FROM portfolio.rate_buckets WHERE scope=$1 AND subject_digest=$2 AND expires_at<now()',[name,d]);
  const previous=(await tx.query<{total:number}>("SELECT COALESCE(sum(counter),0)::int AS total FROM portfolio.rate_buckets WHERE scope=$1 AND subject_digest=$2 AND window_start>=date_trunc('minute',now()-$3::interval)",[name,d,pgInterval(seconds)])).rows[0].total;
  await tx.query("INSERT INTO portfolio.rate_buckets(scope,subject_digest,window_start,counter,expires_at) VALUES($1,$2,date_trunc('minute',now()),1,now()+$3::interval) ON CONFLICT(scope,subject_digest,window_start) DO UPDATE SET counter=portfolio.rate_buckets.counter+1",[name,d,pgInterval(seconds*2)]);return previous+1;});
 if(n>max)throw new AppError('RATE_LIMITED','security.tryLater',{retryAfter:seconds});
}
function source(request:Request){/* Only a deliberately configured trusted single ingress may supply an address. Local dev uses a single bucket. */return runtimeEnvironment()==='production'&&process.env.PORTFOLIO_TRUST_PROXY==='true'?(request.headers.get('x-forwarded-for')??'unknown').split(',').at(-1)!.trim().slice(0,128):'local';}
async function activeFactor(tx:PoolClient,o:Identity,code:unknown){
 const f=(await tx.query<{secret_cipher:string;last_step:string}>('SELECT secret_cipher,last_step FROM portfolio.owner_factor WHERE owner_id=$1 FOR UPDATE',[o.id])).rows[0];if(!f)return false;
 const step=await acceptedStep(decrypt('factor:'+o.id,f.secret_cipher),code,Number(f.last_step));if(step===null)return false;
 await tx.query('UPDATE portfolio.owner_factor SET last_step=$2 WHERE owner_id=$1',[o.id,step]);return true;
}
async function factorView(o:Identity,cipher:string){const uri=otpUri(decrypt('factor:'+o.id,cipher),o.email);const qr=await QRCode.toDataURL(uri,{type:'image/png',width:224,margin:3,errorCorrectionLevel:'M'});return {qr,manualKey:new URL(uri).searchParams.get('secret')};}
async function newStageFactor(tx:PoolClient,o:Identity,ch:Challenge){const cipher=encrypt('factor:'+o.id,newFactor());await tx.query("UPDATE portfolio.owner_challenge SET stage='factor',factor_cipher=$2,expires_at=LEAST(expires_at,now()+interval '10 minutes') WHERE id=$1",[ch.id,cipher]);return factorView(o,cipher);}
async function issueCodes(tx:PoolClient,o:Identity,ch:Challenge){
 const codes=newRecoveryCodes();const gen=(await tx.query<{generation:number}>('SELECT COALESCE(max(generation),0)+1 AS generation FROM portfolio.owner_recovery_code WHERE owner_id=$1',[o.id])).rows[0].generation;
 for(const code of codes)await tx.query('INSERT INTO portfolio.owner_recovery_code(owner_id,digest,generation,pending_challenge) VALUES($1,$2,$3,$4)',[o.id,recoveryDigest(code),gen,ch.id]);
 await tx.query("UPDATE portfolio.owner_challenge SET stage='codes' WHERE id=$1",[ch.id]);return codes;
}
async function commitCodes(tx:PoolClient,o:Identity,ch:Challenge){const r=await tx.query('UPDATE portfolio.owner_recovery_code SET used_at=COALESCE(used_at,now()) WHERE owner_id=$1 AND pending_challenge IS DISTINCT FROM $2',[o.id,ch.id]);const next=await tx.query('UPDATE portfolio.owner_recovery_code SET pending_challenge=NULL WHERE owner_id=$1 AND pending_challenge=$2 AND used_at IS NULL',[o.id,ch.id]);if(next.rowCount!==10)throw conflict();}
async function verifyStaged(tx:PoolClient,o:Identity,ch:Challenge,code:unknown){if(!ch.factor_cipher)throw invalid();const step=await acceptedStep(decrypt('factor:'+o.id,ch.factor_cipher),code);if(step===null){await failed(tx,ch.id);return null;}
 await tx.query('UPDATE portfolio.owner_challenge SET verified_step=$2 WHERE id=$1',[ch.id,step]);return issueCodes(tx,o,ch);
}
async function commitFactor(tx:PoolClient,o:Identity,ch:Challenge){if(!ch.factor_cipher||ch.verified_step===null)throw invalid();await tx.query(`INSERT INTO portfolio.owner_factor(owner_id,secret_cipher,generation,last_step) VALUES($1,$2,1,$3) ON CONFLICT(owner_id) DO UPDATE SET secret_cipher=excluded.secret_cipher,generation=portfolio.owner_factor.generation+1,last_step=excluded.last_step,verified_at=now()`,[o.id,ch.factor_cipher,ch.verified_step]);}
async function queueMail(tx:PoolClient,purpose:string,email:string,route:string,proof?:string){const id=randomUUID();const payload={recipient:email,link:configuredOrigin()+route+(proof?'#token='+proof:''),purpose};await tx.query('INSERT INTO portfolio.email_outbox(id,purpose,payload_cipher) VALUES($1,$2,$3)',[id,purpose,encrypt('outbox:'+id,JSON.stringify(payload))]);}
async function checkedIdentity(){const o=(await getPool().query<Identity>('SELECT id,email,auth_user_id,status,epoch,version FROM portfolio.owner_identity WHERE singleton=true')).rows[0];if(!o)throw invalid();return o;}
function deviceLabel(request:Request){const u=request.headers.get('user-agent')??'';const os=/Android/i.test(u)?'Android':/iPhone|iPad/i.test(u)?'iOS':/Windows/i.test(u)?'Windows':/Macintosh/i.test(u)?'macOS':/Linux/i.test(u)?'Linux':'Browser';const b=/Edg\//.test(u)?'Edge':/Chrome\//.test(u)?'Chrome':/Firefox\//.test(u)?'Firefox':/Safari\//.test(u)?'Safari':'Browser';return os+' · '+b;}
export async function ownerEntry(request:Request,action:string,input:unknown):Promise<Result>{
 await checkDatabase();const b=object(input),t=cookieToken(request.headers,ENTRY_COOKIE());
 if(action==='sign-in'){
  const email=checkedEmail(b.email),pass=password(b.password);await rate('login-source',source(request),20,3600);await rate('login-account',email,5,900);
  const snapshot=await checkedIdentity().catch(()=>null);const authId=await checkBetterCredential(email,pass);
  if(!snapshot||snapshot.email!==email||!authId||authId!==snapshot.auth_user_id||snapshot.status==='invited')throw invalid();
  return withTransaction(async tx=>{const o=await identity(tx);if(!o||o.epoch!==snapshot.epoch||o.auth_user_id!==authId)throw invalid();
   await tx.query('DELETE FROM portfolio.rate_buckets WHERE scope=$1 AND subject_digest=$2',['login-account',digest('rate:login-account',email)]);const challenge=await createChallenge(tx,o,'password','issued',300,{remembered:b.remember===true});await audit(tx,'auth.password','verified',o.id,true);return out({next:'/admin/sign-in/mfa'},[entry(challenge.token,300)]);
  });
 }
 if(action==='forgot'){
  let email:string;try{email=checkedEmail(b.email);}catch{throw bad();}await rate('reset-source',source(request),10,3600);await rate('reset-account',email,3,3600);
  await withTransaction(async tx=>{const o=await identity(tx);if(!o||o.email!==email||o.status==='invited')return;
   await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now() WHERE owner_id=$1 AND purpose IN ('reset-link','reset') AND consumed_at IS NULL",[o.id]);
   const q=await createChallenge(tx,o,'reset-link','issued',1800);await queueMail(tx,'password-reset',email,'/admin/reset-password',q.token);await audit(tx,'auth.reset_request','queued',o.id,true);
  });return out({sent:true});
 }
 if(action==='cancel'){if(t)await getPool().query("UPDATE portfolio.owner_challenge SET consumed_at=now(),staged_hash=NULL,factor_cipher=NULL WHERE digest=$1 AND purpose IN ('activation','password','repair','reset') AND consumed_at IS NULL",[digest('challenge',t)]);return out({cancelled:true},[entry('',0)]);}
 if(action==='exchange'){
  const purpose=b.purpose;if(!['invitation','reset-link','email-link'].includes(String(purpose)))throw bad();
  const raw=token(b.token);await rate('exchange-source',source(request),30,3600);
  return withTransaction(async tx=>{const o=await identity(tx);if(!o)throw invalid();const c=await getChallenge(tx,o,raw,purpose as Purpose,'issued');
   if(purpose==='email-link'){
    const signed=await ownerFromHeaders(request.headers,tx);if(!c.pending_email_cipher||o.status!=='active'||signed.userId!==o.id)throw invalid();
    return out({stage:'review-email',scope:'security.email-confirm:'+c.id,maskedEmail:decrypt('email:'+o.id,c.pending_email_cipher)});
   }
   if(purpose==='invitation'&&o.status!=='invited')throw invalid();if(purpose==='reset-link'&&o.status==='invited')throw invalid();
   await spend(tx,c.id);const next=purpose==='invitation'?'activation':'reset';const q=await createChallenge(tx,o,next,'password',1800);return out({stage:'password'},[entry(q.token,1800)]);
  });
 }
 if(action==='email-confirm'){
  const raw=token(b.token),proof=token(b.proof);
  return withTransaction(async tx=>{const o=await identity(tx);if(!o||o.status!=='active')throw invalid();const c=await getChallenge(tx,o,raw,'email-link','issued');
   const signed=await requireFreshOwner(request,'security.email-confirm:'+c.id,proof,tx);if(signed.userId!==o.id||!c.pending_email_cipher)throw invalid();const email=decrypt('email:'+o.id,c.pending_email_cipher);
   const collision=await tx.query(`SELECT 1 FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.projection->'channels','[]'::jsonb)) c WHERE s.kind='contact' AND r.state='published' AND c->>'kind'='email' AND lower(c->>'href')=lower('mailto:'||$1) LIMIT 1`,[email]);
   if(collision.rowCount)throw new AppError('INVALID_INPUT','security.emailPublicContactConflict');
   await tx.query('UPDATE portfolio.ba_user SET email=$2,"emailVerified"=true,"updatedAt"=now() WHERE id=$1',[o.auth_user_id,email]);await tx.query('UPDATE portfolio.owner_identity SET email=$2 WHERE id=$1',[o.id,email]);await queueMail(tx,'email-changed',o.email,'/admin/sign-in');await revokeAll(tx,o);await audit(tx,'auth.email_change','confirmed',o.id,true);return out({next:'/admin/sign-in'},[entry('',0),session('',0)]);
  });
 }
 if(action==='mfa'||action==='recovery-code'){
  const result=await withTransaction(async tx=>{const o=await identity(tx);if(!o||o.status==='invited')throw invalid();const c=await getChallenge(tx,o,t,'password','issued');
   if(action==='mfa'){
    if(o.status!=='active'||!(await activeFactor(tx,o,b.code))){await failed(tx,c.id);return null;}
    const raw=randomToken(),seconds=c.remembered?604800:28800;await tx.query('INSERT INTO portfolio.owner_session(owner_id,digest,scope,epoch,expires_at,remembered,device_label) VALUES($1,$2,$3,$4,now()+$5::interval,$6,$7)',[o.id,digest('session',raw),randomToken(),o.epoch,pgInterval(seconds),c.remembered,deviceLabel(request)]);await spend(tx,c.id);await audit(tx,'auth.mfa','verified',o.id,true);return out({next:'/admin'},[session(raw,c.remembered?seconds:-1),entry('',0)]);
   }
   const d=recoveryDigest(b.code);const used=d?await tx.query("UPDATE portfolio.owner_recovery_code SET used_at=now() WHERE owner_id=$1 AND digest=$2 AND pending_challenge IS NULL AND used_at IS NULL RETURNING id",[o.id,d]):{rowCount:0};if(!used.rowCount){await failed(tx,c.id);return null;}
   const newOwner=await revokeAll(tx,o,'repair');const q=await createChallenge(tx,newOwner,'repair','factor',900,{factor:encrypt('factor:'+o.id,newFactor())});await audit(tx,'auth.recovery','restricted',o.id,true);return out({next:'/admin/recovery/enroll'},[entry(q.token,900),session('',0)]);
  });if(!result)throw invalid();return result;
 }
 if(action==='state'||action==='activation-password'||action==='verify-factor'||action==='ack'||action==='reset'||action==='restart-factor'){
  // Expensive password hashing before acquiring identity lock; exact challenge rechecked in transaction.
  let encoded:string|undefined;if(action==='activation-password'||action==='reset'){if(!t)throw invalid();const eligible=await getPool().query("SELECT 1 FROM portfolio.owner_challenge WHERE digest=$1 AND purpose=$2 AND stage='password' AND expires_at>now() AND consumed_at IS NULL AND attempts<5",[digest('challenge',t),action==='reset'?'reset':'activation']);if(!eligible.rowCount)throw invalid();await rate('password-set-source',source(request),15,3600);const pass=checkedPassword(b.password);if(pass!==b.confirm)throw new AppError('INVALID_INPUT','security.passwordMismatch');encoded=await hashPassword(pass);}
  const result=await withTransaction(async tx=>{const o=await identity(tx);if(!o)throw invalid();const c=await getChallenge(tx,o,t,['activation','repair','reset','password']);
   if(action==='state'){
    if(c.stage==='codes')return out({purpose:c.purpose,stage:'codes',codesUnavailable:true});
    if(c.stage==='factor'&&c.factor_cipher)return out({purpose:c.purpose,stage:c.stage,...await factorView(o,c.factor_cipher)});
    return out({purpose:c.purpose,stage:c.stage});
   }
   if(action==='activation-password'){if(c.purpose!=='activation'||c.stage!=='password'||o.status!=='invited')throw invalid();await tx.query('UPDATE portfolio.owner_challenge SET staged_hash=$2 WHERE id=$1',[c.id,encoded]);return out({stage:'factor',...await newStageFactor(tx,o,c)});}
   if(action==='reset'){if(c.purpose!=='reset'||c.stage!=='password'||!o.auth_user_id)throw invalid();await tx.query('UPDATE portfolio.ba_account SET password=$2,"updatedAt"=now() WHERE "userId"=$1',[o.auth_user_id,encoded]);await revokeAll(tx,o,o.status==='repair'?'repair':'active');await queueMail(tx,'password-changed',o.email,'/admin/sign-in');await audit(tx,'auth.password_reset','completed',o.id,true);return out({next:'/admin/sign-in'},[entry('',0),session('',0)]);}
   if(c.purpose!=='activation'&&c.purpose!=='repair')throw invalid();
   if(action==='restart-factor'){if(!['factor','codes'].includes(c.stage))throw invalid();await tx.query("UPDATE portfolio.owner_recovery_code SET used_at=now() WHERE pending_challenge=$1 AND used_at IS NULL",[c.id]);return out({stage:'factor',...await newStageFactor(tx,o,c)});}
   if(action==='verify-factor'){if(c.stage!=='factor')throw invalid();const codes=await verifyStaged(tx,o,c,b.code);return codes?out({stage:'codes',codes}):null;}
   if(action==='ack'){
    if(c.stage!=='codes'||b.stored!==true)throw bad();
    if(c.purpose==='activation'){
     if(o.status!=='invited'||!c.staged_hash)throw invalid();const id=o.id;
     await tx.query('INSERT INTO portfolio.ba_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',[id,'Owner',o.email]);
     await tx.query('INSERT INTO portfolio.ba_account(id,"accountId","providerId","userId",password) VALUES($1,$2,$3,$2,$4)',[randomUUID(),id,'credential',c.staged_hash]);
     await tx.query("UPDATE portfolio.owner_identity SET auth_user_id=$2,status='active',version=version+1 WHERE id=$1",[o.id,id]);await tx.query('INSERT INTO portfolio.owner_profile(owner_id) VALUES($1) ON CONFLICT(owner_id) DO NOTHING',[o.id]);await commitFactor(tx,o,c);await commitCodes(tx,o,c);await spend(tx,c.id);await audit(tx,'auth.activation','completed',o.id,true);
    }else{if(o.status!=='repair')throw invalid();await commitFactor(tx,o,c);await commitCodes(tx,o,c);await revokeAll(tx,o);await audit(tx,'auth.recovery','completed',o.id,true);}
    return out({next:'/admin/sign-in'},[entry('',0),session('',0)]);
   }throw bad();
  });if(!result)throw invalid();return result;
 }
 throw new AppError('NOT_FOUND','page.notFound');
}
async function readReauthPolicy(tx:Pick<PoolClient,'query'>,ownerId:string):Promise<ReauthPolicy>{
 const p=(await tx.query<{reauth_mode:ReauthMode;reauth_version:number}>('SELECT reauth_mode,reauth_version FROM portfolio.owner_profile WHERE owner_id=$1',[ownerId])).rows[0];
 if(!p||!reauthModeSchema.safeParse(p.reauth_mode).success)throw fresh();
 return {mode:p.reauth_mode,version:p.reauth_version};
}
export async function reauthenticate(request:Request,b:Body):Promise<Result>{
 const owner=await requireOwner(request),exact=scope(b.scope);
 await rate('reauth',owner.userId,5,900);
 const result=await withTransaction(async tx=>{
  const s=await ownerFromHeaders(request.headers,tx),o=await identity(tx);
  if(!o||o.id!==s.userId||o.epoch!==owner.epoch)return null;
  const policy=await readReauthPolicy(tx,o.id),mode=reauthModeForScope(exact,policy.mode);
  if(mode!=='mfa'){
   const authId=await checkBetterCredential(s.email,password(b.password));
   if(!authId||authId!==s.userId)return null;
  }
  if(mode!=='password'&&!(await activeFactor(tx,o,b.totp)))return null;
  const q=await createChallenge(tx,o,'fresh','ready',300,{sessionId:s.sessionId,scope:exact});
  const raw=randomToken();const rotated=await tx.query<{remembered:boolean;seconds:number}>("UPDATE portfolio.owner_session SET digest=$2 WHERE id=$1 RETURNING remembered,GREATEST(0,FLOOR(extract(epoch FROM expires_at-now())))::int AS seconds",[s.sessionId,digest('session',raw)]);
  await audit(tx,'auth.reauth','verified',o.id);
  return out({proof:q.token,expiresAt:new Date(Date.now()+300000).toISOString()},[session(raw,rotated.rows[0].remembered?rotated.rows[0].seconds:-1)]);
 });if(!result)throw invalid();return result;
}
export async function ownerAdmin(request:Request,action:string,input:unknown):Promise<Result>{
 const b=object(input);
 if(action==='reauth')return reauthenticate(request,b);
 if(action==='reauth-policy'){
  const mode=reauthModeSchema.safeParse(b.mode),version=Number(b.version),proof=token(b.proof);
  if(!mode.success||!Number.isInteger(version)||version<1)throw bad();
  return withTransaction(async tx=>{
   const owner=await requireFreshOwner(request,reauthPolicyScope(version,mode.data),proof,tx);
   const current=await readReauthPolicy(tx,owner.userId);if(current.version!==version)throw conflict();
   await tx.query('UPDATE portfolio.owner_profile SET reauth_mode=$2,reauth_version=reauth_version+1 WHERE owner_id=$1',[owner.userId,mode.data]);
   // An approval issued under the old policy cannot survive a policy change.
   await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now() WHERE owner_id=$1 AND purpose='fresh' AND consumed_at IS NULL",[owner.userId]);
   await audit(tx,'auth.reauth_policy','updated',owner.userId,true);
   return out({mode:mode.data,version:version+1});
  });
 }

 if(action==='logout'){const s=await requireOwner(request);await withTransaction(async tx=>{await tx.query('UPDATE portfolio.owner_session SET revoked_at=now() WHERE id=$1 AND owner_id=$2',[s.sessionId,s.userId]);await audit(tx,'auth.logout','completed',s.userId);});return out({next:'/admin/sign-in'},[session('',0),entry('',0)]);}
 if(action==='profile'||action==='profile-avatar'){
 const current=await requireOwner(request);const n=action==='profile'?nameField(b.name):null,v=Number(b.version);if(!Number.isInteger(v))throw bad();if(current.version!==v)throw conflict();
 const avatarChanged=Object.prototype.hasOwnProperty.call(b,'image');let image:Buffer|null=null;
 if(avatarChanged&&b.image!==null){if(typeof b.image!=='string'||b.image.length>14000000)throw bad();let raw:Buffer;try{raw=Buffer.from(b.image,'base64');if(raw.length>10*1024*1024)throw bad();const pipe=sharp(raw,{limitInputPixels:24000000,failOn:'error'});const m=await pipe.metadata();if(!['jpeg','png','webp'].includes(m.format??'')||(m.pages??1)>1)throw bad();image=await pipe.rotate().resize(512,512,{fit:'cover',withoutEnlargement:true}).webp({quality:85}).toBuffer();if(image.length>1048576)throw bad();}catch{throw new AppError('UNSUPPORTED_MEDIA','form.unsupported');}}
 const sha=image?createHash('sha256').update(image).digest('hex'):null;
 const key=sha?'owner-avatar-'+runtimeEnvironment()+'/'+randomUUID()+'/'+sha+'/full.webp':null;
 if(key&&image)await storage().put(key,image);
 let oldKey:string|null=null;let result:Result;
 try{result=await withTransaction(async tx=>{const s=await ownerFromHeaders(request.headers,tx);
  const prior=(await tx.query<{avatar_key:string|null;version:number}>('SELECT avatar_key,version FROM portfolio.owner_profile WHERE owner_id=$1 FOR UPDATE',[s.userId])).rows[0];
  if(!prior||prior.version!==v)throw conflict();oldKey=prior.avatar_key;
  const r=await tx.query('UPDATE portfolio.owner_profile SET display_name=COALESCE($2,display_name),avatar_key=CASE WHEN $3 THEN $4 ELSE avatar_key END,avatar_sha256=CASE WHEN $3 THEN $5 ELSE avatar_sha256 END,version=version+1,updated_at=now() WHERE owner_id=$1 AND version=$6 RETURNING version',[s.userId,n,avatarChanged,key,sha,v]);if(!r.rowCount)throw conflict();
  await audit(tx,'auth.profile','saved',s.userId);return out({saved:true,version:r.rows[0].version});
 });}catch(e){
  // An ambiguous transaction/transport result must never delete what may now be the committed reference.
  if(key&&e instanceof AppError&&['CONFLICT','UNAUTHORIZED','FORBIDDEN'].includes(e.code)){try{await storage().remove(key);}catch{}}throw e;}
 // Delete the previously committed private object only AFTER the new DB reference commits.
 if(avatarChanged&&oldKey&&oldKey!==key){try{await storage().remove(oldKey);}catch{}}
 return result;
 }
 if(action==='email-cancel'){return withTransaction(async tx=>{const s=await ownerFromHeaders(request.headers,tx);await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now(),pending_email_cipher=NULL WHERE owner_id=$1 AND purpose='email-link' AND consumed_at IS NULL",[s.userId]);await audit(tx,'auth.email_change','cancelled',s.userId);return out({cancelled:true});});}
 if(action==='reauth-cancel'){const s=await requireOwner(request);const p=token(b.proof);await getPool().query("UPDATE portfolio.owner_challenge SET consumed_at=now() WHERE digest=$1 AND purpose='fresh' AND owner_id=$2 AND session_id=$3 AND consumed_at IS NULL",[digest('challenge',p),s.userId,s.sessionId]);return out({cancelled:true});}
 if(action==='factor-verify'||action==='factor-ack'||action==='codes-ack'||action==='settings-cancel'){
  return withTransaction(async tx=>{const s=await ownerFromHeaders(request.headers,tx);const o=await identity(tx);if(!o)throw unauth();const c=await getChallenge(tx,o,token(b.grant),['replace-factor','rotate-codes'],undefined,s.sessionId);
   if(action==='settings-cancel'){await spend(tx,c.id);await tx.query('UPDATE portfolio.owner_recovery_code SET used_at=now() WHERE pending_challenge=$1 AND used_at IS NULL',[c.id]);return out({cancelled:true});}
   if(action==='factor-verify'){if(c.purpose!=='replace-factor'||c.stage!=='factor')throw invalid();const codes=await verifyStaged(tx,o,c,b.code);if(!codes)return out({failed:true});return out({codes});}
   if(c.stage!=='codes'||b.stored!==true||((action==='factor-ack')!==(c.purpose==='replace-factor')))throw invalid();
   if(c.purpose==='replace-factor')await commitFactor(tx,o,c);await commitCodes(tx,o,c);await revokeAll(tx,o);await audit(tx,c.purpose==='replace-factor'?'auth.factor_change':'auth.codes_rotate','completed',o.id);return out({next:'/admin/sign-in'},[session('',0),entry('',0)]);
  }).then(r=>{if((r.data as {failed?:boolean}).failed)throw invalid();return r;});
 }
 const s=await requireOwner(request),proof=token(b.proof);const target=action==='revoke-session'?uuid(b.sessionId):null;
 const version=Number(b.version);
 // Scope includes security version or exact target session. Do not trust a free-form scope supplied by UI.
 const email=action==='email-start'?checkedEmail(b.email):null;if(email&&checkedEmail(b.confirm)!==email)throw new AppError('INVALID_INPUT','security.emailMismatch');
 const expected=action==='revoke-session'?'session.revoke:'+target:action==='revoke-others'?'session.revokeOthers:'+s.sessionId:'security.'+action+':'+version+(email?':'+createHash('sha256').update(email).digest('hex'):'');
 let encoded:string|undefined;if(action==='password'){const pass=checkedPassword(b.password);if(pass!==b.confirm)throw bad();encoded=await hashPassword(pass);}
 if(!['password','email-start','factor-stage','codes-rotate','revoke-session','revoke-others'].includes(action))throw new AppError('NOT_FOUND','page.notFound');
 return withTransaction(async tx=>{
  const sessionOwner=await requireFreshOwner(request,expected,proof,tx);const o=await identity(tx);
  if(!o||o.id!==sessionOwner.userId)throw unauth();
  if(!action.startsWith('revoke-')&&o.version!==version)throw conflict();
  if(action==='password'){await tx.query('UPDATE portfolio.ba_account SET password=$2,"updatedAt"=now() WHERE "userId"=$1',[o.auth_user_id,encoded]);await revokeAll(tx,o);await queueMail(tx,'password-changed',o.email,'/admin/sign-in');await audit(tx,'auth.password_change','completed',o.id);return out({next:'/admin/sign-in'},[session('',0)]);}
  if(action==='email-start'){
   if(email===o.email)throw bad();await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now(),pending_email_cipher=NULL WHERE owner_id=$1 AND purpose='email-link' AND consumed_at IS NULL",[o.id]);const c=await createChallenge(tx,o,'email-link','issued',1800,{pending:encrypt('email:'+o.id,email!)});await queueMail(tx,'verify-new-email',email!,'/admin/settings/email/verify',c.token);await audit(tx,'auth.email_change','queued',o.id);return out({pending:true});
  }
  if(action==='factor-stage'||action==='codes-rotate'){
   await tx.query("UPDATE portfolio.owner_challenge SET consumed_at=now(),factor_cipher=NULL WHERE owner_id=$1 AND purpose IN ('replace-factor','rotate-codes') AND consumed_at IS NULL",[o.id]);const purpose=action==='factor-stage'?'replace-factor':'rotate-codes';const cipher=action==='factor-stage'?encrypt('factor:'+o.id,newFactor()):undefined;const q=await createChallenge(tx,o,purpose,action==='factor-stage'?'factor':'ready',600,{sessionId:s.sessionId,factor:cipher});
   if(cipher)return out({grant:q.token,...await factorView(o,cipher)});
   const c=await getChallenge(tx,o,q.token,purpose,'ready',s.sessionId);return out({grant:q.token,codes:await issueCodes(tx,o,c)});
  }
  if(action==='revoke-session'){if(target===s.sessionId)throw new AppError('FORBIDDEN','security.useSignOut');const r=await tx.query('UPDATE portfolio.owner_session SET revoked_at=now() WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL',[o.id,target]);if(!r.rowCount)throw conflict();}
  else await tx.query('UPDATE portfolio.owner_session SET revoked_at=now() WHERE owner_id=$1 AND id<>$2 AND revoked_at IS NULL',[o.id,s.sessionId]);
  await audit(tx,'auth.session_revoke','completed',o.id);return out({revoked:true});
 });
}
export async function adminInfo(request:Request,action:string){const s=action==='me'?await ownerFromHeaders(request.headers,undefined,false):await requireOwner(request);
 if(action==='reauth-policy')return readReauthPolicy(getPool(),s.userId);
 if(action==='me'||action==='profile')return {userId:s.userId,email:s.email,name:s.name,avatarPath:s.avatarPath,version:s.version,sessionScope:s.sessionScope};
 if(action==='security'||action==='recovery'){const r=await getPool().query('SELECT o.version,f.verified_at,(SELECT count(*)::integer FROM portfolio.owner_recovery_code rc WHERE rc.owner_id=o.id AND pending_challenge IS NULL AND used_at IS NULL) AS remaining,(SELECT acknowledged_at FROM portfolio.owner_emergency WHERE owner_id=o.id) AS emergency_acknowledged FROM portfolio.owner_identity o JOIN portfolio.owner_factor f ON f.owner_id=o.id WHERE o.id=$1',[s.userId]);const pending=(await getPool().query<{pending_email_cipher:string;expires_at:Date}>("SELECT pending_email_cipher,expires_at FROM portfolio.owner_challenge WHERE owner_id=$1 AND purpose='email-link' AND consumed_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1",[s.userId])).rows[0];return {...r.rows[0],mfa:true,pendingEmail:pending?decrypt('email:'+s.userId,pending.pending_email_cipher):null,pendingExpires:pending?.expires_at??null};}
 if(action==='sessions'){const r=await getPool().query('SELECT id,device_label,issued_at,last_activity,expires_at,remembered FROM portfolio.owner_session WHERE owner_id=$1 AND epoch=$2 AND revoked_at IS NULL AND expires_at>now() AND (remembered OR last_activity>now()-interval \'30 minutes\') ORDER BY last_activity DESC LIMIT 50',[s.userId,s.epoch]);return {sessionId:s.sessionId,sessions:r.rows};}
 throw new AppError('NOT_FOUND','page.notFound');
}
