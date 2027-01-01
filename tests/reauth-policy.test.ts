import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reauthModeForScope,reauthModeSchema,reauthPolicyScope} from '../lib/shared/reauth-policy';
import {setHourModes,hourModeEnabled} from '../lib/shared/phase4/consultations';

test('workspace verification preferences never weaken account or unknown actions',()=>{
 for(const scope of ['content.publish:x:1','section.skills.publish:x:1','project.archive:x:1','projects.curation.publish:1:x','media.retire:x:1','consultation.availability:1:x','consultation.approve:x:1','messages.reply:x:1']){
  assert.equal(reauthModeForScope(scope,'password'),'password');
  assert.equal(reauthModeForScope(scope,'mfa'),'mfa');
  assert.equal(reauthModeForScope(scope,'both'),'both');
 }
 for(const scope of ['security.password:1','security.reauth-policy:1:password','session.revoke:x','export.download:x:1','backup.retry:today:1','privacy.purge:x','unknown.action:x','content.publishFake:x'])
  assert.equal(reauthModeForScope(scope,'password'),'both');
 assert.equal(reauthModeSchema.safeParse('none').success,false);
 assert.equal(reauthPolicyScope(2,'mfa'),'security.reauth-policy:2:mfa');
});

test('both-mode date overrides preserve other hours and support partial existing modes',()=>{
 const original=[{start:480,end:720,modes:['online','in_person'] as ('online'|'in_person')[]}];
 const partial=setHourModes(original,540,['online'],false);
 const off=setHourModes(partial,540,['online','in_person'],false);
 for(const mode of ['online','in_person'] as const){
  assert.equal(hourModeEnabled(off,540,mode),false);
  assert.equal(hourModeEnabled(off,480,mode),true);
  assert.equal(hourModeEnabled(off,600,mode),true);
 }
 const on=setHourModes(off,540,['online','in_person'],true);
 assert.equal(hourModeEnabled(on,540,'online'),true);
 assert.equal(hourModeEnabled(on,540,'in_person'),true);
 assert.deepEqual(original,[{start:480,end:720,modes:['online','in_person']}]);
});
