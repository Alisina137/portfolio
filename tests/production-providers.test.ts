import assert from 'node:assert/strict';
import {test} from 'node:test';
import {productionApproved,productionGmailReady,productionJobsReady,productionArchiveReady,singleMailbox,contactOwnerNotice,approvedContactOwnerNotice} from '../lib/shared/production-providers';
const env={PORTFOLIO_RUNTIME_ENV:'production',PORTFOLIO_RELEASE_APPROVED:'true',PORTFOLIO_MAIL_MODE:'gmail-prod',PORTFOLIO_GMAIL_PROD_APPROVED:'true',PORTFOLIO_GMAIL_SENDER:'portfolio@test.invalid',PORTFOLIO_GMAIL_CLIENT_ID:'synthetic',PORTFOLIO_GMAIL_CLIENT_SECRET:'synthetic',PORTFOLIO_GMAIL_REFRESH_TOKEN:'synthetic',PORTFOLIO_NEON_JOBS_PROD_APPROVED:'true',PORTFOLIO_NEON_JOB_SECRET:'x'.repeat(64)};
test('production provider readiness fails closed until separate approvals, credential presence, and isolated mode',()=>{assert.equal(productionApproved(env),true);assert.equal(productionGmailReady(env),true);assert.equal(productionJobsReady(env),true);for(const override of [{PORTFOLIO_RELEASE_APPROVED:'false'},{PORTFOLIO_RUNTIME_ENV:'development'},{PORTFOLIO_HOSTED_DEV_APPROVED:'true'},{PORTFOLIO_MAIL_MODE:'gmail-dev'},{PORTFOLIO_GMAIL_PROD_APPROVED:'false'},{PORTFOLIO_GMAIL_REFRESH_TOKEN:''}]){assert.equal(productionGmailReady({...env,...override}),false);assert.equal(productionJobsReady({...env,...override}),false)}assert.equal(productionJobsReady({...env,PORTFOLIO_NEON_JOB_SECRET:'short'}),false);assert.equal(productionJobsReady({...env,PORTFOLIO_NEON_JOBS_PROD_APPROVED:'false'}),false);});
test('Gmail accepts a single mailbox only; rejects header and multi-recipient payloads',()=>{assert.ok(singleMailbox('portfolio+work@example.com'));for(const bad of ['a@example.com,b@example.com','a@example.com; b@example.com','X <a@example.com>','x@example.com\r\nBcc:y@example.com','a,b@example.com'])assert.equal(singleMailbox(bad),false);});

test('hosted backup requires separate private archive and production approval',()=>{
 const a={...env,PORTFOLIO_MEDIA_MODE:'neon',PORTFOLIO_BACKUP_PROD_APPROVED:'true',PORTFOLIO_NEON_STORAGE_BRANCH_ID:'br-media-private-001',PORTFOLIO_NEON_BACKUP_STORAGE_BRANCH_ID:'br-archive-private-002',PORTFOLIO_NEON_BACKUP_STORAGE_ENDPOINT:'https://br-archive-private-002.storage.c-9.eu-central-1.aws.neon.tech',PORTFOLIO_NEON_BACKUP_STORAGE_REGION:'eu-central-1',PORTFOLIO_NEON_BACKUP_STORAGE_BUCKET:'portfolio-encrypted-backups',PORTFOLIO_NEON_BACKUP_STORAGE_ACCESS_KEY:'synthetic',PORTFOLIO_NEON_BACKUP_STORAGE_SECRET_KEY:'synthetic'};
 assert.equal(productionArchiveReady(a),true);
 for(const o of [{PORTFOLIO_RELEASE_APPROVED:'false'},{PORTFOLIO_BACKUP_PROD_APPROVED:'false'},{PORTFOLIO_RUNTIME_ENV:'development'},{PORTFOLIO_NEON_BACKUP_STORAGE_BRANCH_ID:a.PORTFOLIO_NEON_STORAGE_BRANCH_ID},{PORTFOLIO_NEON_STORAGE_BRANCH_ID:'br-hidden-grass-bg1ah5xn'},{PORTFOLIO_NEON_BACKUP_STORAGE_BUCKET:'portfolio-media-private'},{PORTFOLIO_NEON_BACKUP_STORAGE_ENDPOINT:'https://not-neon.invalid'},{PORTFOLIO_NEON_BACKUP_STORAGE_SECRET_KEY:''}])assert.equal(productionArchiveReady({...a,...o}),false);
});

import {generateKeyPairSync} from 'node:crypto';
import {GetObjectCommand,ListObjectsV2Command,type S3Client} from '@aws-sdk/client-s3';
import {readArchive,archiveBytes,type BackupArchive} from '../lib/server/phase5/backup';
import {sha,fingerprint} from '../lib/server/phase5/backup-envelope';
import {issueProductionActivation} from '../lib/server/auth/private-cli';
import {sendGmailProductionSmoke} from '../lib/server/phase4/communications';
test('unapproved production owner and provider smoke commands fail before network access',async()=>{await assert.rejects(issueProductionActivation('synthetic@example.com',false),/Code 7/);await assert.rejects(sendGmailProductionSmoke('synthetic@example.com',false));});
test('hosted encrypted archive reads exact checksum and enforces paginated inventory, with fake transport only',async()=>{
 const keys=generateKeyPairSync('rsa',{modulusLength:3072});const body=Buffer.from('synthetic encrypted bytes');const id='e'.repeat(64);let reads=0;
 const client={async send(command:unknown){if(command instanceof ListObjectsV2Command)return command.input.ContinuationToken?{Contents:[{Size:11}],IsTruncated:false}:{Contents:[{Size:7}],IsTruncated:true,NextContinuationToken:'next'};if(command instanceof GetObjectCommand){assert.equal(command.input.Bucket,'portfolio-encrypted-backups');assert.equal(command.input.Key,'objects/'+id+'.pba');reads++;return {ContentLength:body.length,Body:{transformToByteArray:async()=>body}}}throw Error('Unexpected provider command');}} as unknown as S3Client;
 const a:BackupArchive={root:'',quota:1024,key:keys.publicKey,fingerprint:fingerprint(keys.publicKey),remote:{client,bucket:'portfolio-encrypted-backups'}};
 assert.equal(await archiveBytes(a),18);assert.deepEqual(await readArchive(a,'objects',id,sha(body)),body);await assert.rejects(readArchive(a,'objects',id,'0'.repeat(64)),/backup_integrity_failed/);assert.equal(reads,2);
});

test('contact notification is a fixed owner-only message, contains no contact content or capability and rejects changed destination or link',()=>{
 const origin='https://portfolio.example.com',recipient='dedicated@example.com',n=contactOwnerNotice(origin,recipient)!;
 assert.equal(n.link,origin+'/admin/messages');assert.equal(n.recipient,recipient);assert.equal(n.purpose,'contact_notification');
 assert.deepEqual(approvedContactOwnerNotice({...n,text:'untrusted guest text'},origin,recipient),n);
 for(const override of [{recipient:'other@example.com'},{link:'https://evil.example.com/admin/messages'},{link:origin+'/admin/messages#token=secret'},{link:origin+'/admin/messages?email=guest@example.com'},{purpose:'password-reset'}])assert.equal(approvedContactOwnerNotice({...n,...override},origin,recipient),null);
 assert.equal(approvedContactOwnerNotice(n,origin,undefined),null);assert.equal(approvedContactOwnerNotice(n,origin,'different@example.com'),null);
});
