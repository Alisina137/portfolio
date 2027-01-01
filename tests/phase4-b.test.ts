import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {getPool,withTransaction} from '../lib/server/db';
import {decrypt,digest,randomToken} from '../lib/server/auth/crypto';
import {AppError} from '../lib/server/http';
import {submitContact,contactVerificationStatus,verifyContact,listContacts,readContact,triageContact,saveReply,reviewReply,sendReply,contactCommunicationStillCurrent,applyContactCommunicationOutcome,purgeContact} from '../lib/server/phase4/contacts';
import {contactSubmissionSchema,contactReplyScope} from '../lib/shared/phase4/contacts';
const fail=(code:string)=>(e:unknown)=>e instanceof AppError&&e.code===code;
const input=(email='contact-test@example.invalid')=>({clientKey:randomUUID(),locale:'en' as const,name:'Synthetic visitor',email,subject:'Private synthetic inquiry',message:'A synthetic private message for regression tests only.',related:null});
const scope='synthetic-owner-session',proof='a'.repeat(43);
async function find(key:string){const row=(await getPool().query('SELECT id,version,verified_at,state,payload_cipher,closed_at FROM portfolio.contact_submissions WHERE client_digest=$1',[digest('contact-client',key)])).rows[0];assert.ok(row);return row}
async function token(id:string,version:number){const o=(await getPool().query("SELECT id,payload_cipher FROM portfolio.communication_outbox WHERE record_id=$1 AND record_version=$2 AND purpose='contact_verify'",[id,version])).rows[0];assert.ok(o);const p=JSON.parse(decrypt('communication:'+o.id,o.payload_cipher));const link=p.text.match(/https?:\/\/[^\s]+/)[0];return new URLSearchParams(new URL(link).hash.slice(1)).get('token')!;}
after(()=>getPool().end());
test('contact strict bounded fields and proof-only verification reject unsafe payloads',()=>{const v=input();assert.ok(contactSubmissionSchema.safeParse(v).success);for(const patch of [{email:'bad'},{name:''},{message:'x'.repeat(2001)},{subject:'x\r\nBcc: other@example.invalid'},{attachment:'test'}])assert.equal(contactSubmissionSchema.safeParse({...v,...patch}).success,false)});
test('real PG concurrent contact submission, changed email invalidation, replay scoped verification and neutral private receipt',async()=>{
 const v=input();assert.deepEqual(await Promise.all(Array.from({length:10},()=>submitContact(v))),Array.from({length:10},()=>({pending:true})));
 let r=await find(v.clientKey);assert.equal(r.state,'unverified');assert.ok(!r.payload_cipher.includes(v.message));assert.equal((await listContacts({filter:'active',q:v.subject})).items.length,0);
 assert.equal(Number((await getPool().query('SELECT count(*) AS n FROM portfolio.communication_outbox WHERE record_id=$1',[r.id])).rows[0].n),1);
 const oldToken=await token(r.id,r.version);await assert.rejects(submitContact({...v,resend:true}),fail('RATE_LIMITED'));
 await submitContact({...v,email:'changed-contact@example.invalid'});r=await find(v.clientKey);const current=await token(r.id,r.version);await assert.rejects(verifyContact({token:oldToken}),fail('EXPIRED'));await assert.rejects(verifyContact({token:randomToken()}),fail('EXPIRED'));
 const verified=await Promise.all(Array.from({length:8},()=>verifyContact({token:current})));assert.ok(verified.every(x=>x.confirmed));r=await find(v.clientKey);assert.equal(r.state,'unread');
 const list=await listContacts({filter:'unread',q:'synthetic inquiry'});assert.ok(list.items.some(x=>x.id===r.id));const detail=await readContact(r.id);assert.equal(detail.email,'changed-contact@example.invalid');assert.equal(detail.message,v.message);assert.equal(detail.unread,true);
 const immutable=await getPool().query('SELECT payload_cipher FROM portfolio.contact_submissions WHERE id=$1',[r.id]);await assert.rejects(getPool().query('UPDATE portfolio.contact_submissions SET payload_cipher=$2 WHERE id=$1',[r.id,immutable.rows[0].payload_cipher+'fake']));
 assert.deepEqual(await submitContact(v),{pending:true});assert.equal((await find(v.clientKey)).version,r.version);
 const honeypot=input();assert.deepEqual(await submitContact({...honeypot,website:'bot'}),{pending:true});assert.equal((await getPool().query('SELECT 1 FROM portfolio.contact_submissions WHERE client_digest=$1',[digest('contact-client',honeypot.clientKey)])).rowCount,0);
 const expired=input('expiry-contact@example.invalid');await submitContact(expired);const ex=await find(expired.clientKey),et=await token(ex.id,ex.version);await getPool().query("UPDATE portfolio.contact_capabilities SET expires_at=now()-interval '1 second' WHERE contact_id=$1",[ex.id]);await assert.rejects(verifyContact({token:et}),fail('EXPIRED'));
 await withTransaction(async tx=>{await purgeContact(tx,r.id);await purgeContact(tx,ex.id)});
});
test('verified inbox triage, exact reviewed immutable recipient reply, accepted/unknown/failed outcome and closure retention',async()=>{
 const v=input('reply-test@example.invalid');await submitContact(v);const initial=await find(v.clientKey);await verifyContact({token:await token(initial.id,initial.version)});
 let s=await readContact(initial.id);s=await triageContact(s.id,{version:s.version,action:'read'});assert.equal(s.unread,false);assert.equal(s.state,'awaiting');await assert.rejects(triageContact(s.id,{version:s.version-1,action:'archive',confirmed:true}),fail('CONFLICT'));
 s=await saveReply(s.id,{version:s.version,subject:'Reviewed exact reply',text:'Synthetic reply content.'});const rev=await reviewReply(s.id,{version:s.version},scope);assert.equal(rev.recipient,v.email);assert.equal(rev.text,'Synthetic reply content.');
 await assert.rejects(sendReply(s.id,{version:s.version,receipt:rev.receipt,proof,confirmed:true,recipient:'other@example.invalid'},scope,async()=>{}),fail('INVALID_INPUT'));
 await assert.rejects(sendReply(s.id,{version:s.version,receipt:rev.receipt,proof,confirmed:true},'wrong-session',async()=>{}),fail('CONFLICT'));
 const reviewedVersion=s.version;
 s=await sendReply(s.id,{version:s.version,receipt:rev.receipt,proof,confirmed:true},scope,async(_tx,exact)=>assert.equal(exact,contactReplyScope(s.id,reviewedVersion)));
 assert.equal(s.replies[0].state,'queued');assert.equal(s.state,'awaiting');assert.ok(s.draft);
 await assert.rejects(sendReply(s.id,{version:reviewedVersion,receipt:rev.receipt,proof,confirmed:true},scope,async()=>{}),fail('CONFLICT'));
 const outboxId=s.replies[0].outboxId;const current=await withTransaction(tx=>contactCommunicationStillCurrent(tx,{purpose:'contact_reply',recordId:s.id,recordVersion:reviewedVersion}));assert.ok(current);
 async function outcome(state:'unknown'|'failed'|'accepted'){await withTransaction(async tx=>{await tx.query('UPDATE portfolio.communication_outbox SET state=$2 WHERE id=$1',[outboxId,state]);await applyContactCommunicationOutcome(tx,{recordId:s.id,outboxId,state})});s=await readContact(s.id)}
 await outcome('unknown');assert.equal(s.replies[0].state,'unknown');assert.notEqual(s.state,'replied');assert.ok(s.draft);await assert.rejects(reviewReply(s.id,{version:s.version},scope),fail('CONFLICT'));
 await outcome('failed');assert.equal(s.replies[0].state,'failed');assert.ok(s.draft);await outcome('accepted');assert.equal(s.state,'replied');assert.ok(s.closedAt);assert.equal(s.draft,null);
 const closure=s.closedAt;s=await triageContact(s.id,{version:s.version,action:'unread'});assert.equal(s.state,'replied');assert.equal(s.unread,true);
 s=await triageContact(s.id,{version:s.version,action:'archive',confirmed:true});assert.equal(s.state,'archived');assert.equal(s.closedAt,closure);
 s=await triageContact(s.id,{version:s.version,action:'restore',confirmed:true});assert.equal(s.state,'replied');assert.equal(s.closedAt,closure);assert.equal(s.unread,true);
 assert.ok(!(await withTransaction(tx=>contactCommunicationStillCurrent(tx,{purpose:'contact_reply',recordId:s.id,recordVersion:reviewedVersion}))));
 assert.equal((await getPool().query("SELECT count(*) AS n FROM portfolio.message_replies WHERE contact_id=$1",[s.id])).rows[0].n,'1');
 await withTransaction(tx=>purgeContact(tx,s.id));await assert.rejects(readContact(s.id),fail('NOT_FOUND'));
});

