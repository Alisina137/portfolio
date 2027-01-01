import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {migrationSource,migrationDigest,matchesLocalMigrationDigest} from '../scripts/migration-source.mjs';
test('migration checksum is stable across Windows and Unix without accepting changed SQL',async()=>{
 const sql=await readFile(new URL('../migrations/0020_owner_reauth_preference.sql',import.meta.url),'utf8');
 const lf=migrationSource(sql),crlf=lf.replace(/\n/g,'\r\n');
 assert.equal(migrationDigest(lf),'9d4ec3334e9b4b464d64a96c95d9874229ca35b64ea3186c5cc6f21db506dad4');
 assert.equal(migrationDigest(crlf),migrationDigest(lf));
 const legacy=createHash('sha256').update(crlf).digest('hex');
 assert.equal(matchesLocalMigrationDigest(lf,legacy),true);
 assert.notEqual(migrationDigest(crlf+'-- changed'),migrationDigest(lf));
 assert.equal(matchesLocalMigrationDigest(lf+'-- changed',legacy),false);
});
