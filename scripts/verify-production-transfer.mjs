// Disposable local source/target only; exercises the actual migration/promotion path without credentials or live providers.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {captureContent,importContent,verifyEmptyContentTarget} from '../lib/server/production/content-transfer.ts';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source=await startDevelopmentDatabase({kind:'test'});let target,a,b;
try{
 target=await startDevelopmentDatabase({kind:'test'});
 a=new pg.Client({connectionString:source.migrationURL});b=new pg.Client({connectionString:target.migrationURL});await a.connect();await b.connect();
 assert.notEqual(source.port,target.port);const record=randomUUID(),revision=randomUUID(),id=randomUUID(),hash=createHash('sha256').update('synthetic').digest('hex');
 const profile={displayName:'Synthetic reviewer',professionalTitle:'Developer',heroIntroduction:'Verified content',aboutSummary:'Original reviewed text'};
 const fa={...profile,displayName:'نمونه آزمایشی',professionalTitle:'توسعه دهنده',heroIntroduction:'محتوای آزمایشی',aboutSummary:'متن بررسی شده'};
 await a.query("INSERT INTO portfolio.editorial_records(id,kind) VALUES($1,'profile')",[record]);
 await a.query('INSERT INTO portfolio.editorial_revisions(id,record_id,sequence,content,content_hash) VALUES($1,$2,1,$3::jsonb,$4)',[revision,record,JSON.stringify({en:profile,fa}),hash]);
 await a.query("UPDATE portfolio.editorial_records SET draft_revision_id=$2,published_revision_id=$2,state='published',version=1 WHERE id=$1",[record,revision]);
 await a.query("INSERT INTO portfolio.public_snapshots(locale,schema_version,generation,profile,published_at) VALUES('en',1,1,$1::jsonb,now()),('fa',1,1,$2::jsonb,now())",[JSON.stringify(profile),JSON.stringify(fa)]);
 await a.query("UPDATE portfolio.publication_generation SET generation=1 WHERE singleton");
 await a.query("INSERT INTO portfolio.cv_documents(id,filename,mime_type,byte_size,content_hash,pages) VALUES($1,'synthetic.pdf','application/pdf',9,$2,1)",[id,hash]);
 await a.query("INSERT INTO portfolio.owner_identity(email) VALUES('synthetic-owner@test.invalid')");
 await a.query("UPDATE portfolio.availability_policy SET enabled=true,version=1 WHERE singleton");
 await a.query("INSERT INTO portfolio.weekly_windows(weekday,local_start,local_end,modes) VALUES(1,540,720,ARRAY['online'])");
 await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const snapshot=await captureContent(a);await a.query('COMMIT');
 assert.equal(snapshot.media.length,1);assert.match(snapshot.media[0].sourceKey,/^cv-test\//);assert.equal(snapshot.tables.public_snapshots.length,2);assert.ok(!Object.hasOwn(snapshot.tables,'owner_identity'));assert.ok(!JSON.stringify(snapshot).includes('synthetic-owner@test.invalid'));
 await verifyEmptyContentTarget(b,snapshot,'test');
 await b.query('BEGIN');const result=await importContent(b,snapshot,'test');await b.query('COMMIT');assert.equal(result.media,1);
 assert.deepEqual((await b.query("SELECT locale,profile FROM portfolio.public_snapshots ORDER BY locale")).rows,(await a.query("SELECT locale,profile FROM portfolio.public_snapshots ORDER BY locale")).rows);
 assert.equal((await b.query("SELECT state,published_revision_id FROM portfolio.editorial_records")).rows[0].published_revision_id,revision);
 assert.equal((await b.query("SELECT count(*)::int n FROM portfolio.owner_identity")).rows[0].n,0);
 assert.equal((await b.query("SELECT enabled FROM portfolio.availability_policy WHERE singleton")).rows[0].enabled,true);
 await assert.rejects(verifyEmptyContentTarget(b,snapshot,'test'),/transfer_target_not_empty/);
 await assert.rejects(verifyEmptyContentTarget(b,snapshot,'production'),/transfer_production_not_approved/);
 console.log('Actual isolated content promotion: complete EN/Dari public projections, current availability, media manifest, no owner/session data, and repeat-import rejection verified.');
}finally{await a?.end();await b?.end();for(const db of [target,source])if(db){await db.stop();if(path.dirname(db.directory)===path.join(root,'.portfolio-dev')&&path.basename(db.directory).startsWith('test-'))await rm(db.directory,{recursive:true,force:true});}}
