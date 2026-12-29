import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {getPool} from '../lib/server/db';
import {queryPublishedSnapshot} from '../lib/server/public-profile';
import {publicSnapshotETag} from '../lib/shared/public-profile';
import {blankProject,projectActionScope,type ProjectContent,type ProjectState} from '../lib/shared/phase3/projects';
import {curationScope} from '../lib/shared/phase3/curation';
import {createProject,saveProject,reviewProject,publishProject,archiveProject,readPublicProject} from '../lib/server/phase3/projects';
import {readCuration,saveCuration,reviewCuration,publishCuration} from '../lib/server/phase3/curation';
import {dashboard,auditHistory} from '../lib/server/operations/service';

after(async()=>{await getPool().end()});
const session='synthetic-phase3-integrated-test',proof='P'.repeat(43);
function project(slug:string,title:string,related:string[]=[]):ProjectContent{
 const p=blankProject();
 return {...p,slug,status:'in-development',platforms:['Web'],title:{en:title,fa:'نمونه آزمایشی '+title},
  summary:{en:'Isolated synthetic fixture only',fa:'نمونه آزمایشی جداگانه'},
  overview:{en:'Full case content retained on detail only',fa:'محتوای کامل تنها در جزئیات'},
  problem:{en:'A synthetic test problem',fa:'مشکل آزمایشی'},
  role:{en:'Synthetic fixture author',fa:'نویسنده آزمایشی'},
  related:{skills:[],services:[],projects:related}};
}
async function publish(state:ProjectState){
 const draft=state.draft!;
 const review=await reviewProject(state.id,{version:state.version,revisionId:draft.id},session);
 assert.deepEqual(review.issues,{});assert.ok(review.receipt);
 return publishProject(state.id,{version:state.version,revisionId:draft.id,receipt:review.receipt,reviewed:true,proof},session,async(_tx,scope,provided)=>{
  assert.equal(scope,projectActionScope(state.id,'publish',draft.id,state.version));assert.equal(provided,proof);
 });
}
async function archive(state:ProjectState){
 const revisionId=state.published!.id;
 return archiveProject(state.id,{version:state.version,revisionId,confirmed:true,proof},async(_tx,scope,provided)=>{
  assert.equal(scope,projectActionScope(state.id,'archive',revisionId,state.version));assert.equal(provided,proof);
 });
}
test('Phase 3 homepage, direct case, curation and owner draft counts share current published generation',async()=>{
 const start=await queryPublishedSnapshot('en');
 const draftCount=(await dashboard()).drafts?.total;
 assert.equal(typeof draftCount,'number');
 let a=await createProject({content:project('phase3-integration-alpha','Synthetic alpha')});
 assert.equal((await dashboard()).drafts?.total,draftCount!+1);
 assert.equal(await readPublicProject('en','phase3-integration-alpha'),null);
 assert.equal(publicSnapshotETag(await queryPublishedSnapshot('en')),publicSnapshotETag(start));
 let pa=await publish(a);a=pa.state;
 const en=await queryPublishedSnapshot('en'),fa=await queryPublishedSnapshot('fa');
 assert.equal(en.generation,pa.generation);assert.equal(fa.generation,pa.generation);
 assert.equal(en.projects.find(p=>p.id===a.id)?.title,'Synthetic alpha');
 assert.ok(!Object.hasOwn(en.projects.find(p=>p.id===a.id)!,'overview'));
 const detail=await readPublicProject('en','phase3-integration-alpha');
 assert.equal(detail?.project.overview,'Full case content retained on detail only');
 assert.equal((await dashboard()).drafts?.total,draftCount);
 let b=await createProject({content:project('phase3-integration-beta','Synthetic beta',[a.id])});
 let pb=await publish(b);b=pb.state;
 let c=await readCuration();
 assert.ok(c.published.orderedIds.includes(a.id)&&c.published.orderedIds.includes(b.id));
 c=await saveCuration({version:c.version,curation:{flagshipId:a.id,featuredIds:[b.id],orderedIds:c.eligible.map(p=>p.id).filter(id=>id!==a.id&&id!==b.id)}});
 const review=await reviewCuration({version:c.version},session);
 const currentSnapshot=await queryPublishedSnapshot('en');assert.notEqual(currentSnapshot.curation.flagshipId,a.id);
 const curated=await publishCuration({version:c.version,receipt:review.receipt,proof,confirmed:true},session,async(_tx,scope,provided)=>{assert.equal(scope,curationScope(c.version,review.receipt));assert.equal(provided,proof)});
 let afterCuration=await queryPublishedSnapshot('en');assert.equal(afterCuration.generation,curated.generation);assert.equal(afterCuration.curation.flagshipId,a.id);assert.ok(afterCuration.curation.featuredIds.includes(b.id));
 // Draft update may not mutate the previous approved public revision or ETag.
 a=await saveProject(a.id,{version:a.version,content:{...a.draft!.content,title:{en:'Private changed title',fa:'عنوان خصوصی'}}});
 assert.equal((await queryPublishedSnapshot('en')).projects.find(p=>p.id===a.id)?.title,'Synthetic alpha');
 assert.equal(publicSnapshotETag(await queryPublishedSnapshot('en')),publicSnapshotETag(afterCuration));
 const archived=await archive(a);a=archived.state;
 const withdrawn=await queryPublishedSnapshot('en');
 assert.equal(withdrawn.generation,archived.generation);assert.equal(await readPublicProject('en','phase3-integration-alpha'),null);
 assert.ok(!withdrawn.projects.some(p=>p.id===a.id));assert.ok(!withdrawn.curation.featuredIds.includes(a.id));assert.notEqual(withdrawn.curation.flagshipId,a.id);
 assert.deepEqual(withdrawn.projects.find(p=>p.id===b.id)?.related.projects,[]);
 assert.deepEqual((await readPublicProject('fa','phase3-integration-beta'))?.project.related.projects,[]);
 const history=await auditHistory({category:'publication',outcome:'all',days:30,page:0});
 assert.ok(history.items.some(x=>x.action==='project.archived'&&x.origin==='/admin/projects/'+a.id));
 await archive(b);
});
