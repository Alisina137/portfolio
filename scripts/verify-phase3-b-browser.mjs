// P03 B: actual public Next browser journeys using real test-only publication services
// and a fresh embedded PostgreSQL + private test media. Never seed any non-test DB.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import sharp from 'sharp';
import {startDevelopmentDatabase} from './dev-db.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
async function assertNoIndex(page){
 const directives=await page.locator('meta[name=robots]').evaluateAll(tags=>tags.map(tag=>tag.getAttribute('content')??''));
 assert.ok(directives.length>0,'robots directive required');
 for(const content of directives)assert.ok(content.split(',').map(v=>v.trim().toLowerCase()).includes('noindex'),'Unexpected indexable metadata: '+content);
}
const listener=net.createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});
const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});
Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const {getPool}=await import('../lib/server/db.ts');
let browser,child;
try{
 assert.equal(process.env.PORTFOLIO_RUNTIME_ENV,'test');assert.ok(db.directory.includes('test-'));
 const {blankProject,projectActionScope}=await import('../lib/shared/phase3/projects.ts');
 const {createProject,reviewProject,publishProject,archiveProject,saveProject}=await import('../lib/server/phase3/projects.ts');
 const {stageMedia,completeMedia}=await import('../lib/server/editorial/media.ts');
 const {skillsDefinition,servicesDefinition}=await import('../lib/server/phase2/a.ts');
 const {readSection,saveSection,reviewSection,publishSection}=await import('../lib/server/phase2/sections.ts');
 const {sectionActionScope}=await import('../lib/shared/phase2/sections.ts');
 const {readCuration,saveCuration,reviewCuration,publishCuration}=await import('../lib/server/phase3/curation.ts');
 const {curationScope}=await import('../lib/shared/phase3/curation.ts');
 const session='phase3-b-browser-fixture-only',proof='a'.repeat(43),pair=(en,fa)=>({en,fa});
 async function fixtureSection(def,content){
  const state=await readSection(def);const saved=await saveSection(def,{version:state.version,content});const revisionId=saved.draft.id,version=saved.version;
  const review=await reviewSection(def,{version,revisionId},session);assert.deepEqual(review.issues,{});assert.ok(review.receipt);
  return publishSection(def,{version,revisionId,receipt:review.receipt,reviewed:true,proof},session,async(_tx,scope,p)=>{assert.equal(scope,sectionActionScope(def.kind,'publish',revisionId,version));assert.equal(p,proof)});
 }
 const meta=()=>({id:randomUUID(),visible:true,archived:false,updatedAt:'2026-01-01T00:00:00.000Z'});
 const category={...meta(),name:pair('Fixture Engineering','مهندسی آزمایشی'),summary:pair('','')};
 const skill={...meta(),categoryId:category.id,name:'Fixture TypeScript',proficiency:'advanced',explanation:pair('Fixture evidence','شواهد آزمایشی'),icon:null};
 const hiddenSkill={...skill,id:randomUUID(),name:'Private fixture skill',visible:false};
 await fixtureSection(skillsDefinition,{categories:[category],skills:[skill,hiddenSkill]});
 const service={...meta(),title:pair('Fixture web service','خدمت وب آزمایشی'),summary:pair('Fixture scope','دامنه آزمایشی'),deliverables:[],clientContext:pair('',''),relatedSkillIds:[skill.id]};
 await fixtureSection(servicesDefinition,{items:[service]});
 async function image(label,color,classification='project_screenshot'){
  const staged=await stageMedia({kind:'project',label,rights:'Synthetic fixture generated for isolated browser test only',rightsConfirmed:true,classification});
  const data=await sharp({create:{width:1200,height:700,channels:3,background:color}}).png().toBuffer();
  return completeMedia(staged.id,data,'image/png','fixture.png',staged.version);
 }
 const cover=await image('Fixture cover','#2468ac','project_cover'),shotA=await image('Fixture screen A','#123456'),shotB=await image('Fixture diagram B','#6a4aad','concept_illustration');
 function content(i,extras={}){
  const title=pair('Fixture Case '+String(i).padStart(2,'0'),'پروژه آزمایشی '+i),stem='fixture-case-'+String(i).padStart(2,'0');
  return {...blankProject(),slug:stem,title,summary:pair('Reviewed fixture summary '+i,'شرح آزمایشی '+i),overview:pair('Fixture overview '+i,'معرفی آزمایشی '+i),problem:pair('Fixture problem','مسئله آزمایشی'),role:pair('Fixture role','نقش آزمایشی'),features:pair('Fixture features','ویژگی آزمایشی'),architecture:pair('Fixture architecture','معماری آزمایشی'),challenges:pair('Fixture challenges','چالش آزمایشی'),outcomes:pair('Fixture outcomes','نتیجه آزمایشی'),status:i===1?'in-development':'completed',platforms:i===1?['Android']:['Web'],technologies:['TypeScript'],...extras};
 }
 async function publish(saved){
  const revisionId=saved.draft.id,version=saved.version;
  const review=await reviewProject(saved.id,{version,revisionId},session);assert.deepEqual(review.issues,{});assert.ok(review.receipt);
  return (await publishProject(saved.id,{version,revisionId,receipt:review.receipt,reviewed:true,proof},session,async(_tx,scope,p)=>{assert.equal(scope,projectActionScope(saved.id,'publish',revisionId,version));assert.equal(p,proof)})).state;
 }
 const published=[];
 published.push(await publish(await createProject({content:content(0)})));
 // Exact stable image-description associations and actual approved asset bytes.
 const firstContent=content(1,{
  cover:{assetId:cover.id,alt:pair('Fixture cover image','تصویر اصلی آزمایشی')},
  walkthrough:[{id:randomUUID(),assetId:shotA.id,heading:pair('Fixture screen first','تصویر اول آزمایشی'),description:pair('Description matching the first screen','شرح مطابق تصویر اول'),alt:pair('Fixture first screen','صفحه اول آزمایشی')},{id:randomUUID(),assetId:shotB.id,heading:pair('Fixture concept second','تصویر مفهومی دوم'),description:pair('Description matching the second image','شرح مطابق تصویر دوم'),alt:pair('Fixture second image','صفحه دوم آزمایشی')}],
  gallery:[{id:randomUUID(),assetId:shotA.id,heading:pair('Fixture gallery','گالری آزمایشی'),description:pair('Gallery caption','شرح گالری'),alt:pair('Fixture gallery screen','صفحه گالری آزمایشی')}],
  links:[{label:pair('Verified source reference','مرجع تأییدشده'),url:'https://example.com/',verified:true}],
  related:{skills:[skill.id],services:[service.id],projects:[published[0].id]}
 });
 published.push(await publish(await createProject({content:firstContent})));
 for(let i=2;i<15;i++)published.push(await publish(await createProject({content:content(i)})));
 const draft=await createProject({content:content(99,{title:pair('Never public private fixture','خصوصی آزمایشی')})});
 const curation=await readCuration();
 const curated=await saveCuration({version:curation.version,curation:{flagshipId:published[1].id,featuredIds:[published[3].id,published[2].id,published[0].id],orderedIds:published.slice(4).reverse().map(p=>p.id)}});
 const review=await reviewCuration({version:curated.version},session);
 await publishCuration({version:curated.version,receipt:review.receipt,proof,confirmed:true},session,async(_tx,scope,p)=>{assert.equal(scope,curationScope(curated.version,review.receipt));assert.equal(p,proof)});
 // Retained published revision remains visible when the owner saves an incomplete draft.
 const privateEdit=await saveProject(published[1].id,{version:published[1].version,content:{...firstContent,title:pair('Unpublished revised private title','عنوان خصوصی جدید')}});
 child=spawn(process.execPath,[path.join(ROOT,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:ROOT,env:{...process.env,...db.env},stdio:'inherit'});
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 const {verifyRebuiltPortfolio}=await import('./smoke-deployed.mjs');
 await verifyRebuiltPortfolio({origin,allowLoopback:true,fixture:true,requireFixtureMedia:true});
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 await mkdir('card-layout-evidence',{recursive:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),page=await ctx.newPage(),errors=[];
 page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});
 const api=await page.request.get(origin+'/api/public/home?locale=en');assert.ok(api.ok());const home=(await api.json()).data;assert.equal(home.projects.length,15);assert.equal(home.curation.flagshipId,published[1].id);assert.ok(!JSON.stringify(home).includes('Never public private fixture'));assert.ok(!JSON.stringify(home).includes('Unpublished revised private title'));assert.ok(!('walkthrough' in home.projects[0]),'homepage should cache compact cards, not full private or heavy detail');
 await page.goto(origin+'/en',{waitUntil:'networkidle'});const work=page.locator('#work');await work.getByRole('heading',{name:'Work',exact:true}).waitFor();
 assert.equal(await work.locator('.project-card-flagship').getAttribute('data-project-card'),published[1].id);
 assert.deepEqual(await work.locator('.project-featured-rail .project-card').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-project-card'))),[published[3].id,published[2].id,published[0].id]);
 assert.equal(await work.locator('.project-card-flagship .badge').innerText(),'In development');
 const flagship=await work.locator('.project-card-flagship').boundingBox(),compact=await work.locator('.project-featured-rail .project-card').first().boundingBox();assert.ok(flagship.width>compact.width*1.6);
 const skillNode=page.getByRole('button',{name:/Skill Fixture TypeScript/});await skillNode.focus();await page.keyboard.press('Enter');assert.equal(await skillNode.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.evidence-action').getAttribute('href'),'#skill-'+skill.id);assert.equal(await page.getByText('Private fixture skill',{exact:true}).count(),0);
 assert.equal(await page.locator('.evidence-hero .orbit').first().evaluate(el=>getComputedStyle(el).animationName),'none');
 const projectNode=page.locator('.evidence-node').filter({hasText:'Fixture Case 01'});await projectNode.click();assert.equal(await page.locator('.evidence-action').getAttribute('href'),'/en/projects/fixture-case-01');
 await work.getByRole('button',{name:'View all projects'}).click();const list=work.locator('#all-projects');
 assert.equal(await list.locator('.project-card').count(),12);
 await list.getByRole('button',{name:'Show more projects'}).click();assert.equal(await list.locator('.project-card').count(),15);
 await list.getByRole('searchbox',{name:'Search projects'}).fill('no-match-x');await list.getByRole('heading',{name:'No projects match your filters.'}).waitFor();
 await list.getByRole('button',{name:'Clear filters'}).first().click();
 await list.getByRole('searchbox',{name:'Search projects'}).fill('case 01');await list.getByRole('combobox',{name:'Platform'}).selectOption('Android');await list.getByRole('combobox',{name:'Status'}).selectOption('in-development');assert.equal(await list.locator('.project-card').count(),1);
 await page.screenshot({path:'card-layout-evidence/phase3-work-en-desktop.png',fullPage:true});
 const cardLink=list.getByRole('link',{name:'Fixture Case 01',exact:true});await cardLink.scrollIntoViewIfNeeded();const scrollBefore=await page.evaluate(()=>scrollY);await cardLink.click();await page.waitForURL('**/en/projects/fixture-case-01');await page.getByRole('heading',{name:'Fixture Case 01',exact:true}).waitFor();
 const rows=page.locator('.walkthrough-row');assert.equal(await rows.count(),2);
 const imageBox=async r=>r.locator('.walkthrough-image').boundingBox(),textBox=async r=>r.locator('.walkthrough-description').boundingBox();
 assert.ok((await imageBox(rows.nth(0))).x<(await textBox(rows.nth(0))).x);assert.ok((await imageBox(rows.nth(1))).x>(await textBox(rows.nth(1))).x);assert.ok(await rows.nth(1).getByText('Concept illustration (not an actual screenshot)',{exact:true}).isVisible());
 await page.getByRole('link',{name:'Verified source reference'}).waitFor();assert.equal(await page.getByRole('link',{name:'Verified source reference'}).getAttribute('rel'),'noopener noreferrer');
 assert.equal(await page.getByRole('link',{name:'Fixture TypeScript',exact:true}).getAttribute('href'),'/en#skill-'+skill.id);
 assert.equal(await page.getByRole('link',{name:'Fixture web service',exact:true}).getAttribute('href'),'/en#service-'+service.id);
 assert.equal(await page.getByRole('link',{name:/Fixture Case 00/}).getAttribute('href'),'/en/projects/fixture-case-00');
 const rowOpener=rows.nth(0).getByRole('button');await rowOpener.click();const gallery=page.getByRole('dialog',{name:'Gallery'});await gallery.waitFor();
 assert.equal(await gallery.locator('.gallery-viewport img').getAttribute('alt'),'Fixture first screen');assert.ok(await gallery.getByText('Description matching the first screen').isVisible());
 await page.keyboard.press('ArrowRight');assert.equal(await gallery.locator('.gallery-viewport img').getAttribute('alt'),'Fixture second image');assert.ok(await gallery.getByText('Description matching the second image').isVisible());
 const secondUrl=await gallery.locator('.gallery-viewport img').getAttribute('src');const full=secondUrl.replace(/\/960$/,'/1600');
 await page.route('**'+full,route=>route.abort());
 await gallery.getByRole('button',{name:'Zoom in'}).click();await gallery.getByRole('button',{name:'Try image again'}).waitFor();await page.unroute('**'+full);await gallery.getByRole('button',{name:'Try image again'}).click();await gallery.locator('.gallery-viewport img').waitFor();await gallery.locator('.gallery-viewport img').evaluate(img=>img.decode());assert.equal(await gallery.locator('.gallery-viewport img').getAttribute('alt'),'Fixture second image');
 await page.screenshot({path:'card-layout-evidence/phase3-gallery-zoom.png'});await gallery.getByRole('button',{name:'Reset zoom'}).click();assert.equal(await gallery.locator('.gallery-viewport').evaluate(el=>el.classList.contains('zoomed')),false);await gallery.getByRole('button',{name:/Fixture first screen/}).click();assert.equal(await gallery.locator('.gallery-viewport img').getAttribute('alt'),'Fixture first screen');assert.equal(await gallery.getByRole('button',{name:/Fixture first screen/}).getAttribute('aria-pressed'),'true');await page.keyboard.press('Escape');await gallery.waitFor({state:'hidden'});assert.ok(await rowOpener.evaluate(el=>document.activeElement===el));
 await page.screenshot({path:'card-layout-evidence/phase3-case-en-desktop.png',fullPage:true});
 await page.goBack();await work.locator('#all-projects').waitFor({state:'visible'});assert.equal(await list.getByRole('searchbox',{name:'Search projects'}).inputValue(),'case 01');assert.equal(await list.getByRole('combobox',{name:'Platform'}).inputValue(),'Android');assert.equal(await list.getByRole('combobox',{name:'Status'}).inputValue(),'in-development');await page.waitForFunction(()=>document.activeElement?.id?.startsWith('list-'));assert.ok(Math.abs(await page.evaluate(()=>scrollY)-scrollBefore)<240);
 assert.equal(await page.locator('#work .skeleton-layout').count(),0);
 await cardLink.click();await page.waitForURL('**/en/projects/fixture-case-01');await page.getByRole('link',{name:'Dari — دری'}).click();await page.waitForURL('**/fa/projects/fixture-case-01');await page.getByRole('heading',{name:'پروژه آزمایشی 1',exact:true}).waitFor();
 assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.ok((await imageBox(rows.nth(0))).x>(await textBox(rows.nth(0))).x);assert.ok((await imageBox(rows.nth(1))).x<(await textBox(rows.nth(1))).x);
 await page.screenshot({path:'card-layout-evidence/phase3-case-fa-desktop.png',fullPage:true});
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width<=700)for(const row of await rows.all()){
   const image=await imageBox(row),description=await textBox(row);assert.ok(image.y+image.height<=description.y+1);assert.equal(await row.evaluate(el=>el.firstElementChild.classList.contains('walkthrough-image')),true);
  }
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'card-layout-evidence/phase3-case-fa-mobile.png',fullPage:true});
 await page.goto(origin+'/fa',{waitUntil:'networkidle'});const rail=page.locator('.project-featured-rail');assert.ok(await rail.evaluate(el=>el.scrollWidth>el.clientWidth));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'card-layout-evidence/phase3-work-fa-mobile.png',fullPage:true});
 for(const pathName of ['/en/projects/fixture-case-99','/fa/projects/invalid-slug','/en/projects/INVALID']){
  await page.goto(origin+pathName,{waitUntil:'networkidle'});assert.equal(await page.locator('[data-case-study]').count(),0);await assertNoIndex(page);
 }
 await page.goto(origin+'/en/projects/fixture-case-99',{waitUntil:'networkidle'});assert.equal(await page.getByRole('link',{name:'Explore work',exact:true}).getAttribute('href'),'/en#work');assert.equal(await page.getByRole('link',{name:'Contact me',exact:true}).getAttribute('href'),'/en#contact');await page.goto(origin+'/en/projects/fixture-case-01',{waitUntil:'networkidle'});await page.locator('.case-inquiry-card').getByRole('link',{name:/Book a consultation/}).click();await page.waitForURL('**/book?project=*');await page.getByText('Related to: Fixture Case 01',{exact:true}).waitFor();
 await page.goto(origin+'/en',{waitUntil:'networkidle'});await page.locator('#service-'+service.id).getByRole('link',{name:'Book a consultation'}).click();await page.waitForURL('**/book?service=*');await page.getByText('Related to: Fixture web service',{exact:true}).waitFor();
 // A real archive withdraws the current case and its unique public media. Fresh direct
 // routes must deny even when a previous published homepage cache exists.
 await archiveProject(privateEdit.id,{version:privateEdit.version,revisionId:privateEdit.published.id,confirmed:true,proof},async(_tx,scope,p)=>{assert.equal(scope,projectActionScope(privateEdit.id,'archive',privateEdit.published.id,privateEdit.version));assert.equal(p,proof)});
 await page.goto(origin+'/en/projects/fixture-case-01',{waitUntil:'networkidle'});assert.equal(await page.locator('[data-case-study]').count(),0);await assertNoIndex(page);
 const assetResult=await page.request.get(origin+home.projects.find(p=>p.id===privateEdit.id).cover.url);assert.equal(assetResult.status(),404);
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('Phase 3 B real publication-backed browser verification: 15 curated cards, search/filter/paging, exact back/focus/scroll, evidence nodes, RTL/mobile Z walkthrough, gallery focus/zoom/retry, approved links, draft and archived denial passed.');
}finally{
 if(browser)await browser.close();if(child){child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})})}await getPool().end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});
}
