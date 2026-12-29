import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {getPool,withTransaction} from '../lib/server/db';
import {AppError} from '../lib/server/http';
import {skillsDefinition,experienceDefinition,servicesDefinition,eligibleSkills} from '../lib/server/phase2/a';
import {readSection,saveSection,reviewSection,publishSection,archiveSection,restoreSection,sectionHistory} from '../lib/server/phase2/sections';
import {skillsSchema,experienceSchema,servicesSchema,blankSkills,blankExperience,blankServices,validateSkills,validateExperience,validateServices,isVisible,type SkillsDraft,type ExperienceDraft,type ServicesDraft} from '../lib/shared/phase2/a';
import {sectionActionScope} from '../lib/shared/phase2/sections';
import {stageMedia,completeMedia} from '../lib/server/editorial/media';
import type {SectionDefinition} from '../lib/server/phase2/definition';
import {handleSection} from '../lib/server/phase2/route-handler';
import {POST as localTranslate} from '../app/api/admin/phase2-translation/route';
const failCode=(code:string)=>(e:unknown)=>e instanceof AppError&&e.code===code;
const pair=(en:string,fa:string)=>({en,fa});
const empty=()=>pair('','');
const meta=()=>({id:randomUUID(),visible:true,archived:false,updatedAt:'2026-01-01T00:00:00.000Z'});
const category=()=>({...meta(),name:pair('Synthetic web','وب آزمایشی'),summary:empty()});
const freshSkill=(categoryId:string)=>({...meta(),categoryId,name:'Synthetic TypeScript',proficiency:'intermediate' as const,explanation:pair('Synthetic example','نمونه آزمایشی'),icon:null});
const session='p2a-test-session';
const proof='a'.repeat(43);

const input=(version:number,revisionId:string,receipt:string)=>({version,revisionId,receipt,proof,reviewed:true as const});
async function publish<T extends object,P extends object>(def:SectionDefinition<T,P>,s:Awaited<ReturnType<typeof readSection<T,P>>>){
 assert.ok(s.draft);
 const review=await reviewSection(def,{version:s.version,revisionId:s.draft.id},session);
 assert.deepEqual(review.issues,{});assert.ok(review.receipt);
 const result=await publishSection(def,input(s.version,s.draft.id,review.receipt),session,async(_tx,scope)=>assert.equal(scope,sectionActionScope(def.kind,'publish',s.draft!.id,s.version)));
 return result.state;
}
async function snapshots(kind:string){return (await getPool().query('SELECT locale,projection,generation FROM portfolio.section_public_snapshots WHERE kind=$1 ORDER BY locale',[kind])).rows}
after(async()=>{
 await getPool().end();
});

