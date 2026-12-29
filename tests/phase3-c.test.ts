import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {getPool,withTransaction} from '../lib/server/db';
import {AppError} from '../lib/server/http';
import {createProject,readProject,reviewProject,publishProject,archiveProject} from '../lib/server/phase3/projects';
import {blankProject,projectActionScope,type ProjectState} from '../lib/shared/phase3/projects';
import {readCuration,saveCuration,reviewCuration,publishCuration,readPublicCuration,readEligibleRelations} from '../lib/server/phase3/curation';
import {curationScope,curationSchema,assignCuration,moveCuration,sanitizePublicCuration} from '../lib/shared/phase3/curation';
import {fetchPublicRepository,lookupImport,createImportedDraft} from '../lib/server/phase3/github-import';
import {repositoryIdentity} from '../lib/shared/phase3/github-import';
import {stageMedia,completeMedia,publishedImage,privateImage,assetDetails,retireMedia,updateMediaMetadata,assetsPage} from '../lib/server/editorial/media';
import {GET,POST,PATCH} from '../app/api/admin/project-tools/[[...path]]/route';
import {GET as mediaGet} from '../app/api/admin/media/[...path]/route';

const failCode=(code:string)=>(e:unknown)=>e instanceof AppError&&e.code===code;
const session='phase3-c-test-session',proof='a'.repeat(43);
const pair=(en:string,fa:string)=>({en,fa});
const repo={private:false,visibility:'public',name:'example-app',description:'Only public metadata',language:'TypeScript',html_url:'https://github.com/example-owner/example-app',full_name:'example-owner/example-app',owner:{login:'example-owner'}};
const json=(o:unknown,status=200)=>new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json'}});
const responseFetch=(o:unknown,status=200)=>async()=>json(o,status);
after(async()=>{await getPool().end()});

test('GitHub public metadata imports require exact canonical public locator, no credentials, no redirects or arbitrary source',async()=>{
 for(const input of ['http://github.com/example-owner/example-app','https://github.com.evil.test/example-owner/example-app','https://user@github.com/example-owner/example-app','https://github.com/example-owner/example-app?token=abc','https://github.com/example-owner/example-app/issues','https://github.com/example-owner/../secret','https://github.com/example-owner/%2f','https://github.com/example-owner/example-app#fragment','https://127.0.0.1/a/b','example-owner/example-app.git','//github.com/example-owner/example-app','example-owner/..'])assert.equal(repositoryIdentity(input),null,input);
 assert.deepEqual(repositoryIdentity('https://github.com/example-owner/example-app'),{owner:'example-owner',name:'example-app'});
 let called=false;
 const result=await fetchPublicRepository('example-owner/example-app',async(url,options)=>{
  called=true;assert.equal(url,'https://api.github.com/repos/example-owner/example-app');assert.equal(options?.redirect,'error');assert.equal(options?.credentials,'omit');assert.equal(options?.method,'GET');const headers=new Headers(options?.headers);assert.equal(headers.has('authorization'),false);assert.equal(headers.has('cookie'),false);
  return json({...repo,ssh_url:'git@example',clone_url:'https://private.example',permissions:{admin:true},topics:['unselected']});
 });
 assert.ok(called);assert.deepEqual(result,{repository:'example-owner/example-app',title:'example-app',summary:'Only public metadata',language:'TypeScript',repositoryUrl:'https://github.com/example-owner/example-app'});
 await assert.rejects(fetchPublicRepository('http://169.254.169.254/metadata',async()=>{assert.fail('Invalid locator made a request')}),failCode('INVALID_INPUT'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({...repo,private:true})),failCode('NOT_FOUND'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({...repo,visibility:'internal'})),failCode('NOT_FOUND'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({...repo,html_url:'https://evil.test'})),failCode('NOT_FOUND'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({...repo,full_name:'different/secret'})),failCode('NOT_FOUND'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({},404)),failCode('NOT_FOUND'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',responseFetch({},429)),failCode('RATE_LIMITED'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',async()=>new Response(null,{status:302,headers:{location:'http://evil.test'}})),failCode('UNAVAILABLE'));
 await assert.rejects(fetchPublicRepository('example-owner/example-app',async()=>json({...repo,description:'x'.repeat(150000)})),failCode('UNAVAILABLE'));
 const review=await lookupImport('example-owner/example-app',randomUUID(),session,responseFetch(repo));assert.ok(review.receipt);
 await assert.rejects(createImportedDraft({receipt:review.receipt,fields:['title'],confirmed:true},'wrong-session'),failCode('CONFLICT'));
 await assert.rejects(createImportedDraft({receipt:review.receipt,fields:['privateToken'],confirmed:true},session),failCode('INVALID_INPUT'));
 await assert.rejects(createImportedDraft({receipt:review.receipt,fields:['title','title'],confirmed:true},session),failCode('INVALID_INPUT'));
 const created=await createImportedDraft({receipt:review.receipt,fields:['title','repositoryLink'],confirmed:true},session);
 const current=await readProject(created.id);assert.equal(current.state,'draft');assert.equal(current.published,null);assert.equal(current.draft?.content.title.en,repo.name);assert.equal(current.draft?.content.title.fa,'');assert.equal(current.draft?.content.summary.en,'');assert.deepEqual(current.draft?.content.technologies,[]);assert.equal(current.draft?.content.links[0].url,repo.html_url);
 await assert.rejects(createImportedDraft({receipt:review.receipt,fields:['title'],confirmed:true},session),failCode('CONFLICT'));
 assert.ok(!(await readEligibleRelations()).projects.some(p=>p.id===created.id));
});

