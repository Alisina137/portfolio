import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type {SectionDefinition} from '../lib/server/phase2/definition';
import {getPool,withTransaction} from '../lib/server/db';
import {AppError} from '../lib/server/http';
import {publishProfiles} from '../lib/server/public-profile';
import {saveSection,readSection,reviewSection,publishSection,archiveSection,restoreSection,sectionHistory} from '../lib/server/phase2/sections';
import {layoutDefinition,appearanceDefinition,seoDefinition,policiesDefinition,websiteImagePath} from '../lib/server/phase2/c';
import {websiteMetadata,websiteRobots,websiteSitemap,verifiedWebsiteOrigin,publishedWebsiteImage} from '../lib/server/phase2/website-public';
import {blankLayout,blankAppearance,blankSeo,blankPolicies,moveOptionalSection,toggleOptionalSection,validateLayout,validateSeo,validatePolicies,websiteAppearance,websiteLayout,websitePolicies,type AppearanceDraft,type SeoDraft,type PoliciesDraft} from '../lib/shared/phase2/c';
import {sectionActionScope} from '../lib/shared/phase2/sections';
import {stageMedia,completeMedia,publishedImage} from '../lib/server/editorial/media';
import {GET as websiteImageGET} from '../app/api/public/website-media/[id]/[hash]/[variant]/route';

