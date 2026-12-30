// Run after a production-mode local build: node --conditions=react-server --import tsx scripts/verify-phase2-a-browser.mjs
// No live browser, credentials or production data: fresh embedded test database and synthetic owner.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import sharp from 'sharp';
import {startDevelopmentDatabase} from './dev-db.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const port=server.address().port;await new Promise(resolve=>server.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});
Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(ROOT,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:ROOT,env:{...process.env,...db.env},stdio:'inherit'});
let browser;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
 const {getPool}=await import('../lib/server/db.ts');
 const {createOTP}=await import('@better-auth/utils/otp');
 const {base32}=await import('@better-auth/utils/base32');
 const email='browser-phase2-a@test.invalid',password='Synthetic-phase2-browser-72!';
 let invitation;try{invitation=await issueActivation(email)}finally{await getPool().end()}
 let ready=false;for(let i=0;i<80;i++){try{const h=await fetch(origin+'/api/health');if(h.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}
 assert.equal(ready,true);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});
 // Use the same actual owner entry UI as the dedicated authentication browser journey,
 // rather than a separate APIRequestContext transport/cookie fixture.
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.locator('input[name=password]').fill(password);await page.locator('input[name=confirm]').fill(password);
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim();assert.ok(secret);
 const otp=createOTP(base32.decode(secret)),currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(resolve=>setTimeout(resolve,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();
 await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();console.log('Browser: owner activation and MFA entry verified.');

 const guest=await browser.newContext({viewport:{width:390,height:844}}),publicPage=await guest.newPage();
 async function visiblePublicText(text){const response=await publicPage.request.get(origin+'/api/public/home?locale=en');assert.ok(response.ok());return (await response.text()).includes(text)}
 async function saved(dialog){await dialog.getByRole('button',{name:'Save draft',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.getByText('Draft saved. Published content is unchanged.',{exact:true}).waitFor()}
 async function publishSection(){
  await page.getByRole('button',{name:'Private preview',exact:true}).click();
  await page.getByLabel('Preview language').selectOption('fa');
  await page.getByLabel('Preview viewport').selectOption('phone');
  await page.getByLabel('Preview theme').selectOption('dark');
  await page.getByRole('button',{name:'Review and publish',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review and publish'});await review.getByLabel('I reviewed and confirm this exact action.').check();
  await review.getByRole('button',{name:'Confirm identity & continue'}).click();
  const fresh=page.getByRole('dialog',{name:'Confirm your identity'});
  await fresh.getByLabel('Password').fill(password);await fresh.getByLabel('Authenticator code').fill(await nextCode());await fresh.getByRole('button',{name:'Verify identity'}).click();
  await page.getByText('The exact reviewed revision has been published in both languages.').waitFor({timeout:60000});
 }
 async function fillPair(dialog,label,en,fa){await dialog.getByLabel(new RegExp(label+'.*English')).fill(en);await dialog.getByLabel(new RegExp(label+'.*Dari')).fill(fa)}
 await page.goto(origin+'/admin/content/skills',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Skills and categories'}).waitFor();
 await page.getByRole('button',{name:'Add category',exact:true}).first().click();let dialog=page.getByRole('dialog',{name:'Add / Edit category'});
 await fillPair(dialog,'Category name','Synthetic web category','دسته وب آزمایشی');await saved(dialog);
 await page.getByRole('button',{name:'Add skill',exact:true}).first().click();dialog=page.getByRole('dialog',{name:'Add / Edit skill'});
 await dialog.getByLabel('Skill name').fill('Synthetic TypeScript skill');await dialog.getByLabel('Skill proficiency (optional)').selectOption('intermediate');await fillPair(dialog,'Proficiency explanation','Reviewed actual skill example','نمونه مهارت بررسی شده');await saved(dialog);
 await page.getByRole('button',{name:'Add skill',exact:true}).first().click();dialog=page.getByRole('dialog',{name:'Add / Edit skill'});await dialog.getByLabel('Skill name').fill('Private hidden skill example');await dialog.getByLabel('Visible publicly after publication').uncheck();await saved(dialog);
 await page.getByLabel('Search skills').fill('not matching synthetic');await page.getByRole('heading',{name:'No skills or categories match these filters'}).waitFor();await page.getByRole('button',{name:'Clear filters',exact:true}).first().click();
 assert.equal(await visiblePublicText('Synthetic TypeScript skill'),false);
 await mkdir('card-layout-evidence',{recursive:true});for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
 await page.screenshot({path:'card-layout-evidence/phase2-skills-editor.png',fullPage:true});
 await publishSection();assert.equal(await visiblePublicText('Synthetic TypeScript skill'),true);assert.equal(await visiblePublicText('Private hidden skill example'),false);
 console.log('Phase 2 A: real categorized skills, hidden item, responsive layout and reviewed MFA publication passed.');
 await page.goto(origin+'/admin/content/experience',{waitUntil:'networkidle'});await page.getByRole('button',{name:'Add experience',exact:true}).first().click();dialog=page.getByRole('dialog',{name:'Add / Edit experience'});
 await fillPair(dialog,'Role / title','Synthetic engineer','مهندس آزمایشی');await fillPair(dialog,'Organization','Synthetic organization','سازمان آزمایشی');await fillPair(dialog,'Summary','Synthetic experience summary','شرح تجربه آزمایشی');await dialog.getByLabel('Start date').fill('2024-01-01');await dialog.getByLabel('Current role / study').check();
 await dialog.getByRole('button',{name:'Choose related skills',exact:true}).click();let relations=page.getByRole('dialog',{name:'Select related skill'});await relations.getByLabel(/Synthetic TypeScript skill/).check();await relations.getByRole('button',{name:'Apply selection'}).click();await relations.waitFor({state:'hidden'});
 await saved(dialog);
 await page.getByRole('button',{name:'Add education',exact:true}).click();dialog=page.getByRole('dialog',{name:'Add / Edit education'});
 await fillPair(dialog,'Qualification / field','Synthetic degree','مدرک آزمایشی');await fillPair(dialog,'Institution','Synthetic university','پوهنتون آزمایشی');await fillPair(dialog,'Summary','Synthetic degree summary','شرح تحصیلات آزمایشی');await dialog.getByLabel('Start date').fill('2019-01-01');await dialog.getByLabel('End date').fill('2023-01-01');await saved(dialog);
 async function verifyExperienceGrid(target,selector,twoColumns){
  const grid=target.locator(selector),cards=grid.locator(':scope > .panel');await cards.nth(1).waitFor();
  // Wait for the selected React preview state and browser layout to settle, not merely for pre-existing cards.
  await target.waitForFunction(({selector,twoColumns})=>{const grid=document.querySelector(selector);if(!grid)return false;const columns=getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;return columns===(twoColumns?2:1)},{selector,twoColumns},{timeout:5000});
  const positions=await cards.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width}}));
  assert.equal(positions.length,2);assert.equal(Math.abs(positions[0].y-positions[1].y)<2,twoColumns,JSON.stringify({selector,twoColumns,positions}));
  if(twoColumns)assert.ok(Math.abs(positions[0].x-positions[1].x)>100);else assert.ok(Math.abs(positions[0].x-positions[1].x)<2);
  assert.ok(await target.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 await page.getByRole('button',{name:'Private preview',exact:true}).click();await page.getByLabel('Preview viewport').selectOption('desktop');
 await verifyExperienceGrid(page,'.editorial-preview[data-preview-viewport=desktop] .experience-card-grid',true);
 await page.getByLabel('Preview viewport').selectOption('phone');await verifyExperienceGrid(page,'.editorial-preview[data-preview-viewport=phone] .experience-card-grid',false);
 await page.getByRole('button',{name:'Back to editing'}).click();
 await publishSection();assert.equal(await visiblePublicText('Synthetic engineer'),true);
 for(const locale of ['en','fa']){
  await publicPage.setViewportSize({width:1440,height:900});await publicPage.goto(origin+'/'+locale,{waitUntil:'networkidle'});await verifyExperienceGrid(publicPage,'#experience .experience-card-grid',true);
  await publicPage.setViewportSize({width:390,height:844});await verifyExperienceGrid(publicPage,'#experience .experience-card-grid',false);
 }
 console.log('Experience public and private preview: two desktop columns, one phone column, English and Dari passed.');
 console.log('Phase 2 A: accurate current experience, eligible skill relation, bilingual review and publication passed.');
 await page.goto(origin+'/admin/content/services',{waitUntil:'networkidle'});await page.getByRole('button',{name:'Add service',exact:true}).first().click();dialog=page.getByRole('dialog',{name:'Add / Edit service'});
 await fillPair(dialog,'Service title','Synthetic web service','خدمت وب آزمایشی');await fillPair(dialog,'Summary','Synthetic service scope','دامنه خدمت آزمایشی');await dialog.getByRole('button',{name:'Add deliverable',exact:true}).click();await fillPair(dialog,'Deliverable 1','Reviewed output','خروجی بررسی شده');
 await dialog.getByRole('button',{name:'Choose related skills',exact:true}).click();relations=page.getByRole('dialog',{name:'Select related skill'});await relations.getByLabel(/Synthetic TypeScript skill/).check();await relations.getByRole('button',{name:'Apply selection'}).click();await relations.waitFor({state:'hidden'});await saved(dialog);
 assert.equal(await visiblePublicText('Synthetic web service'),false);
 // Seed four additional truthful synthetic service draft entries via the owner's normal API.
 // Five long service cards was the reported narrow-column regression.
 await page.evaluate(async()=>{
  const endpoint='/api/admin/sections/services',response=await fetch(endpoint,{cache:'no-store'}),state=(await response.json()).data;
  const content=structuredClone(state.draft.content);
  for(const [title,fa] of [['Mobile App Development','توسعه موبایل'],['Business Management Systems','سیستم‌های مدیریت کسب‌وکار'],['Backend & Database Development','توسعه بک‌اند'],['UI/UX Improvement','بهبود رابط کاربری']]){
   content.items.push({id:crypto.randomUUID(),visible:true,archived:false,updatedAt:new Date().toISOString(),title:{en:title,fa},summary:{en:'A synthetic service with enough text to verify comfortable and responsive reading widths.',fa:'توضیح آزمایشی برای بررسی عرض صفحه و خوانایی.'},deliverables:[{en:'Synthetic reviewed deliverable',fa:'خروجی آزمایشی'}],clientContext:{en:'Synthetic client context',fa:'زمینه آزمایشی'},relatedSkillIds:[]});
  }
  const saved=await fetch(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:state.version,content})});
  if(!saved.ok)throw Error('Five service fixture draft save failed');
 });
 await page.reload({waitUntil:'networkidle'});await publishSection();assert.equal(await visiblePublicText('Synthetic web service'),true);
 for(const locale of ['en','fa']){
  await publicPage.setViewportSize({width:1440,height:900});await publicPage.goto(origin+'/'+locale,{waitUntil:'networkidle'});
  const cards=publicPage.locator('#services .public-service-grid>.public-service-card');await cards.nth(4).waitFor();
  assert.equal(await cards.count(),5);
  const dimensions=await cards.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width}}));
  assert.ok(Math.abs(dimensions[0].y-dimensions[1].y)<2&&dimensions[2].y>dimensions[0].y&&dimensions[0].w>400);
  assert.equal(new Set(await cards.locator('.public-service-icon svg').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-icon')))).size,5);
  for(let index=0;index<5;index++){const card=cards.nth(index);const id=(await card.getAttribute('id')).slice('service-'.length);assert.equal(await card.locator('.public-service-actions a').first().getAttribute('href'),'/'+locale+'/book?service='+id);assert.equal(await card.locator('.public-service-action').getAttribute('href'),'/'+locale+'?contactService='+id+'#contact');}
  await publicPage.setViewportSize({width:390,height:844});const mobile=await cards.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y}}));assert.ok(mobile.every((r,i)=>i===0||Math.abs(r.x-mobile[i-1].x)<2&&r.y>mobile[i-1].y));assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 console.log('Services five-card regression: two desktop columns, phone stack, distinct icons and both locale-specific actions passed.');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'card-layout-evidence/phase2-services-mobile.png',fullPage:true});
 const denied=await publicPage.request.get(origin+'/api/admin/sections/skills');assert.equal(denied.status(),401);
 await publicPage.goto(origin+'/fa',{waitUntil:'networkidle'});assert.equal(await publicPage.locator('html').getAttribute('dir'),'rtl');assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await publicPage.screenshot({path:'card-layout-evidence/phase2-public-dari.png',fullPage:true});
 assert.deepEqual(errors,[]);await guest.close();await context.close();
 console.log('Phase 2 A actual browser verification passed: real owner MFA, categorized skills, hidden content, current experience, service scope, relation picker, draft/private denial and published public projections.');
}finally{
 if(browser)await browser.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})
}
