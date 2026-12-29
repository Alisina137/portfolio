import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {getPool,withTransaction} from '../lib/server/db';
import {issueActivation} from '../lib/server/auth/private-cli';
import {digest,encrypt} from '../lib/server/auth/crypto';
import {POST as authEntry} from '../app/api/owner/[action]/route';
import {POST as authAdmin} from '../app/api/admin/[action]/route';
import {GET,POST} from '../app/api/admin/exports/[[...path]]/route';
import {mutateRetention,retentionDetail} from '../lib/server/phase4/retention';
import {retentionHooks} from '../lib/server/phase4/runtime';
import {processQueuedExports} from '../lib/server/phase5/exports';
const origin='http://localhost:3000',ownerEmail='phase5b-owner@example.invalid',password='Synthetic-Export-Owner-39!';
const jar=new Map<string,string>();
const request=(url:string,method='GET',body?:unknown,auth=true,from=origin)=>new Request(origin+url,{method,headers:{origin:from,...(auth?{cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')}:{}),'content-type':'application/json','user-agent':'Chrome/149.0 Linux'},body:body===undefined?undefined:JSON.stringify(body)});
async function expect(res:Response,status:number){const body=await res.json();assert.equal(res.status,status,JSON.stringify(body));assert.match(res.headers.get('cache-control')??'',/no-store/);for(const cookie of res.headers.getSetCookie()){const [name,...rest]=cookie.split(';')[0].split('=');const value=rest.join('=');if(value)jar.set(name,value);else jar.delete(name)}return body.data;}
const entry=(action:string,body:unknown,status=200)=>authEntry(request('/api/owner/'+action,'POST',body),{params:Promise.resolve({action})}).then(r=>expect(r,status));
const admin=(action:string,body:unknown,status=200)=>authAdmin(request('/api/admin/'+action,'POST',body),{params:Promise.resolve({action})}).then(r=>expect(r,status));
const call=(route:string[],method:'GET'|'POST',body?:unknown,auth=true,from=origin)=>({GET,POST}[method])(request('/api/admin/exports/'+route.join('/'),method,body,auth,from),{params:Promise.resolve({path:route})});
after(()=>getPool().end());
test('actual owner entry, MFA, exact reviewed export, encrypted artifact, session-bound one-use delivery, changed scope and retention disposition',async()=>{
 const realNow=Date.now,frozen=realNow();let advanced=0;Date.now=()=>frozen+advanced;
 try{
  assert.equal(process.env.PORTFOLIO_RUNTIME_ENV,'test');
  const ref=randomUUID(),email='phase5b-private@example.invalid',details='Synthetic confidential detail that must not appear in preview, logs or unselected fields';
  await getPool().query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,state,token_expires_at,verified_at,closed_at) VALUES($1,$2,$3,'access','en','closed',now()-interval '1 hour',now()-interval '1 hour',now()-interval '13 months')",[ref,digest('privacy-email',email),encrypt('privacy:'+ref,JSON.stringify({email,details}))]);
  const date=new Date(frozen).toISOString().slice(0,10),from=new Date(frozen-86400000).toISOString().slice(0,10);
  const intent={scope:'privacy_requests',from,to:date,fields:['reference','email'],purpose:'Synthetic test of exact verified access'};
  assert.equal((await call(['preview'],'POST',intent,false)).status,401);
  assert.equal((await call(['preview'],'POST',intent,true,'https://evil.invalid')).status,403);
  const invitation=await issueActivation(ownerEmail);
  await entry('exchange',{purpose:'invitation',token:new URLSearchParams(new URL(invitation).hash.slice(1)).get('token')});
  const setup=await entry('activation-password',{password,confirm:password});const otp=createOTP(base32.decode(setup.manualKey));const code=async(offset=0)=>otp.hotp(Math.floor(Date.now()/30000)+offset);
  await entry('verify-factor',{code:await code(-1)});await entry('ack',{stored:true});await entry('sign-in',{email:ownerEmail,password,remember:true});assert.equal((await call([],'GET')).status,401);await entry('mfa',{code:await code()});
  async function fresh(scope:string){advanced+=30000;return (await admin('reauth',{scope,password,totp:await code()})).proof;}
  const preview=await expect(await call(['preview'],'POST',intent),200);assert.equal(preview.count,1);assert.ok(!JSON.stringify(preview).includes(email));assert.ok(!JSON.stringify(preview).includes(details));assert.ok(!JSON.stringify(preview).includes(intent.purpose));
  assert.equal((await call(['request'],'POST',{reviewId:preview.reviewId,proof:'a'.repeat(43),confirmed:true})).status,403);
  const wrong=await fresh('export.download:'+randomUUID()+':1');assert.equal((await call(['request'],'POST',{reviewId:preview.reviewId,proof:wrong,confirmed:true})).status,403);
  const proof=await fresh(preview.scope);const job=await expect(await call(['request'],'POST',{reviewId:preview.reviewId,proof,confirmed:true}),202);assert.equal(job.state,'queued');
  assert.equal((await call(['request'],'POST',{reviewId:preview.reviewId,proof,confirmed:true})).status,410);
  assert.equal((await call([job.id,'download'],'POST',{receipt:'a'.repeat(43)})).status,410);
  const ready=await expect(await call([job.id,'process'],'POST',{}),200);assert.equal(ready.state,'ready');assert.match(ready.hash,/^[a-z0-9]{64}$/);
  const raw=(await getPool().query('SELECT * FROM portfolio.export_jobs WHERE id=$1',[job.id])).rows[0];assert.ok(raw.artifact_cipher);assert.ok(!JSON.stringify(raw).includes(email));assert.ok(!JSON.stringify(raw).includes(details));assert.ok(!JSON.stringify(raw).includes(intent.purpose));
  const grant=await expect(await call([job.id,'download-grant'],'POST',{version:ready.version,confirmed:true,proof:await fresh('export.download:'+job.id+':'+ready.version)}),200);
  assert.equal((await call([job.id,'download'],'POST',{receipt:grant.receipt},false)).status,401);assert.equal((await call([job.id,'download'],'POST',{receipt:grant.receipt},true,'https://evil.invalid')).status,403);
  const originatingSession=[...jar.entries()];jar.clear();await entry('sign-in',{email:ownerEmail,password,remember:true});advanced+=30000;await entry('mfa',{code:await code()});
  assert.equal((await call([job.id,'download'],'POST',{receipt:grant.receipt})).status,410);
  jar.clear();for(const [k,v] of originatingSession)jar.set(k,v);
  const response=await call([job.id,'download'],'POST',{receipt:grant.receipt});assert.equal(response.status,200);assert.match(response.headers.get('cache-control')??'',/no-store/);assert.match(response.headers.get('content-disposition')??'',/^attachment;/);const payload=await response.text();assert.equal(createHash('sha256').update(payload).digest('hex'),ready.hash);assert.deepEqual(JSON.parse(payload).records,[{email,reference:ref}]);assert.ok(!payload.includes(details));assert.equal((await call([job.id,'download'],'POST',{receipt:grant.receipt})).status,410);
  const complete=await expect(await call([job.id],'GET'),200);assert.equal(complete.state,'expired');assert.equal(complete.reason,'downloaded');assert.equal((await getPool().query('SELECT artifact_cipher FROM portfolio.export_jobs WHERE id=$1',[job.id])).rows[0].artifact_cipher,null);
  // Source revision changes are caught after queueing, independently of private payload changes.
  const r2=await expect(await call(['preview'],'POST',intent),200);const j2=await expect(await call(['request'],'POST',{reviewId:r2.reviewId,proof:await fresh(r2.scope),confirmed:true}),202);
  await getPool().query('UPDATE portfolio.privacy_requests SET version=version+1 WHERE id=$1',[ref]);const failed=await expect(await call([j2.id,'process'],'POST',{}),200);assert.equal(failed.state,'failed');assert.equal(failed.reason,'scope_changed');
  // Actual Phase 4 individual disposition invalidates every remaining matching job and receipt.
  const r3=await expect(await call(['preview'],'POST',intent),200);const j3=await expect(await call(['request'],'POST',{reviewId:r3.reviewId,proof:await fresh(r3.scope),confirmed:true}),202);assert.equal(await processQueuedExports(),1);assert.equal((await expect(await call([j3.id],'GET'),200)).state,'ready');
  const current=(await retentionDetail(ref)).record!;await withTransaction(tx=>mutateRetention(tx,{id:ref,kind:'privacy_request',version:current.version,action:'purge'},retentionHooks));
  const revoked=await expect(await call([j3.id],'GET'),200);assert.equal(revoked.state,'expired');assert.equal(revoked.reason,'retention_disposition');assert.equal((await call(['preview'],'POST',intent)).status,422);
  const events=(await getPool().query("SELECT * FROM portfolio.audit_events WHERE action LIKE 'export.%'")).rows;assert.ok(events.some(e=>e.action==='export.downloaded'));assert.ok(!JSON.stringify(events).includes(email));assert.ok(!JSON.stringify(events).includes(details));
  await admin('logout',{});assert.equal((await call([job.id],'GET')).status,401);
 }finally{Date.now=realNow}
});