const session='synthetic-website-tests-only';
const proof='a'.repeat(43);
const failCode=(code:string)=>(e:unknown)=>e instanceof AppError&&e.code===code;
async function saved<T extends object,P extends object>(def:SectionDefinition<T,P>,draft:T){
 const current=await readSection(def);return saveSection(def,{version:current.version,content:draft});
}
async function publish<T extends object,P extends object>(def:SectionDefinition<T,P>,draft:T){
 const s=await saved(def,draft);assert.ok(s.draft);
 const review=await reviewSection(def,{version:s.version,revisionId:s.draft.id},session);
 assert.deepEqual(review.issues,{});assert.match(review.receipt,/^[a-f0-9]{64}$/);
 return publishSection(def,{version:s.version,revisionId:s.draft.id,receipt:review.receipt,proof,reviewed:true},session,async(_tx,scope,token)=>{assert.equal(scope,sectionActionScope(def.kind,'publish',s.draft!.id,s.version));assert.equal(token,proof)});
}
async function publicRows(kind:string){return (await getPool().query<{locale:string;projection:any;generation:string}>('SELECT locale,projection,generation FROM portfolio.section_public_snapshots WHERE kind=$1 ORDER BY locale',[kind])).rows;}
let savedProfileRows:any[]|undefined,savedGeneration:string|undefined;
after(async()=>{
 // Restore only the synthetic P01 profile projection in this fresh test cluster,
 // preserving shared runner independence; never access any hosted environment.
 if(savedProfileRows&&savedGeneration!==undefined)await withTransaction(async tx=>{
  await tx.query('DELETE FROM portfolio.public_snapshots');
  for(const row of savedProfileRows!)await tx.query('INSERT INTO portfolio.public_snapshots(locale,schema_version,generation,profile,published_at) VALUES($1,$2,$3,$4::jsonb,$5)',[row.locale,row.schema_version,row.generation,row.profile===null?null:JSON.stringify(row.profile),row.published_at]);
  await tx.query('UPDATE portfolio.publication_generation SET generation=$1 WHERE singleton=true',[savedGeneration]);
 });
 await getPool().end();
});
test('P02-C1: optional layout keyboard order and visibility, mandatory-path validation, draft isolation and reviewed publication',async()=>{
 const base=blankLayout();assert.deepEqual(validateLayout(base),{});
 assert.deepEqual(moveOptionalSection(base,'skills',-1),base);
 assert.deepEqual(moveOptionalSection(base,'cv',1),base);
 const next=toggleOptionalSection(moveOptionalSection(base,'experience',-1),'cv');
 assert.deepEqual(next.order,['hero','work','about','experience','skills','cv','services','contact']);assert.deepEqual(next.hidden,['cv']);
 const invalid={...base,order:[...base.order]};[invalid.order[2],invalid.order[3]]=[invalid.order[3]!,invalid.order[2]!];assert.ok(validateLayout(invalid).order);
 assert.ok(!websiteLayout({order:['hero'],hidden:['contact']}).hidden.includes('cv'));
 const initial=await saved(layoutDefinition,invalid);
 const blocked=await reviewSection(layoutDefinition,{version:initial.version,revisionId:initial.draft!.id},session);assert.ok(blocked.issues.order);assert.equal(blocked.receipt,'');assert.equal((await publicRows('layout')).length,0);
 const result=await publish(layoutDefinition,next);assert.equal(result.state.state,'published');
 const rows=await publicRows('layout');assert.equal(rows.length,2);assert.deepEqual(rows[0].projection,next);assert.deepEqual(rows[1].projection,next);assert.equal(rows[0].generation,rows[1].generation);
 await assert.rejects(saveSection(layoutDefinition,{version:initial.version,content:base}),failCode('CONFLICT'));
 const working=await saved(layoutDefinition,base);assert.deepEqual((await publicRows('layout'))[0].projection,next);
 assert.ok((await sectionHistory(layoutDefinition)).length>=3);
 const archive=await archiveSection(layoutDefinition,{version:working.version,revisionId:working.published!.id,proof,confirmed:true},async(_tx,scope)=>assert.equal(scope,sectionActionScope('layout','archive',working.published!.id,working.version)));
 assert.equal(archive.state.state,'archived');assert.ok((await publicRows('layout')).every(row=>row.projection===null));
});
test('P02-C2: exact brand and social media publication, invalid role/hash denial, private draft replacement and current-only website metadata',async()=>{
 const stage=await stageMedia({kind:'brand',label:'Synthetic test mark',rights:'Synthetic test fixture only',rightsConfirmed:true});
 const bytes=await sharp({create:{width:700,height:400,channels:3,background:'#1657b5'}}).png().toBuffer();
 const brand=await completeMedia(stage.id,bytes,'image/png','fixture.png',stage.version);
 const hash=(await getPool().query<{content_hash:string}>('SELECT content_hash FROM portfolio.editorial_assets WHERE id=$1',[brand.id])).rows[0].content_hash;
 const path=websiteImagePath(brand.id,hash,'480');
 const appearance:AppearanceDraft={...blankAppearance(),defaultTheme:'dark',monogramId:brand.id,faviconId:brand.id};
 await saved(appearanceDefinition,appearance);
 await assert.rejects(publishedWebsiteImage(brand.id,hash,'480'),failCode('NOT_FOUND'));
 const result=await publish(appearanceDefinition,appearance);assert.equal(result.state.state,'published');
 const rows=await publicRows('appearance');assert.deepEqual(rows[0].projection,{defaultTheme:'dark',defaultLocale:'en',monogramPath:path,faviconPath:path});
 assert.equal(rows[0].generation,rows[1].generation);assert.equal(websiteAppearance(rows[0].projection).defaultTheme,'dark');
 assert.ok(!JSON.stringify(rows).includes('/storage/'));
 assert.ok((await getPool().query('SELECT role FROM portfolio.section_asset_references WHERE revision_id=$1 AND asset_id=$2',[result.state.published!.id,brand.id])).rows.length===2);
 await assert.rejects(publishedImage(brand.id,hash,'480'),failCode('NOT_FOUND'));
 await assert.rejects(publishedWebsiteImage(brand.id,'0'.repeat(64),'480'),failCode('NOT_FOUND'));
 await assert.rejects(publishedWebsiteImage(brand.id,hash,'960'),failCode('NOT_FOUND'));
 const image=await publishedWebsiteImage(brand.id,hash,'480');assert.equal((await sharp(image.data).metadata()).width,480);
 const params=Promise.resolve({id:brand.id,hash,variant:'480'}),origin='http://localhost:3000'+path;
 const response=await websiteImageGET(new Request(origin),{params});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/webp');assert.match(response.headers.get('cache-control')??'',/max-age=0/);
 const unchanged=await websiteImageGET(new Request(origin,{headers:{'If-None-Match':image.etag}}),{params});assert.equal(unchanged.status,304);
 const newDraft=await saved(appearanceDefinition,blankAppearance());assert.equal((await publicRows('appearance'))[0].projection.faviconPath,path);assert.ok((await publishedWebsiteImage(brand.id,hash,'480')).data.length);
 assert.deepEqual((await websiteMetadata('en')).icons,{icon:path});
 const archive=await archiveSection(appearanceDefinition,{version:newDraft.version,revisionId:newDraft.published!.id,confirmed:true,proof},async()=>{});
 await assert.rejects(publishedWebsiteImage(brand.id,hash,'480'),failCode('NOT_FOUND'));
 assert.equal((await websiteImageGET(new Request(origin,{headers:{'If-None-Match':image.etag}}),{params})).status,404);
 assert.deepEqual((await websiteMetadata('fa')).icons,{icon:'/icon.svg'});
 await restoreSection(appearanceDefinition,{version:archive.state.version,revisionId:result.state.published!.id,proof,confirmed:true},async()=>{});
 await assert.rejects(publishedWebsiteImage(brand.id,hash,'480'),failCode('NOT_FOUND'));

 const seo:SeoDraft={en:{title:'Synthetic English title',description:'Test description',socialTitle:'',socialDescription:'',socialImageAlt:'Test mark'},fa:{title:'عنوان آزمایشی',description:'توضیح آزمایشی',socialTitle:'',socialDescription:'',socialImageAlt:'نشان آزمایشی'},socialImageId:brand.id};
 assert.deepEqual(validateSeo(seo),{});
 savedProfileRows=(await getPool().query('SELECT * FROM portfolio.public_snapshots')).rows;
 savedGeneration=String((await getPool().query('SELECT generation FROM portfolio.publication_generation WHERE singleton=true')).rows[0].generation);
 if(savedProfileRows!.some(row=>row.profile!==null))await withTransaction(tx=>publishProfiles(tx,{en:null,fa:null}));
 const seoDraft=await saved(seoDefinition,seo);
 const blocked=await reviewSection(seoDefinition,{version:seoDraft.version,revisionId:seoDraft.draft!.id},session);assert.ok(blocked.issues.target);assert.equal(blocked.receipt,'');
 const tinyProfile={displayName:'Synthetic test',professionalTitle:'Test engineer',heroIntroduction:'Test only',aboutSummary:'Test fixture'};
 await withTransaction(tx=>publishProfiles(tx,{en:tinyProfile,fa:{...tinyProfile,displayName:'نمونه آزمایشی'}}));
 const published=await publish(seoDefinition,seo);assert.equal(published.state.state,'published');
 const sr=await publicRows('seo');assert.equal(sr[0].projection.socialTitle,'Synthetic English title');assert.equal(sr[1].projection.socialTitle,'عنوان آزمایشی');
 const socialPath=websiteImagePath(brand.id,hash,'960');assert.equal(sr[0].projection.socialImagePath,socialPath);assert.equal(sr[1].projection.socialImageAlt,'نشان آزمایشی');
 assert.ok((await publishedWebsiteImage(brand.id,hash,'960')).data.length);
 assert.equal(verifiedWebsiteOrigin(),null);
 const metadata=await websiteMetadata('fa');assert.equal(metadata.title,'عنوان آزمایشی');assert.deepEqual(metadata.robots,{index:false,follow:false});assert.ok(!metadata.alternates);assert.ok(!(metadata.openGraph as {images?:unknown})?.images);
 assert.equal((await websiteSitemap()).length,0);assert.deepEqual(await websiteRobots(),{rules:{userAgent:'*',disallow:'/'}});
 await saved(seoDefinition,{...seo,en:{...seo.en,title:'UNPUBLISHED PRIVATE TITLE'}});
 assert.equal((await websiteMetadata('en')).title,'Synthetic English title');
 const current=await readSection(seoDefinition);await archiveSection(seoDefinition,{version:current.version,revisionId:current.published!.id,proof,confirmed:true},async()=>{});
 await assert.rejects(publishedWebsiteImage(brand.id,hash,'960'),failCode('NOT_FOUND'));
 assert.equal((await websiteMetadata('en')).title,'Alisina Sarwari · Portfolio');
});
test('P02-C3: bilingual owner-reviewed policies, missing policy stays absent, exact version and failed stale publication; no index or analytics consent bypass',async()=>{
 const blank=blankPolicies();assert.ok(validatePolicies(blank).privacy);assert.ok(validatePolicies(blank).reviewedAccuracy);
 const draft:PoliciesDraft={...blank,privacy:{en:{title:'Synthetic privacy title',summary:'Test only',body:'## Test section\nNot actual legal text.'},fa:{title:'عنوان آزمایشی حریم خصوصی',summary:'فقط آزمایش',body:'## بخش آزمایشی\nمتن حقیقی حقوقی نیست.'}},reviewedAccuracy:false};
 const s=await saved(policiesDefinition,draft);
 const bad=await reviewSection(policiesDefinition,{version:s.version,revisionId:s.draft!.id},session);assert.ok(bad.issues.reviewedAccuracy);assert.equal(bad.receipt,'');
 const missing={...draft,reviewedAccuracy:true,privacy:{...draft.privacy,fa:{...draft.privacy.fa,body:''}}};assert.ok(validatePolicies(missing)['privacy.fa.body']);
 const result=await publish(policiesDefinition,{...draft,reviewedAccuracy:true});
 const rows=await publicRows('policies'),en=websitePolicies(rows[0].projection)!;
 assert.equal(en.privacy?.title,'Synthetic privacy title');assert.equal(en.terms,undefined);assert.equal(en.consent,undefined);
 assert.equal(en.version,result.state.published?.sequence);assert.ok(Number.isFinite(Date.parse(en.effectiveAt)));assert.equal(rows[0].projection.effectiveAt,rows[1].projection.effectiveAt);
 assert.equal((await websiteMetadata('fa','privacy')).title,'عنوان آزمایشی حریم خصوصی');assert.equal((await websiteMetadata('en','terms')).title,'Terms of use');assert.deepEqual((await websiteMetadata('en','privacy')).robots,{index:false,follow:false});
 await saved(policiesDefinition,{...draft,reviewedAccuracy:true,privacy:{...draft.privacy,en:{...draft.privacy.en,title:'PRIVATE UNSAVED POLICY'}}});
 assert.equal((await websiteMetadata('en','privacy')).title,'Synthetic privacy title');
 await assert.rejects(archiveSection(policiesDefinition,{version:result.state.version,revisionId:result.state.published!.id,proof,confirmed:true},async()=>{}),failCode('CONFLICT'));
 const latest=await readSection(policiesDefinition);await archiveSection(policiesDefinition,{version:latest.version,revisionId:result.state.published!.id,proof,confirmed:true},async()=>{});
 assert.ok((await publicRows('policies')).every(row=>row.projection===null));
 assert.equal((await websiteMetadata('en','privacy')).title,'Privacy policy');
 assert.deepEqual(await websiteRobots(),{rules:{userAgent:'*',disallow:'/'}});
 assert.equal((await websiteSitemap()).length,0);
});
