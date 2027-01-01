import {test} from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {getPool,withTransaction} from '../lib/server/db';
import {configuredOrigin} from '../lib/server/config';
import {issueActivation,localOutbox,issueEmergency,acknowledgeEmergency,restoreEmergency} from '../lib/server/auth/private-cli';
import {decrypt,digest,checkedPassword} from '../lib/server/auth/crypto';
import {requireFreshOwner} from '../lib/server/owner-auth';
import {storage} from '../lib/server/editorial/storage';
import {POST as ownerPost} from '../app/api/owner/[action]/route';
import {POST as adminPost,GET as adminGet} from '../app/api/admin/[action]/route';
import {getBetterAuth} from '../lib/server/auth/better';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
type Jar=Map<string,string>;
const email='owner@test.invalid',pass='Synthetic-Strong-Owner-43!';const changed='New-Synthetic-Strong-Owner-87!';
const origin=configuredOrigin();
function request(zone:string,action:string,jar:Jar,b?:unknown,originOverride=origin){return new Request(origin+'/api/'+zone+'/'+action,{method:b===undefined?'GET':'POST',headers:{origin:originOverride,cookie:Array.from(jar,([k,v])=>k+'='+v).join('; '),'content-type':'application/json','user-agent':'Chrome/149.0 Linux'},...(b===undefined?{}:{body:JSON.stringify(b)})});}
async function call(zone:'owner'|'admin',action:string,jar:Jar,b?:unknown,status=200,originOverride=origin){const req=request(zone,action,jar,b,originOverride);const ctx={params:Promise.resolve({action})};const res=zone==='owner'?await ownerPost(req,ctx):b===undefined?await adminGet(req,ctx):await adminPost(req,ctx);const body=await res.json();assert.equal(res.status,status,zone+'/'+action+' '+JSON.stringify(body));assert.match(res.headers.get('cache-control')??'',/no-store/);for(const c of res.headers.getSetCookie()){const first=c.split(';')[0],i=first.indexOf('='),key=first.slice(0,i),value=first.slice(i+1);if(value)jar.set(key,value);else jar.delete(key);assert.match(c,/HttpOnly/i);assert.match(c,/SameSite=lax/i);}return body.data;}
function linkToken(link:string){return new URLSearchParams(new URL(link).hash.slice(1)).get('token')!;}
async function otp(secret:string,offset=0){return createOTP(base32.decode(secret)).hotp(Math.floor(Date.now()/30000)+offset);}
async function factorSecret(){const f=(await getPool().query<{owner_id:string;secret_cipher:string}>('SELECT owner_id,secret_cipher FROM portfolio.owner_factor')).rows[0];return createOTP(Buffer.from(decrypt('factor:'+f.owner_id,f.secret_cipher),'base64url'));}
async function activeCode(offset=0){return (await factorSecret()).hotp(Math.floor(Date.now()/30000)+offset);}
const now=Date.now;let advanced=0;
function nextWindow(){advanced+=30000;Date.now=()=>now()+advanced;}
test('sole-owner activation, actual Better Auth password verification, MFA replay prevention, scoped grants, restrictions, sessions, recovery, password reset, verified email, emergency local recovery',async()=>{
 const e:Jar=new Map(),a:Jar=new Map();let rootId:string,oldCodes:string[];
 const tmp=await mkdtemp(path.join(tmpdir(),'portfolio-auth-test-'));
 try{
  await call('admin','me',a,undefined,401);
  await call('owner','sign-up',e,{email,password:pass},404);
  await assert.rejects(getBetterAuth().api.signUpEmail({body:{name:'intruder',email:'intruder@test.invalid',password:pass}}));
  assert.throws(()=>checkedPassword('passwordpassword'));
  const invitation=await issueActivation(email);
  await assert.rejects(issueActivation('different@test.invalid'));
  const raw=linkToken(invitation);
  await call('owner','exchange',e,{purpose:'invitation',token:raw},403,'https://other.invalid');
  await call('owner','exchange',e,{purpose:'invitation',token:raw});
  await call('owner','exchange',new Map(),{purpose:'invitation',token:raw},401);
  await call('admin','me',e,undefined,401);
  const setup=await call('owner','activation-password',e,{password:pass,confirm:pass});
  assert.match(setup.qr,/^data:image\/png;base64,/);
  const code=await otp(setup.manualKey,-1);
  const generated=await call('owner','verify-factor',e,{code});
  assert.equal(generated.codes.length,10);assert.equal(new Set(generated.codes).size,10);oldCodes=generated.codes;
  const once=await call('owner','state',e,{});assert.equal(once.codes,undefined);assert.equal(once.codesUnavailable,true);
  await call('admin','me',e,undefined,401);
  await call('owner','ack',e,{stored:false},422);
  await call('owner','ack',e,{stored:true});
  await call('admin','me',e,undefined,401);
  await assert.rejects(issueActivation(email));
  await call('owner','sign-in',a,{email,password:pass,remember:false});
  await call('admin','me',a,undefined,401);
  // Real accepted setup TOTP time step cannot grant a full session again.
  await call('owner','mfa',a,{code},401);
  const first=await activeCode();await call('owner','mfa',a,{code:first});
  const me=await call('admin','me',a);rootId=me.userId;assert.equal(me.email,email);assert.ok(me.sessionScope);assert.equal(me.email.includes('invalid'),true);
  assert.equal((await getPool().query('SELECT count(*)::int n FROM portfolio.ba_session')).rows[0].n,0);
  const profile=await call('admin','profile',a);await call('admin','profile',a,{name:'Fixture Owner',version:profile.version});await call('admin','profile',a,{name:'Stale',version:profile.version},409);
  assert.equal((await call('admin','profile',a)).name,'Fixture Owner');
  await call('admin','profile',new Map(),{name:'Unauthorized',version:2},401);
  // 8h hard expiry and 30m activity (poll must not keep it alive).
  const sid=(await call('admin','sessions',a)).sessionId;
  await getPool().query("UPDATE portfolio.owner_session SET last_activity=now()-interval '31 minutes' WHERE id=$1",[sid]);
  await call('admin','me',a,undefined,401);
  assert.equal((await getPool().query('SELECT count(*)::int n FROM portfolio.owner_identity')).rows[0].n,1);
  // New login requires fresh TOTP. Remember session persists 7 days even after ordinary idle window.
  nextWindow();const b:Jar=new Map();await call('owner','sign-in',b,{email,password:pass,remember:true});await call('owner','mfa',b,{code:await activeCode()});
  const bs=(await call('admin','sessions',b)).sessionId;await getPool().query("UPDATE portfolio.owner_session SET last_activity=now()-interval '31 minutes' WHERE id=$1",[bs]);await call('admin','me',b);
  nextWindow();const proof=await call('admin','reauth',b,{scope:'content.publish:fixture:7',password:pass,totp:await activeCode()});
  const req=request('admin','reauth',b,{});
  await assert.rejects(requireFreshOwner(req,'content.publish:fixture:8',proof.proof));
  const approval=await requireFreshOwner(req,'content.publish:fixture:7',proof.proof);assert.equal(approval.userId,rootId);
  await assert.rejects(requireFreshOwner(req,'content.publish:fixture:7',proof.proof));
  nextWindow();const cancelled=await call('admin','reauth',b,{scope:'content.archive:fixture:7',password:pass,totp:await activeCode()});
  await call('admin','reauth-cancel',b,{proof:cancelled.proof});await assert.rejects(requireFreshOwner(req,'content.archive:fixture:7',cancelled.proof));
  // Session revocation protects current session, allows exact other session.
  nextWindow();const c:Jar=new Map();await call('owner','sign-in',c,{email,password:pass,remember:false});await call('owner','mfa',c,{code:await activeCode()});
  const cs=(await call('admin','sessions',c)).sessionId;nextWindow();const revoke=await call('admin','reauth',b,{scope:'session.revoke:'+cs,password:pass,totp:await activeCode()});await call('admin','revoke-session',b,{sessionId:cs,proof:revoke.proof});await call('admin','me',c,undefined,401);
  // Atomic one-use recovery code and restricted repair. Old full sessions revoked immediately.
  const repair:Jar=new Map();await call('owner','sign-in',repair,{email,password:pass,remember:false});
  await call('owner','recovery-code',repair,{code:oldCodes[0]});await call('admin','me',repair,undefined,401);await call('admin','me',b,undefined,401);
  const second:Jar=new Map();await call('owner','sign-in',second,{email,password:pass,remember:false});await call('owner','recovery-code',second,{code:oldCodes[0]},401);
  const rf=await call('owner','state',repair,{});const rCodes=await call('owner','verify-factor',repair,{code:await otp(rf.manualKey,-1)});assert.equal(rCodes.codes.length,10);
  await call('owner','ack',repair,{stored:true});await call('admin','me',repair,undefined,401);
  const login:Jar=new Map();await call('owner','sign-in',login,{email,password:pass,remember:false});await call('owner','mfa',login,{code:await activeCode()});
  // Verified email update, old identity remains until explicit link exchange; no GET mutation.
  nextWindow();const security=await call('admin','security',login);const reauth=await call('admin','reauth',login,{scope:'security.email-start:'+security.version+':'+createHash('sha256').update('new-owner@test.invalid').digest('hex'),password:pass,totp:await activeCode()});
  await call('admin','email-start',login,{email:'new-owner@test.invalid',confirm:'new-owner@test.invalid',version:security.version,proof:reauth.proof});
  assert.equal((await call('admin','me',login)).email,email);
  let queued=(await getPool().query<{id:string;payload_cipher:string}>("SELECT id,payload_cipher FROM portfolio.email_outbox WHERE purpose='verify-new-email'")).rows[0];const verify=JSON.parse(decrypt('outbox:'+queued.id,queued.payload_cipher));
  await call('owner','exchange',new Map(),{purpose:'email-link',token:linkToken(verify.link)},401);
  const review=await call('owner','exchange',login,{purpose:'email-link',token:linkToken(verify.link)});
  assert.equal((await call('admin','me',login)).email,email);
  nextWindow();const confirmProof=await call('admin','reauth',login,{scope:review.scope,password:pass,totp:await activeCode()});
  await call('owner','email-confirm',login,{token:linkToken(verify.link),proof:confirmProof.proof});
  await call('admin','me',login,undefined,401);
  await call('owner','exchange',new Map(),{purpose:'email-link',token:linkToken(verify.link)},401);
  // Reset neutral request, bound link, password only still cannot grant admin.
  await call('owner','forgot',new Map(),{email:'missing@test.invalid'});
  await call('owner','forgot',new Map(),{email:'new-owner@test.invalid'});
  queued=(await getPool().query<{id:string;payload_cipher:string}>("SELECT id,payload_cipher FROM portfolio.email_outbox WHERE purpose='password-reset'")).rows[0];const reset=JSON.parse(decrypt('outbox:'+queued.id,queued.payload_cipher));
  const resetJar:Jar=new Map();await call('owner','exchange',resetJar,{purpose:'reset-link',token:linkToken(reset.link)});
  await call('owner','reset',resetJar,{password:changed,confirm:changed});await call('admin','me',resetJar,undefined,401);
  await call('owner','sign-in',new Map(),{email:'new-owner@test.invalid',password:pass},401);
  nextWindow();const after:Jar=new Map();await call('owner','sign-in',after,{email:'new-owner@test.invalid',password:changed});await call('admin','me',after,undefined,401);await call('owner','mfa',after,{code:await activeCode()});assert.equal((await call('admin','me',after)).userId,rootId);
  // Actual local mail sink uses encrypted outbox and writes no external message.
  assert.ok(await localOutbox(tmp)>0);assert.equal(await localOutbox(tmp),0);
  // Emergency procedure requires explicit verified owner and encrypted private copy.
  const backup=path.join(tmp,'encrypted-owner-test.json');const emergency=await issueEmergency(backup,'Synthetic backup passphrase 84!');assert.ok(!(await readFile(backup,'utf8')).includes(emergency));await acknowledgeEmergency(emergency);
  await assert.rejects(restoreEmergency(backup,'Synthetic backup passphrase 84!','not verified'));
  const recoveryInvite=await restoreEmergency(backup,'Synthetic backup passphrase 84!','I have independently verified the local owner and approve recovery');
  await call('admin','me',after,undefined,401);await assert.rejects(restoreEmergency(backup,'Synthetic backup passphrase 84!','I have independently verified the local owner and approve recovery'));
  const restored:Jar=new Map();await call('owner','exchange',restored,{purpose:'invitation',token:linkToken(recoveryInvite)});const rf2=await call('owner','activation-password',restored,{password:changed,confirm:changed});await call('owner','verify-factor',restored,{code:await otp(rf2.manualKey,-1)});await call('owner','ack',restored,{stored:true});await call('owner','sign-in',restored,{email:'new-owner@test.invalid',password:changed});await call('owner','mfa',restored,{code:await activeCode()});assert.equal((await call('admin','me',restored)).name,'Fixture Owner');
  await call('admin','logout',restored,{});await call('admin','me',restored,undefined,401);
 }finally{Date.now=now;await rm(tmp,{recursive:true,force:true});}
});
test('factor and code replacement staged commit, atomic profile upload, proof concurrency and expiration, session rotation and challenge rate limit',async()=>{
 const oldNow=Date.now;const last=Number((await getPool().query('SELECT last_step FROM portfolio.owner_factor')).rows[0].last_step);let t=(last+1)*30000;
 Date.now=()=>t;const tick=()=>{t+=30000;};
 const e:Jar=new Map();
 try{
  // Fixture ages the previous test's rate bucket, simulating the elapsed retry window.
  await getPool().query("UPDATE portfolio.rate_buckets SET window_start=window_start-interval '2 hours',expires_at=now()-interval '1 second' WHERE scope IN ('login-source','login-account','reauth')");
  await call('owner','sign-in',e,{email:'new-owner@test.invalid',password:changed});await call('owner','mfa',e,{code:await activeCode()});
  const profile=await call('admin','profile',e);const sharp=(await import('sharp')).default;const img=await sharp({create:{width:64,height:64,channels:3,background:'#1657b5'}}).png().toBuffer();
  await call('admin','profile',e,{name:'Fixture Owner',version:profile.version,image:img.toString('base64')});const saved=await call('admin','profile',e);assert.ok(saved.avatarPath);const oldKey=(await getPool().query('SELECT avatar_key FROM portfolio.owner_profile')).rows[0].avatar_key;assert.match(oldKey,/^owner-avatar-test\//);assert.ok((await storage().get(oldKey)).length);
  const avatar=await adminGet(request('admin','avatar',e),{params:Promise.resolve({action:'avatar'})});assert.equal(avatar.status,200);assert.equal(avatar.headers.get('content-type'),'image/webp');const metadata=await sharp(Buffer.from(await avatar.arrayBuffer())).metadata();assert.equal(metadata.format,'webp');
  await call('admin','profile',e,{name:'Should not commit',version:saved.version,image:Buffer.from('<svg onload="alert(1)">').toString('base64')},415);assert.equal((await call('admin','profile',e)).name,'Fixture Owner');
  // Exact-version stale image mutation cannot replace the committed object.
  await call('admin','profile',e,{name:'Stale',version:profile.version,image:img.toString('base64')},409);assert.equal((await getPool().query('SELECT avatar_key FROM portfolio.owner_profile')).rows[0].avatar_key,oldKey);
  await call('admin','profile',e,{name:'Fixture Owner',version:saved.version,image:null});assert.equal((await call('admin','profile',e)).avatarPath,null);await assert.rejects(storage().get(oldKey));
  // One exact reauthentication proof consumed by exactly one concurrent request. Old token is invalid.
  tick();const original=new Map(e);const p=await call('admin','reauth',e,{scope:'test.concurrent:1',password:changed,totp:await activeCode()});await call('admin','me',original,undefined,401);
  const req=request('admin','reauth',e,{});
  const both=await Promise.allSettled([requireFreshOwner(req,'test.concurrent:1',p.proof),requireFreshOwner(req,'test.concurrent:1',p.proof)]);
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
  tick();const expired=await call('admin','reauth',e,{scope:'test.expired:1',password:changed,totp:await activeCode()});await getPool().query("UPDATE portfolio.owner_challenge SET expires_at=now()-interval '1 second' WHERE digest=$1",[digest('challenge',expired.proof)]);await assert.rejects(requireFreshOwner(request('admin','reauth',e,{}),'test.expired:1',expired.proof));
  // Current authenticator remains until new factor verified AND recovery codes stored.
  tick();const s=await call('admin','security',e);const oldFactor=(await getPool().query('SELECT generation FROM portfolio.owner_factor')).rows[0].generation;
  const fp=await call('admin','reauth',e,{scope:'security.factor-stage:'+s.version,password:changed,totp:await activeCode()});
  const replacement=await call('admin','factor-stage',e,{version:s.version,proof:fp.proof});
  assert.equal((await getPool().query('SELECT generation FROM portfolio.owner_factor')).rows[0].generation,oldFactor);
  await call('admin','factor-verify',e,{grant:replacement.grant,code:'invalid'},401);
  const newCodes=await call('admin','factor-verify',e,{grant:replacement.grant,code:await otp(replacement.manualKey,-1)});
  assert.equal(newCodes.codes.length,10);assert.equal((await getPool().query('SELECT generation FROM portfolio.owner_factor')).rows[0].generation,oldFactor);
  await call('admin','factor-ack',e,{grant:replacement.grant,stored:true});await call('admin','me',e,undefined,401);
  assert.equal((await getPool().query('SELECT generation FROM portfolio.owner_factor')).rows[0].generation,oldFactor+1);
  // Reauth for recovery code replacement; previous generation invalid only after ack.
  await call('owner','sign-in',e,{email:'new-owner@test.invalid',password:changed});await call('owner','mfa',e,{code:await activeCode()});tick();const rc=await call('admin','recovery',e);const cp=await call('admin','reauth',e,{scope:'security.codes-rotate:'+rc.version,password:changed,totp:await activeCode()});const rotated=await call('admin','codes-rotate',e,{version:rc.version,proof:cp.proof});
  assert.equal((await getPool().query('SELECT count(*)::int n FROM portfolio.owner_recovery_code WHERE digest=$1 AND used_at IS NULL AND pending_challenge IS NULL',[digest('recovery',newCodes.codes[0].replace(/-/g,''))])).rows[0].n,1);
  await call('admin','codes-ack',e,{grant:rotated.grant,stored:true});await call('admin','me',e,undefined,401);
  assert.equal((await getPool().query('SELECT count(*)::int n FROM portfolio.owner_recovery_code WHERE digest=$1 AND used_at IS NULL',[digest('recovery',newCodes.codes[0].replace(/-/g,''))])).rows[0].n,0);
  // Expiry after five rejected MFA attempts; correct code cannot resurrect expired grant.
  tick();
  const denied:Jar=new Map();await call('owner','sign-in',denied,{email:'new-owner@test.invalid',password:changed});
  for(let i=0;i<5;i++)await call('owner','mfa',denied,{code:'invalid'},401);
  await call('owner','mfa',denied,{code:await activeCode()},401);await call('admin','me',denied,undefined,401);
  // Login with a new challenge; password change requires current exact intent and revokes active session.
  await call('owner','sign-in',e,{email:'new-owner@test.invalid',password:changed});await call('owner','mfa',e,{code:await activeCode()});tick();const sec=await call('admin','security',e);const passProof=await call('admin','reauth',e,{scope:'security.password:'+sec.version,password:changed,totp:await activeCode()});
  tick();await call('admin','reauth',e,{scope:'test.rate:1',password:changed,totp:await activeCode()},429);
  const newest='Another-Local-Synthetic-Password-85';await call('admin','password',e,{version:sec.version,proof:passProof.proof,password:newest,confirm:newest});await call('admin','me',e,undefined,401);
  await call('owner','sign-in',e,{email:'new-owner@test.invalid',password:changed},401);
  await call('owner','sign-in',e,{email:'new-owner@test.invalid',password:newest});await call('owner','mfa',e,{code:await activeCode()});
  // A preference change always needs both factors; ordinary proofs follow it.
  await getPool().query("DELETE FROM portfolio.rate_buckets WHERE scope='reauth'");
  let pref=await call('admin','reauth-policy',e);assert.equal(pref.mode,'both');
  tick();let grant=await call('admin','reauth',e,{scope:'security.reauth-policy:'+pref.version+':password',password:newest,totp:await activeCode()});
  pref=await call('admin','reauth-policy',e,{mode:'password',version:pref.version,proof:grant.proof});assert.equal(pref.mode,'password');
  const weak=await call('admin','reauth',e,{scope:'content.publish:fixture:1',password:newest});
  await requireFreshOwner(request('admin','reauth',e,{}),'content.publish:fixture:1',weak.proof);
  await call('admin','reauth',e,{scope:'security.password:1',password:newest},401);
  tick();grant=await call('admin','reauth',e,{scope:'security.reauth-policy:'+pref.version+':mfa',password:newest,totp:await activeCode()});
  pref=await call('admin','reauth-policy',e,{mode:'mfa',version:pref.version,proof:grant.proof});assert.equal(pref.mode,'mfa');
  await getPool().query("DELETE FROM portfolio.rate_buckets WHERE scope='reauth'");
  tick();const mfa=await call('admin','reauth',e,{scope:'consultation.availability:1:fixture',totp:await activeCode()});
  await requireFreshOwner(request('admin','reauth',e,{}),'consultation.availability:1:fixture',mfa.proof);
  await call('admin','reauth',e,{scope:'security.reauth-policy:'+pref.version+':both',totp:await activeCode()},401);
  await getPool().query("DELETE FROM portfolio.rate_buckets WHERE scope='reauth'");
  tick();grant=await call('admin','reauth',e,{scope:'security.reauth-policy:'+pref.version+':both',password:newest,totp:await activeCode()});
  pref=await call('admin','reauth-policy',e,{mode:'both',version:pref.version,proof:grant.proof});assert.equal(pref.mode,'both');
  await call('admin','reauth',e,{scope:'content.publish:fixture:2',password:newest},401);
  const sid=(await call('admin','sessions',e)).sessionId;
  await getPool().query("UPDATE portfolio.owner_session SET issued_at=now()-interval '9 hours',expires_at=now()-interval '1 second' WHERE id=$1",[sid]);
  await call('admin','me',e,undefined,401);
 }finally{Date.now=oldNow;}
});
