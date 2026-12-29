import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {getPool} from '../lib/server/db';
import {AppError} from '../lib/server/http';
import {completeMedia} from '../lib/server/editorial/media';
import {blankProject,blankProjectStep,projectContentSchema,projectActionScope,validateProject,sanitizePublicProjects,type ProjectContent,type ProjectState} from '../lib/shared/phase3/projects';
import {createProject,readProject,listProjects,saveProject,projectHistory,reviewProject,publishProject,archiveProject,restoreProject,readPublicProjects,readPublicProject} from '../lib/server/phase3/projects';
const pair=(en:string,fa:string)=>({en,fa});
const proof='a'.repeat(43),scope='test-owner-session';
const fail=(code:string)=>(e:unknown)=>e instanceof AppError&&e.code===code;
const valid=(slug:string):ProjectContent=>({...blankProject(),slug,status:'in-development',platforms:['Web'],title:pair('Actual synthetic project','پروژه آزمایشی'),summary:pair('Synthetic summary','خلاصه آزمایشی'),overview:pair('Synthetic overview','معرفی آزمایشی'),problem:pair('Synthetic issue','مسئله آزمایشی'),role:pair('Synthetic role','نقش آزمایشی'),features:pair('Known features','امکانات'),architecture:pair('Actual structure','ساختار'),links:[{url:'https://example.test/public',verified:true,label:pair('Demo','نمونه')}]});
async function media(){
 const id=randomUUID();
 // Stage directly only in the isolated test DB so this core test also runs
 // before the independent Group C upload UI extension is integrated.
 await getPool().query("INSERT INTO portfolio.editorial_assets(id,label,kind,rights,state,classification) VALUES($1,'Synthetic project image','project','Generated synthetic test pattern','staging','reviewed_still')",[id]);
 return completeMedia(id,await sharp({create:{width:32,height:24,channels:3,background:'#2468aa'}}).png().toBuffer(),'image/png','synthetic.png',1);
}
const review=(s:ProjectState)=>reviewProject(s.id,{version:s.version,revisionId:s.draft!.id},scope);
async function publish(s:ProjectState){const r=await review(s);assert.deepEqual(r.issues,{});assert.ok(r.receipt);return (await publishProject(s.id,{version:s.version,revisionId:s.draft!.id,receipt:r.receipt,proof,reviewed:true},scope,async(_tx,exact)=>assert.equal(exact,projectActionScope(s.id,'publish',s.draft!.id,s.version)))).state}
after(async()=>getPool().end());
test('project schema permits incomplete drafts but validates exact ordered pairs, status, and verified links at publication',()=>{
 const d=blankProject();
 assert.ok(projectContentSchema.safeParse(d).success);assert.ok(Object.keys(validateProject(d)).includes('title.en'));
 const s=blankProjectStep(randomUUID());d.walkthrough=[s];
 assert.ok(validateProject(d)['walkthrough.'+s.id+'.assetId']);assert.ok(validateProject(d)['walkthrough.'+s.id+'.description.en']);
 assert.equal(projectContentSchema.safeParse({...d,gallery:[s]}).success,false);
 for(const url of ['bad URL','https://127.0.0.1/','https://[::1]/','https://u:p@example.test','http://example.test','javascript:alert(1)','https://localhost','https://a.local'])assert.equal(projectContentSchema.safeParse({...d,links:[{url,verified:true,label:pair('link','پیوند')}]}).success,false,url);
 const v=valid('synthetic-case');v.links[0].verified=false;assert.ok(validateProject(v)['links.0.verified']);assert.equal(projectContentSchema.safeParse({...v,status:'unknown'}).success,false);
});
test('real PostgreSQL project lifecycle preserves exact draft/media history, bilingual order, atomic generation and archive/slug eligibility',async()=>{
 const asset=await media(),other=await media(),first=blankProjectStep(randomUUID()),second=blankProjectStep(randomUUID());
 let s=await createProject({content:blankProject()});const id=s.id,initial=s.draft!.id;
 assert.equal(s.state,'draft');assert.equal((await readPublicProjects('en')).projects.length,0);
 const rejected=await review(s);assert.equal(rejected.receipt,'');assert.ok(rejected.issues['title.en']);
 await assert.rejects(saveProject(id,{version:0,content:blankProject()}),fail('CONFLICT'));
 const data=valid('synthetic-case');
 data.cover={assetId:asset.id,alt:pair('Cover','تصویر')};
 data.walkthrough=[{...first,assetId:asset.id,heading:pair('First','اول'),description:pair('First explanation','شرح اول'),alt:pair('First screenshot','تصویر اول')},{...second,assetId:other.id,heading:pair('Second','دوم'),description:pair('Second explanation','شرح دوم'),alt:pair('Second screenshot','تصویر دوم')}];
 data.gallery=[{...blankProjectStep(randomUUID()),assetId:asset.id,alt:pair('Extra','اضافی')}];
 // A missing description is persistable but blocks publication.
 let incomplete={...data,walkthrough:[{...data.walkthrough[0],description:pair('','')},data.walkthrough[1]]};
 s=await saveProject(id,{version:s.version,content:incomplete});assert.ok((await review(s)).issues['walkthrough.'+first.id+'.description.en']);
 s=await saveProject(id,{version:s.version,content:data});const before=s.draft!.id,verified=await review(s);
 assert.ok(verified.receipt);assert.equal(s.draft!.content.walkthrough[0].classification,'reviewed_still');
 const request={version:s.version,revisionId:before,receipt:verified.receipt,proof,reviewed:true as const};
 await assert.rejects(publishProject(id,request,'different-session',async()=>{}),fail('CONFLICT'));
 const out=await publishProject(id,request,scope,async(_tx,exact)=>assert.equal(exact,projectActionScope(id,'publish',before,s.version)));s=out.state;
 assert.equal(s.state,'published');assert.equal(s.published!.id,before);
 const en=await readPublicProject('en','synthetic-case'),fa=await readPublicProject('fa','synthetic-case');
 assert.ok(en&&fa);assert.deepEqual(en.project.walkthrough.map(x=>x.id),[first.id,second.id]);assert.deepEqual(fa.project.walkthrough.map(x=>x.description),['شرح اول','شرح دوم']);assert.equal(en.project.status,'in-development');assert.equal(en.project.cover?.classification,'reviewed_still');assert.equal((await readPublicProjects('en')).generation,out.generation);
 assert.match(en.project.cover!.url,/^\/api\/public\/media\//);
 const row=(await getPool().query('SELECT count(*)::int n FROM portfolio.project_asset_references WHERE revision_id=$1',[before])).rows[0];assert.equal(row.n,4,'shared assets may be associated with multiple roles');
 await assert.rejects(getPool().query('UPDATE portfolio.project_revisions SET content=$1 WHERE id=$2',[JSON.stringify(blankProject()),before]),{code:'42501'});
 await assert.rejects(getPool().query('DELETE FROM portfolio.project_asset_references WHERE revision_id=$1',[before]),{code:'42501'});
 let newer={...data,slug:'renamed-case',title:pair('Revised title','عنوان جدید'),walkthrough:[data.walkthrough[1],{...data.walkthrough[0],assetId:other.id}]};
 s=await saveProject(id,{version:s.version,content:newer});assert.ok(s.draft!.id!==before);
 assert.equal((await readPublicProject('en','synthetic-case'))!.project.title,'Actual synthetic project');assert.equal(await readPublicProject('en','renamed-case'),null);
 s=await publish(s);assert.equal((await readPublicProject('en','synthetic-case'))!.canonicalSlug,'renamed-case');assert.deepEqual((await readPublicProject('en','renamed-case'))!.project.walkthrough.map(x=>x.id),[second.id,first.id]);
 const secondProject=await createProject({content:{...valid('synthetic-case'),related:{skills:[],services:[],projects:[id]}}});assert.ok((await review(secondProject)).issues.slug);
 let related=await saveProject(secondProject.id,{version:secondProject.version,content:{...valid('related-case'),related:{skills:[],services:[],projects:[id]}}});related=await publish(related);
 assert.deepEqual((await readPublicProject('en','related-case'))!.project.related.projects,[id]);
 const archived=await archiveProject(id,{version:s.version,revisionId:s.published!.id,proof,confirmed:true},async(_tx,exact)=>assert.equal(exact,projectActionScope(id,'archive',s.published!.id,s.version)));s=archived.state;
 assert.equal(s.state,'archived');await assert.rejects(review(s),fail('CONFLICT'));assert.equal(await readPublicProject('en','synthetic-case'),null);assert.equal(await readPublicProject('fa','renamed-case'),null);assert.deepEqual((await readPublicProject('en','related-case'))!.project.related.projects,[]);
 const historical=(await projectHistory(id)).find(r=>r.id===before)!;
 s=await restoreProject(id,{version:s.version,revisionId:historical.id,proof,confirmed:true},async(_tx,exact)=>assert.equal(exact,projectActionScope(id,'restore',historical.id,s.version)));
 assert.equal(s.state,'draft');assert.equal(s.draft!.restoredFrom,historical.id);assert.equal(s.published,null);assert.equal(await readPublicProject('en','synthetic-case'),null);
 assert.equal((await readProject(id)).draft?.content.walkthrough[0].id,first.id);
 assert.ok((await projectHistory(id)).some(r=>r.id===initial));assert.ok((await listProjects()).some(p=>p.id===id));
 const raw=[...(await readPublicProjects('en')).projects,{...en.project,slug:'bad',cover:{url:'https://untrusted.example/private',alt:'x'}}];
 assert.equal(sanitizePublicProjects(raw,new Set(),new Set()).length,1);
 // One immutable revision can succeed for a version, not two concurrent saves.
 const a=await readProject(id);
 const both=await Promise.allSettled([saveProject(id,{version:a.version,content:a.draft!.content}),saveProject(id,{version:a.version,content:a.draft!.content})]);
 assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
});