async function fixture(n:string,cover?:string){
 const out=blankProject();out.slug='phase3-c-'+n+'-'+randomUUID().slice(0,8);out.title=pair('Synthetic '+n,'آزمایشی '+n);out.summary=pair('Examples only','فقط نمونه');out.overview=pair('Test case','نمونه آزمایش');out.problem=pair('Test problem','مسئله آزمایش');out.role=pair('Test role','نقش آزمایش');out.platforms=['Web'];if(cover)out.cover={assetId:cover,alt:pair('Test screenshot','تصویر آزمایشی')};
 return createProject({content:out});
}
async function publish(p:ProjectState){
 const r=await reviewProject(p.id,{version:p.version,revisionId:p.draft!.id},session);assert.deepEqual(r.issues,{});assert.ok(r.receipt);
 return (await publishProject(p.id,{version:p.version,revisionId:p.draft!.id,receipt:r.receipt,proof,reviewed:true},session,async(_,scope)=>assert.equal(scope,projectActionScope(p.id,'publish',p.draft!.id,p.version)))).state;
}
async function archive(p:ProjectState){
 return archiveProject(p.id,{version:p.version,revisionId:p.published!.id,confirmed:true,proof},async(_,scope)=>assert.equal(scope,projectActionScope(p.id,'archive',p.published!.id,p.version)));
}
test('real private project media and atomic curation: draft denial, historical safeguard, eligibility, exact version/review, order, archive',async()=>{
 const staged=await stageMedia({kind:'project',classification:'project_screenshot',label:'Synthetic private screenshot',rights:'Generated fixture only',rightsConfirmed:true});
 const bytes=await sharp({create:{width:48,height:32,channels:3,background:'#315fbd'}}).png().toBuffer();
 const asset=await completeMedia(staged.id,bytes,'image/png','test.png',staged.version);
 assert.equal(asset.kind,'project');assert.equal(asset.classification,'project_screenshot');assert.equal(asset.state,'validated');assert.ok((await privateImage(asset.id)).data.length);
 const hash=(await getPool().query<{content_hash:string}>('SELECT content_hash FROM portfolio.editorial_assets WHERE id=$1',[asset.id])).rows[0].content_hash;
 await assert.rejects(publishedImage(asset.id,hash,'960'),failCode('NOT_FOUND'));
 const assets=await assetsPage(new URLSearchParams({kind:'project',classification:'project_screenshot',q:'Synthetic private screenshot',page:'0'}));assert.ok(assets.items.some(a=>a.id===asset.id));
 const draftOnly=await fixture('draft-only',asset.id),first=await fixture('first',asset.id),second=await fixture('second'),third=await fixture('third');
 assert.ok((await assetDetails(asset.id)).references?.some(r=>r.projectReference&&r.recordId===first.id&&r.draft&&!r.published));
 await assert.rejects(withTransaction(tx=>retireMedia(tx,asset.id,asset.version)),failCode('CONFLICT'));
 await assert.rejects(publishedImage(asset.id,hash,'960'),failCode('NOT_FOUND'));
 const p1=await publish(first),p2=await publish(second),p3=await publish(third);
 assert.ok((await publishedImage(asset.id,hash,'960')).data.length);
 // Even a test-inserted reference not present in the exact published projection
 // cannot authorize its private bytes. No such reference is created by the app.
 const extraStage=await stageMedia({kind:'project',label:'Test unprojected reference',rights:'Test fixture',rightsConfirmed:true});
 const extra=await completeMedia(extraStage.id,bytes,'image/png','test.png',extraStage.version);
 const extraHash=(await getPool().query<{content_hash:string}>('SELECT content_hash FROM portfolio.editorial_assets WHERE id=$1',[extra.id])).rows[0].content_hash;
 await getPool().query('INSERT INTO portfolio.project_asset_references(revision_id,asset_id,role) VALUES($1,$2,$3)',[p1.published!.id,extra.id,'test.unprojected']);
 await assert.rejects(publishedImage(extra.id,extraHash,'960'),failCode('NOT_FOUND'));

 await assert.rejects(publishedImage(asset.id,'f'.repeat(64),'960'),failCode('NOT_FOUND'));
 assert.ok((await assetDetails(asset.id)).references?.some(r=>r.projectReference&&r.recordId===first.id&&r.published));
 const relations=await readEligibleRelations();assert.ok(relations.projects.some(p=>p.id===p1.id));assert.ok(!relations.projects.some(p=>p.id===draftOnly.id));
 const initial=await readCuration();assert.ok(initial.published.orderedIds.includes(p1.id));assert.ok(!initial.published.featuredIds.includes(p1.id));assert.ok(initial.eligible.some(p=>p.id===p2.id));assert.ok(!initial.eligible.some(p=>p.id===draftOnly.id));
 assert.equal(curationSchema.safeParse({flagshipId:p1.id,featuredIds:[p1.id],orderedIds:[]}).success,false);
 await assert.rejects(saveCuration({version:initial.version,curation:{flagshipId:draftOnly.id,featuredIds:[],orderedIds:initial.eligible.map(p=>p.id)}}),failCode('INVALID_INPUT'));
 const arranged=assignCuration(assignCuration(initial.draft,p1.id,'flagship'),p2.id,'featured');
 const draft=await saveCuration({version:initial.version,curation:arranged});assert.deepEqual(draft.published,initial.published);assert.equal(draft.draft.flagshipId,p1.id);assert.ok(draft.draft.featuredIds.includes(p2.id));
 await assert.rejects(saveCuration({version:initial.version,curation:arranged}),failCode('CONFLICT'));
 const review=await reviewCuration({version:draft.version},session);assert.deepEqual(review.draft,arranged);
 const publishInput={version:draft.version,receipt:review.receipt,proof,confirmed:true as const};
 await assert.rejects(publishCuration(publishInput,'wrong-session',async()=>{}),failCode('CONFLICT'));
 await assert.rejects(publishCuration(publishInput,session,async()=>{throw new AppError('FORBIDDEN','security.freshProofRequired')}),failCode('FORBIDDEN'));
 const posted=await publishCuration(publishInput,session,async(_,scope)=>assert.equal(scope,curationScope(draft.version,review.receipt)));
 assert.deepEqual(posted.state.published,arranged);assert.equal((await readPublicCuration()).flagshipId,p1.id);
 await assert.rejects(publishCuration(publishInput,session,async()=>{}),failCode('CONFLICT'));
 const draft2=await saveCuration({version:posted.state.version,curation:assignCuration(posted.state.draft,p3.id,'featured')});
 const review2=await reviewCuration({version:draft2.version},session);
 await archive(p1);
 const afterArchive=await readCuration();assert.equal(afterArchive.published.flagshipId,null);assert.equal(afterArchive.draft.flagshipId,null);assert.ok(!afterArchive.eligible.some(p=>p.id===p1.id));assert.ok(afterArchive.version>draft2.version);
 await assert.rejects(publishCuration({version:draft2.version,receipt:review2.receipt,proof,confirmed:true},session,async()=>{}),failCode('CONFLICT'));
 await assert.rejects(publishedImage(asset.id,hash,'960'),failCode('NOT_FOUND')); // other references are private or historical
 const current=await assetDetails(asset.id);const metadata=await updateMediaMetadata(asset.id,{version:current.version,label:'Private new label',labelFa:'برچسب خصوصی',classification:'project_diagram',altEn:'Test alt',altFa:'متن آزمایش',captionEn:'New private caption',captionFa:'شرح خصوصی',rights:'Generated test fixture',rightsConfirmed:true});assert.equal(metadata.captionEn,'New private caption');
 assert.ok(metadata.referenceCount>0);await assert.rejects(withTransaction(tx=>retireMedia(tx,asset.id,metadata.version)),failCode('CONFLICT'));
 const unattached=await stageMedia({kind:'project',label:'Unattached test',rights:'Test',rightsConfirmed:true});await withTransaction(tx=>retireMedia(tx,unattached.id,unattached.version));
 assert.equal((await assetDetails(unattached.id)).state,'retired');
 const archivedAssets=await assetsPage(new URLSearchParams({kind:'project',state:'retired',q:'Unattached',page:'0'}));assert.ok(archivedAssets.items.some(a=>a.id===unattached.id));
 await archive(p2);await archive(p3);
});
test('curation deterministic fallback and keyboard-order helpers never duplicate or promote unpublished IDs',()=>{
 const ids=Array.from({length:5},()=>randomUUID());const [p1,p2,p3,p4,unavailable]=ids;
 const c=sanitizePublicCuration({flagshipId:unavailable,featuredIds:[p1,p1,unavailable],orderedIds:[p2,p1]},[p1,p2,p3,p4]);assert.deepEqual(c,{flagshipId:null,featuredIds:[p1],orderedIds:[p2,p3,p4]});
 const moved=moveCuration(c,'orderedIds',p3,-1);assert.deepEqual(moved.orderedIds,[p3,p2,p4]);const promoted=assignCuration(assignCuration(moved,p3,'flagship'),p4,'flagship');assert.equal(promoted.flagshipId,p4);assert.ok(promoted.orderedIds.includes(p3));assert.equal(curationSchema.safeParse(promoted).success,true);
});
test('all project-tool APIs and extended media listing independently authenticate and enforce same-origin writes',async()=>{
 const origin='http://localhost:3000',context=(path:string[])=>({params:Promise.resolve({path})});
 for(const route of ['curation','relations']){
  const denied=await GET(new Request(origin+'/api/admin/project-tools/'+route),context([route]));assert.equal(denied.status,401);
 }
 for(const parts of [['import','lookup'],['import','create'],['curation','review'],['curation','publish']]){
  const csrf=await POST(new Request(origin+'/api/admin/project-tools/'+parts.join('/'),{method:'POST',headers:{origin:'https://evil.example','content-type':'application/json'},body:'{}'}),context(parts));assert.equal(csrf.status,403);
  const auth=await POST(new Request(origin+'/api/admin/project-tools/'+parts.join('/'),{method:'POST',headers:{origin,'content-type':'application/json'},body:'{}'}),context(parts));assert.equal(auth.status,401);
 }
 const patch=await PATCH(new Request(origin+'/api/admin/project-tools/curation',{method:'PATCH',headers:{origin,'content-type':'application/json'},body:'{}'}),context(['curation']));assert.equal(patch.status,401);
 const media=await mediaGet(new Request(origin+'/api/admin/media/list?page=0'),{params:Promise.resolve({path:['list']})});assert.equal(media.status,401);
});
