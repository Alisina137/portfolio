import 'server-only';
import {createCipheriv,createHmac,hkdfSync,randomBytes} from 'node:crypto';
import {lstat,readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {authSecret,decrypt} from '../auth/crypto';
import {runtimeEnvironment} from '../config';
import {normalizeSearch} from '../../shared/i18n';
import {detailsSchema,meetingSchema} from '../../shared/phase4/consultations';
import type {Snapshot} from './backup-snapshot';

// Offline drill only. The source key is never written to an archive or passed to
// the recovered web process. The isolated target uses its independently generated key.
export async function rekeyRetainedRecords(snapshot:Snapshot,targetDirectory:string){
 if(snapshot.sourceEnvironment!==runtimeEnvironment())throw Error('recovery_source_environment_mismatch');
 const file=path.join(targetDirectory,'local-secrets.json'),stat=await lstat(file);
 if(!stat.isFile()||stat.size>4096||await realpath(file)!==file)throw Error('recovery_target_key_invalid');
 const secret=JSON.parse(await readFile(file,'utf8')).authSecret;
 if(typeof secret!=='string'||!(/^[a-f0-9]{64}$/).test(secret)||secret===authSecret())throw Error('recovery_target_key_invalid');
 const key=(purpose:string)=>Buffer.from(hkdfSync('sha256',Buffer.from(secret),'portfolio-auth-v1',purpose,32));
 const hash=(purpose:string,value:string)=>{const k=key('digest:'+purpose);try{return createHmac('sha256',k).update(value).digest('hex')}finally{k.fill(0)}};
 const seal=(purpose:string,plaintext:string)=>{const k=key('encrypt:'+purpose);try{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(purpose));return Buffer.concat([iv,c.update(plaintext,'utf8'),c.final(),c.getAuthTag()]).toString('base64url')}finally{k.fill(0)}};
 const open=(purpose:string,value:unknown)=>{if(typeof value!=='string')throw Error('recovery_record_key_invalid');return decrypt(purpose,value)};
 const t=snapshot.tables;
 try{
  for(const r of t.consultations){
   if(r.state==='purged')continue;
   const old=snapshot.sourceEnvironment+':consultation:'+r.id+':',next='test:consultation:'+r.id+':';
   const raw=open(old+'details',r.private_cipher),p=detailsSchema.parse(JSON.parse(raw));
   r.private_cipher=seal(next+'details',raw);r.email_digest=hash('booking-address:test',p.email.trim().toLowerCase());
   if(r.meeting_cipher){const m=open(old+'meeting',r.meeting_cipher);meetingSchema.parse(JSON.parse(m));r.meeting_cipher=seal(next+'meeting',m)}
  }
  for(const r of t.contact_submissions){
   const context='contacts:'+r.id,raw=open(context,r.payload_cipher),p=JSON.parse(raw);
   if(![p.name,p.email,p.subject,p.message].every(v=>typeof v==='string'))throw Error('recovery_record_key_invalid');
   r.payload_cipher=seal(context,raw);r.email_digest=hash('contact-email',p.email);
   r.payload_digest=hash('contact-payload',JSON.stringify({locale:r.locale,...p}));
   // Source client keys cannot be reconstructed, and old idempotency credentials
   // must not be honored in the recovered environment.
   r.client_digest=hash('recovery-contact-client',String(r.id));
   const terms=new Set<string>();for(const field of [p.name,p.email,p.subject,String(r.id).slice(0,8).toUpperCase()]){const chars=[...normalizeSearch(field)];for(const n of [1,2,3])for(let i=0;i+n<=chars.length;i++)terms.add(hash('contact-search',chars.slice(i,i+n).join('')))}
   r.search_terms=[...terms];
   if(r.reply_draft_cipher){const c='contact-draft:'+r.id;r.reply_draft_cipher=seal(c,open(c,r.reply_draft_cipher))}
  }
  for(const r of t.message_replies){const c='contact-reply:'+r.id;r.payload_cipher=seal(c,open(c,r.payload_cipher))}
  for(const r of t.privacy_requests){
   if(!r.private_cipher)continue;
   const c='privacy:'+r.id,raw=open(c,r.private_cipher),p=JSON.parse(raw);
   if(typeof p.email!=='string'||typeof p.details!=='string')throw Error('recovery_record_key_invalid');
   r.private_cipher=seal(c,raw);r.email_digest=hash('privacy-email',p.email);
  }
 }catch{throw Error('recovery_record_key_invalid')}
}
