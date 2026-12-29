// Actual admin browser journey in disposable local PostgreSQL; no real GitHub calls or production data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import sharp from 'sharp';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listener=net.createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,...db.env},stdio:'inherit'});
let browser;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
 const {getPool}=await import('../lib/server/db.ts');
 const {createProject,reviewProject,publishProject}=await import('../lib/server/phase3/projects.ts');
 const {blankProject}=await import('../lib/shared/phase3/projects.ts');
 const {createOTP}=await import('@better-auth/utils/otp');const {base32}=await import('@better-auth/utils/base32');
 const email='phase3-c-browser@test.invalid',password='Synthetic-phase3-curation-73!';
 let invitation,one,two;
 try{
  const pair=(en,fa)=>({en,fa});
  async function seed(label,slug){
   const p=blankProject();Object.assign(p,{slug,title:pair(label,'پرونده آزمایشی'),summary:pair('Synthetic browser case','نمونه آزمون'),overview:pair('Isolated test example','نمونه آزمایش'),problem:pair('Test problem','مسئله آزمون'),role:pair('Test role','نقش آزمون'),platforms:['Web']});
   const draft=await createProject({content:p}),review=await reviewProject(draft.id,{version:draft.version,revisionId:draft.draft.id},'browser-fixture');
   assert.deepEqual(review.issues,{});
   return (await publishProject(draft.id,{version:draft.version,revisionId:draft.draft.id,receipt:review.receipt,proof:'a'.repeat(43),reviewed:true},'browser-fixture',async()=>{})).state;
  }
  one=await seed('Synthetic curation flagship','phase3-curation-one');two=await seed('Synthetic curation supporting','phase3-curation-two');
  invitation=await issueActivation(email);
 }finally{await getPool().end()}
 let ready=false;for(let attempt=0;attempt<80;attempt++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.equal(ready,true);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),guest=await browser.newContext({viewport:{width:390,height:844}});const page=await owner.newPage(),publicPage=await guest.newPage(),errors=[];page.setDefaultTimeout(60000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await mkdir('card-layout-evidence',{recursive:true});
 await page.goto(origin+'/admin/projects/import',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Import public GitHub metadata'}).waitFor();await page.getByLabel('Public repository').fill('https://evil.test/repository');assert.ok(await page.getByRole('button',{name:'Look up public metadata'}).isDisabled());assert.equal(await page.getByRole('link',{name:'Continue manually'}).getAttribute('href'),'/admin/projects/new');
 console.log('Phase 3 C browser: invalid remote origin denied and manual import fallback available; deterministic server metadata tests cover provider response.');
 await page.goto(origin+'/admin/projects/media',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Media library',exact:true}).waitFor();
 await page.getByRole('button',{name:'Upload private image'}).click();const picker=page.getByRole('dialog',{name:'Choose or upload media'});
 const png=await sharp({create:{width:640,height:360,channels:3,background:'#236ab4'}}).png().toBuffer();
 await picker.locator('input[type=file]').setInputFiles({name:'synthetic-scene.png',mimeType:'image/png',buffer:png});await picker.getByLabel('Asset label').fill('Synthetic project browser image');await picker.getByLabel('Source and usage rights').fill('Generated test image only');await picker.getByLabel(/I have permission to use this image/).check();await picker.getByRole('button',{name:'Upload privately'}).click();await picker.getByRole('button',{name:'Select project'}).click();await picker.getByRole('button',{name:'Apply selected project'}).click();await page.waitForURL(/\/admin\/projects\/media\/[0-9a-f-]{36}$/);
 await page.getByRole('heading',{name:'Synthetic project browser image'}).waitFor();await page.getByRole('button',{name:'Edit metadata'}).click();const edit=page.getByRole('dialog',{name:'Edit private media metadata'});await edit.getByLabel('English caption').fill('Private screenshot caption');await edit.getByLabel('Dari caption').fill('شرح تصویر خصوصی');await edit.getByLabel(/I reviewed the usage rights/).check();await edit.getByRole('button',{name:'Save metadata draft'}).click();await page.getByText('Private metadata draft saved. Published revision metadata is unchanged.').waitFor();
 const id=page.url().split('/').at(-1);assert.equal((await publicPage.request.get(origin+'/api/admin/media/'+id)).status(),401);
 await page.goto(origin+'/admin/projects/media');await page.getByLabel('Search media').fill('Synthetic project browser image');await page.getByRole('button',{name:'Apply filters'}).click();await page.getByRole('heading',{name:'Synthetic project browser image',exact:true}).waitFor();
 await page.screenshot({path:'card-layout-evidence/phase3-private-media-library.png',fullPage:true});
 await page.goto(origin+'/admin/projects/curation',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Remaining project order',exact:true}).waitFor();
 function projectRow(label){return page.locator('.panel .row.between').filter({has:page.getByRole('link',{name:label,exact:true})})}
 await projectRow('Synthetic curation flagship').getByRole('button',{name:'Make flagship'}).click();
 await projectRow('Synthetic curation supporting').getByRole('button',{name:'Feature',exact:true}).click();
 await page.getByRole('button',{name:'Save draft order'}).click();await page.getByText('Curation draft saved privately. Public order has not changed.').waitFor();
 const before=await page.request.get(origin+'/api/admin/project-tools/curation'),beforeData=(await before.json()).data;assert.notEqual(beforeData.published.flagshipId,one.id);assert.equal(beforeData.draft.flagshipId,one.id);
 await page.getByRole('button',{name:'Review & publish order'}).click();const review=page.getByRole('dialog',{name:'Review exact project order'});await review.getByLabel('I reviewed the exact flagship, featured and remaining placements.').check();await review.getByRole('button',{name:'Confirm publication'}).click();
 const identity=page.getByRole('dialog',{name:'Confirm your identity'});await identity.getByLabel('Password').fill(password);await identity.getByLabel('Authenticator code').fill(await nextCode());await identity.getByRole('button',{name:'Verify identity'}).click();await page.getByText('Reviewed project order published successfully.').waitFor();
 const published=(await (await page.request.get(origin+'/api/admin/project-tools/curation')).json()).data;assert.equal(published.published.flagshipId,one.id);assert.ok(published.published.featuredIds.includes(two.id));
 const pub=await publicPage.request.get(origin+'/api/public/home?locale=en');assert.ok(pub.ok());const snapshot=(await pub.json()).data;assert.equal(snapshot.curation.flagshipId,one.id);assert.ok(snapshot.curation.featuredIds.includes(two.id));
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'curation width '+width);}
 await page.screenshot({path:'card-layout-evidence/phase3-curation.png',fullPage:true});
 // End-to-end workbench: create a private bilingual draft with the image we
 // just uploaded, then use the actual preview/MFA publication and withdrawal UI.
 await page.goto(origin+'/admin/projects/new',{waitUntil:'networkidle'});
 const fields=[['Project title','Browser workbench fixture','نمونه آزمایشی'],['Short summary','A synthetic case for local browser verification','پرونده آزمایشی'],['Overview','Fixture overview','معرفی آزمایشی'],['Problem','Fixture problem','مسئله آزمایشی'],['My role','Fixture role','نقش آزمایشی']];
 for(const [label,en,fa] of fields){await page.getByLabel(label+' (English)').fill(en);await page.getByLabel(label+' (Dari)').fill(fa)}
 await page.getByLabel('Public slug').fill('phase3-browser-workbench');
 await page.getByLabel('Web',{exact:true}).check();
 await page.getByRole('button',{name:'Add screenshot pair',exact:true}).click();
 await page.getByRole('button',{name:'Choose image',exact:true}).click();
 const attach=page.getByRole('dialog',{name:'Choose or upload media'});
 await attach.getByLabel('Search media',{exact:true}).fill('Synthetic project browser image');
 await attach.getByRole('button',{name:'Select project',exact:true}).click();
 await attach.getByRole('button',{name:'Apply selected project',exact:true}).click();
 await page.getByLabel('Image explanation (English)').fill('Explanation of uploaded synthetic screenshot');
 await page.getByLabel('Image explanation (Dari)').fill('شرح تصویر آزمایشی');
 await page.getByLabel('Image alt text (English)').fill('Synthetic screenshot');
 await page.getByLabel('Image alt text (Dari)').fill('تصویر آزمایشی');
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await page.waitForURL(/\/admin\/projects\/[0-9a-f-]{36}$/);
 await page.getByRole('heading',{name:'Edit project',exact:true}).waitFor();
 await publicPage.goto(origin+'/en/projects/phase3-browser-workbench',{waitUntil:'networkidle'});assert.equal(await publicPage.locator('[data-case-study]').count(),0);
 await page.getByRole('button',{name:'Private preview',exact:true}).click();
 await page.getByLabel('Preview language',{exact:true}).selectOption('fa');
 await page.getByText('شرح تصویر آزمایشی',{exact:true}).waitFor();
 await page.getByLabel('Preview language',{exact:true}).selectOption('en');
 await page.getByRole('button',{name:'Review and publish',exact:true}).click();
 const publishDialog=page.getByRole('dialog',{name:'Review and publish'});
 await publishDialog.getByLabel('I reviewed and confirm this exact action.').check();
 await publishDialog.getByRole('button',{name:'Confirm identity & continue'}).click();
 async function authenticateProjectAction(){const challenge=page.getByRole('dialog',{name:'Confirm your identity'});await challenge.getByLabel('Password').fill(password);await challenge.getByLabel('Authenticator code').fill(await nextCode());await challenge.getByRole('button',{name:'Verify identity'}).click()}
 await authenticateProjectAction();
 await page.getByText('The exact reviewed revision has been published in both languages.').waitFor();
 await publicPage.goto(origin+'/en/projects/phase3-browser-workbench',{waitUntil:'networkidle'});
 await publicPage.getByRole('heading',{name:'Browser workbench fixture',exact:true}).waitFor();
 const media=publicPage.locator('[data-walkthrough-row="0"] img');const publishedPath=await media.getAttribute('src');assert.ok(publishedPath?.startsWith('/api/public/media/'));
 assert.equal((await publicPage.request.get(origin+publishedPath)).status(),200);await publicPage.getByText('Explanation of uploaded synthetic screenshot',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Archive publication',exact:true}).click();const archiveDialog=page.getByRole('dialog',{name:'Archive publication?'});await archiveDialog.getByLabel('I reviewed and confirm this exact action.').check();await archiveDialog.getByRole('button',{name:'Confirm identity & continue'}).click();await authenticateProjectAction();
 await page.getByText('This publication was archived in both languages. History was retained.').waitFor();
 await publicPage.goto(origin+'/en/projects/phase3-browser-workbench',{waitUntil:'networkidle'});assert.equal(await publicPage.locator('[data-case-study]').count(),0);assert.equal((await publicPage.request.get(origin+publishedPath)).status(),404);
 console.log('Phase 3 A+C integrated browser: actual owner editor, private draft, linked screenshot, bilingual preview, MFA publication, public image and MFA archive verified.');
 await publicPage.goto(origin+'/admin/projects/curation');await publicPage.waitForURL(/\/admin\/sign-in/);assert.deepEqual(errors,[]);
 console.log('Phase 3 C browser acceptance passed: private media upload and draft captions, filtered media library, actual owner MFA-reviewed curation, public snapshot order, responsive widths and anonymous denial.');
 await owner.close();await guest.close();
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})}