test('contact verification reports scoped delivery without exposing recipient or link',async()=>{
 const v=input('delivery-status@example.invalid'),out=await submitContact(v,true);
 assert.ok('deliveryId' in out&&out.deliveryId);
 assert.deepEqual(await contactVerificationStatus({clientKey:v.clientKey}),{state:'queued'});
 const {drainCommunications}=await import('../lib/server/phase4/communications');
 const id=out.deliveryId!;
 await drainCommunications({onlyId:id,limit:1,check:contactCommunicationStillCurrent,sender:async()=>({state:'accepted',mode:'local'})});
 assert.deepEqual(await contactVerificationStatus({clientKey:v.clientKey}),{state:'accepted'});
 assert.deepEqual(await contactVerificationStatus({clientKey:crypto.randomUUID()}),{state:'queued'});
 await assert.rejects(contactVerificationStatus({clientKey:'invalid'}));
});

test('WhatsApp drafts use only the published channel and encode text without email',async()=>{
 const {publicWhatsApp,whatsAppMessage}=await import('../lib/shared/phase4/whatsapp');
 const base={heading:'Contact',channels:[{id:randomUUID(),kind:'whatsapp' as const,label:'WhatsApp',href:'https://wa.me/93700000000'}]};
 assert.equal(publicWhatsApp(base),'https://wa.me/93700000000');
 assert.equal(publicWhatsApp({...base,channels:[{...base.channels[0],href:'https://evil.example/93700000000'}]}),null);
 const link=whatsAppMessage(publicWhatsApp(base)!,'fa',{name:'علی',subject:'وب',message:'سلام & hello'});
 assert.ok(link);assert.match(new URL(link).searchParams.get('text')!,/سلام & hello/);
 assert.equal(whatsAppMessage('javascript:alert(1)','en',{name:'',subject:'',message:''}),null);
});