test('strict bilingual schemas reject fake proficiency, missing category, duplicate IDs, credential URL spoofing and invalid dates',()=>{
 const c=category(),s=freshSkill(c.id);
 assert.ok(skillsSchema.safeParse({categories:[c],skills:[s]}).success);
 assert.equal(skillsSchema.safeParse({categories:[c],skills:[{...s,proficiency:'95%'}]}).success,false);
 assert.equal(skillsSchema.safeParse({categories:[],skills:[s]}).success,false);
 assert.equal(skillsSchema.safeParse({categories:[c],skills:[s,s]}).success,false);
 assert.equal(skillsSchema.safeParse({categories:[{...c,archived:true}],skills:[s]}).success,false);
 assert.ok(Object.keys(validateSkills({categories:[{...c,name:pair('Web','')}],skills:[s]})).length>0);
 const timeline={...meta(),kind:'experience' as const,title:pair('Engineer','مهندس'),organization:pair('Synthetic organization','سازمان آزمایشی'),summary:pair('Synthetic context','متن آزمایشی'),location:empty(),achievements:[],relatedSkillIds:[],supporting:null,experienceType:'full-time' as const,startDate:'2024-02-29',endDate:'2026-01-01',current:false};
 assert.ok(experienceSchema.safeParse({entries:[timeline]}).success);
 assert.equal(experienceSchema.safeParse({entries:[{...timeline,startDate:'2025-02-29'}]}).success,false);
 assert.equal(experienceSchema.safeParse({entries:[{...timeline,endDate:'2023-01-01'}]}).success,false);
 assert.equal(experienceSchema.safeParse({entries:[{...timeline,current:true}]}).success,false);
 assert.ok(validateExperience({entries:[{...timeline,startDate:''}]})['entries.'+timeline.id+'.startDate']);
 assert.equal(experienceSchema.safeParse({entries:[{...timeline,kind:'credential',issueDate:'2025-01-01',credentialLink:'https://safe.example',startDate:undefined}]}).success,false,'type-specific strict fields');
 const credential={...meta(),kind:'credential' as const,title:pair('Credential','گواهی'),organization:pair('Issuer','صادر کننده'),summary:empty(),location:empty(),achievements:[],relatedSkillIds:[],supporting:null,issueDate:'',credentialLink:'https://example.test/verified'};
 assert.ok(experienceSchema.safeParse({entries:[credential]}).success);
 for(const url of ['javascript:alert(1)','http://example.test','https://name:pw@example.test','https://example.test:8443'])assert.equal(experienceSchema.safeParse({entries:[{...credential,credentialLink:url}]}).success,false);
 const service={...meta(),title:pair('Web','وب'),summary:pair('Description','شرح'),deliverables:[pair('Real output','')],clientContext:empty(),relatedSkillIds:[]};
 assert.ok(servicesSchema.safeParse({items:[service]}).success);assert.ok(Object.keys(validateServices({items:[service]})).length>0);
 assert.equal(servicesSchema.safeParse({items:[{...service,price:5}]}).success,false);
 assert.equal(isVisible({...service,archived:true}),false);
});
test('real isolated PostgreSQL validates FK, immutable references, exact receipt, bilingual projections, reorder, hidden skills, relations, archive and restoration',async()=>{
 let ss=await readSection(skillsDefinition);assert.equal(ss.draft,null);assert.deepEqual(await snapshots('skills'),[]);
 const c=category(),hiddenCategory={...category(),name:pair('Private category','دسته خصوصی'),visible:false},s=freshSkill(c.id),hidden={...freshSkill(c.id),name:'Private hidden skill',visible:false},h2={...freshSkill(hiddenCategory.id),name:'Hidden category skill'};
 const incomplete:SkillsDraft={categories:[{...c,name:pair(c.name.en,'')},hiddenCategory],skills:[s,hidden,h2]};
 ss=await saveSection(skillsDefinition,{version:ss.version,content:incomplete});assert.ok(ss.draft);const first=ss.draft.id;
 assert.deepEqual(await snapshots('skills'),[]);
 const rejected=await reviewSection(skillsDefinition,{version:ss.version,revisionId:first},session);assert.equal(rejected.receipt,'');assert.ok(Object.keys(rejected.issues).length);
 await assert.rejects(saveSection(skillsDefinition,{version:0,content:incomplete}),failCode('CONFLICT'));
 await assert.rejects(getPool().query('UPDATE portfolio.section_skill_memberships SET category_id=$1 WHERE revision_id=$2',[c.id,first]),{code:'42501'});
 await assert.rejects(getPool().query('INSERT INTO portfolio.section_skill_memberships(revision_id,skill_id,category_id) VALUES($1,$2,$3)',[first,randomUUID(),c.id]),{code:'42501'});
 const badContent={categories:[c],skills:[{...s,categoryId:randomUUID()}]};
 await assert.rejects(getPool().query('INSERT INTO portfolio.section_revisions(record_id,sequence,content,content_hash) VALUES($1,999,$2::jsonb,$3)',[ss.id,JSON.stringify(badContent),'a'.repeat(64)]),{code:'23503'});
 const native=await getPool().query('SELECT count(*)::int n FROM portfolio.section_skill_memberships WHERE revision_id=$1',[first]);assert.equal(native.rows[0].n,3);
 const staged=await stageMedia({kind:'brand',label:'Synthetic icon',rights:'Generated test pattern',rightsConfirmed:true,classification:'reviewed_still'});
 const asset=await completeMedia(staged.id,await sharp({create:{width:32,height:32,channels:3,background:'#2468ac'}}).png().toBuffer(),'image/png','synthetic.png',staged.version);
 const second={...freshSkill(c.id),name:'Second skill'};
 const complete:SkillsDraft={categories:[hiddenCategory,c],skills:[second,{...s,icon:{id:asset.id,alt:pair('Test icon','نماد آزمایشی')}},hidden,h2]};
 ss=await saveSection(skillsDefinition,{version:ss.version,content:complete});assert.ok(ss.draft);
 const exact=await reviewSection(skillsDefinition,{version:ss.version,revisionId:ss.draft.id},session);
 await assert.rejects(publishSection(skillsDefinition,input(ss.version,ss.draft.id,exact.receipt),'wrong-session',async()=>{}),failCode('CONFLICT'));
 const published=await publishSection(skillsDefinition,input(ss.version,ss.draft.id,exact.receipt),session,async(_tx,scope)=>assert.equal(scope,sectionActionScope('skills','publish',ss.draft!.id,ss.version)));
 ss=published.state;
 const out=await snapshots('skills');assert.equal(out.length,2);assert.equal(out[0].generation,out[1].generation);
 assert.equal(out[0].projection.categories.length,1);assert.deepEqual(out[0].projection.categories[0].skills.map((x:{name:string})=>x.name),['Second skill','Synthetic TypeScript']);
 assert.equal(out[1].projection.categories[0].label,c.name.fa);assert.equal(out[0].projection.categories[0].skills[1].proficiency,'intermediate');
 assert.match(out[0].projection.categories[0].skills[1].iconPath,/\/api\/public\/media\//);assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.section_public_media_paths WHERE kind='skills'")).rows[0].n,2);
 assert.equal((await getPool().query('SELECT count(*)::int n FROM portfolio.section_asset_references WHERE revision_id=$1 AND asset_id=$2',[ss.published!.id,asset.id])).rows[0].n,1);
 const eligible=await withTransaction(tx=>eligibleSkills(tx,'en'));assert.deepEqual(eligible.map(x=>x.id),[second.id,s.id]);
 let es=await readSection(experienceDefinition);assert.equal(es.draft,null);
 const role={...meta(),kind:'experience' as const,title:pair('Synthetic engineer','مهندس آزمایشی'),organization:pair('Synthetic organization','سازمان آزمایشی'),summary:pair('Synthetic role','نقش آزمایشی'),location:empty(),achievements:[pair('Actual example','نمونه واقعی')],relatedSkillIds:[s.id],supporting:{id:asset.id,alt:pair('Supporting image','تصویر پشتیبان')},experienceType:'full-time' as const,startDate:'2024-01-01',endDate:'',current:true};
 const education={...meta(),kind:'education' as const,title:pair('Synthetic course','درس آزمایشی'),organization:pair('Synthetic school','مدرسه آزمایشی'),summary:pair('Study','مطالعه'),location:empty(),achievements:[],relatedSkillIds:[],supporting:null,startDate:'2023-01-01',endDate:'2023-12-31',current:false};
 const credential={...meta(),kind:'credential' as const,title:pair('Synthetic certificate','گواهی آزمایشی'),organization:pair('Synthetic issuer','صادرکننده آزمایشی'),summary:empty(),location:empty(),achievements:[],relatedSkillIds:[],supporting:null,issueDate:'',credentialLink:'https://example.test/certificate'};
 const ed:ExperienceDraft={entries:[role,education,credential]};es=await saveSection(experienceDefinition,{version:0,content:ed});assert.deepEqual(await snapshots('experience'),[]);es=await publish(experienceDefinition,es);
 const eo=await snapshots('experience');assert.equal(eo[0].projection.entries.length,3);assert.equal(eo[0].projection.entries[0].current,true);assert.equal(eo[0].projection.entries[0].relatedSkills[0].id,s.id);
 assert.equal(eo[0].projection.entries[1].endDate,'2023-12-31');assert.equal(eo[1].projection.entries[2].title,credential.title.fa);
 let vs=await readSection(servicesDefinition);const service={...meta(),title:pair('Synthetic service','خدمت آزمایشی'),summary:pair('Synthetic service summary','شرح خدمت آزمایشی'),deliverables:[pair('Output','خروجی')],clientContext:empty(),relatedSkillIds:[hidden.id]};
 const sd:ServicesDraft={items:[service]};vs=await saveSection(servicesDefinition,{version:0,content:sd});const invalid=await reviewSection(servicesDefinition,{version:vs.version,revisionId:vs.draft!.id},session);assert.equal(invalid.receipt,'');assert.ok(Object.keys(invalid.issues).some(k=>k.endsWith('relatedSkillIds')));
 vs=await saveSection(servicesDefinition,{version:vs.version,content:{items:[{...service,relatedSkillIds:[s.id]},{...service,id:randomUUID(),title:pair('Private service','خدمت خصوصی'),archived:true}]}});vs=await publish(servicesDefinition,vs);const vo=await snapshots('services');assert.equal(vo[0].projection.items.length,1);assert.equal(vo[0].projection.items[0].relatedSkills[0].id,s.id);
 // Saving a new draft or restoring historical data never changes current public data.
 const working=structuredClone(complete);working.skills=working.skills.map(x=>x.id===s.id?{...x,visible:false}:x);ss=await saveSection(skillsDefinition,{version:ss.version,content:working});
 assert.equal((await snapshots('skills'))[0].projection.categories[0].skills.length,2);
 ss=await restoreSection(skillsDefinition,{version:ss.version,revisionId:first,confirmed:true,proof},async(_tx,scope)=>assert.equal(scope,sectionActionScope('skills','restore',first,ss.version)));
 assert.equal(ss.draft?.restoredFrom,first);assert.equal((await snapshots('skills'))[0].projection.categories[0].skills.length,2);assert.ok((await sectionHistory(skillsDefinition)).length>=4);
 const archived=await archiveSection(skillsDefinition,{version:ss.version,revisionId:ss.published!.id,confirmed:true,proof},async()=>{});
 assert.equal(archived.state.state,'archived');assert.equal((await snapshots('skills'))[0].projection,null);assert.equal((await getPool().query("SELECT count(*)::int n FROM portfolio.section_public_media_paths WHERE kind='skills'")).rows[0].n,0);
 assert.deepEqual(await withTransaction(tx=>eligibleSkills(tx,'en')),[]);
 // Withdraw only test-created publications through the actual lifecycle, never mutate immutable rows for cleanup.
 await archiveSection(experienceDefinition,{version:es.version,revisionId:es.published!.id,confirmed:true,proof},async()=>{});
 await archiveSection(servicesDefinition,{version:vs.version,revisionId:vs.published!.id,confirmed:true,proof},async()=>{});
});
test('Group A private route handlers deny unauthenticated or cross-site reads/writes and translation',async()=>{
 for(const def of [skillsDefinition,experienceDefinition,servicesDefinition] as SectionDefinition<any,any>[]){
  await assert.rejects(handleSection(def,new Request('http://localhost:3000/api/admin/sections/'+def.kind)),failCode('UNAUTHORIZED'));
  await assert.rejects(handleSection(def,new Request('http://localhost:3000/api/admin/sections/'+def.kind,{method:'PATCH',headers:{Origin:'https://invalid.example','Content-Type':'application/json'},body:'{}'})),failCode('FORBIDDEN'));
 }
 const denied=await localTranslate(new Request('http://localhost:3000/api/admin/phase2-translation',{method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json'},body:'{}'}));assert.equal(denied.status,401);
 const csrf=await localTranslate(new Request('http://localhost:3000/api/admin/phase2-translation',{method:'POST',headers:{Origin:'https://invalid.example','Content-Type':'application/json'},body:'{}'}));assert.equal(csrf.status,403);
});
