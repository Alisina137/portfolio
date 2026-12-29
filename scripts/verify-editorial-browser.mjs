// Run after a production-mode local build: node --conditions=react-server --import tsx scripts/verify-editorial-browser.mjs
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
 const email='browser-portfolio@test.invalid',password='Synthetic-editorial-browser-72!';
 let invitation;try{invitation=await issueActivation(email)}finally{await getPool().end()}
 let ready=false;for(let i=0;i<80;i++){try{const h=await fetch(origin+'/api/health');if(h.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}
 assert.equal(ready,true);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});
 // Use the same actual owner entry UI as the dedicated authentication browser journey,
 // rather than a separate APIRequestContext transport/cookie fixture.
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim();assert.ok(secret);
 const otp=createOTP(base32.decode(secret)),currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(resolve=>setTimeout(resolve,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();
 await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();console.log('Browser: owner activation and MFA entry verified.');
 await page.goto(origin+'/admin/content/profile',{waitUntil:'networkidle'});
 await page.locator('#en-displayName').fill('Synthetic browser profile');await page.locator('#en-professionalTitle').fill('Test engineer');await page.locator('#en-heroIntroduction').fill('Example introduction');await page.locator('#en-aboutSummary').fill('Example biography');
 await page.locator('#fa-displayName').fill('نمایه آزمایشی');await page.locator('#fa-professionalTitle').fill('مهندس آزمون');await page.locator('#fa-heroIntroduction').fill('معرفی نمونه');await page.locator('#fa-aboutSummary').fill('زندگی‌نامه نمونه');
 await page.evaluate(()=>{window.__portfolioUploadDocument='same-document';});
 await page.getByRole('button',{name:'Choose or upload media'}).click();
 const dialog=page.getByRole('dialog',{name:'Choose or upload media'});
 await dialog.getByRole('button',{name:'Upload',exact:true}).click();
 const png=await sharp({create:{width:600,height:450,channels:3,background:'#316db1'}}).png().toBuffer();
 await dialog.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await dialog.getByLabel('Asset label').fill('Synthetic portrait');
 await dialog.getByLabel('Source and usage rights').fill('Generated test fixture');
 await dialog.getByLabel(/I have permission to use this image on the portfolio/).check();
 await dialog.getByRole('button',{name:'Upload privately'}).click();
 await dialog.getByRole('button',{name:'Select portrait'}).click({timeout:40000});await dialog.getByRole('button',{name:'Apply selected portrait'}).click();
 await page.locator('#en-portraitAlt').fill('Synthetic test portrait');await page.locator('#fa-portraitAlt').fill('تصویر آزمایشی');
 await page.getByRole('button',{name:'Save draft',exact:true}).click();await page.getByText('Draft saved. Published content is unchanged.').waitFor();
 const guest=await browser.newContext({viewport:{width:390,height:844}}),publicPage=await guest.newPage();
 await publicPage.goto(origin+'/en',{waitUntil:'networkidle'});assert.equal(await publicPage.getByText('Synthetic browser profile',{exact:true}).count(),0);
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 await mkdir('card-layout-evidence',{recursive:true});
 assert.equal(await page.evaluate(()=>window.__portfolioUploadDocument),'same-document','Upload/save must retain the current document and unsaved fields');
 await page.screenshot({path:'card-layout-evidence/editorial-synthetic-owner-profile.png',fullPage:true});console.log('Browser: private validated upload, bilingual draft save and responsive editor verified.');
 await page.getByRole('link',{name:'Private preview'}).click();await page.getByRole('button',{name:'Review and publish'}).waitFor();await page.getByLabel('Preview viewport').selectOption('phone');await page.getByLabel('Preview theme').selectOption('dark');await page.getByRole('button',{name:'Dari',exact:true}).click();await page.getByRole('heading',{name:'نمایه آزمایشی',level:1,exact:true}).waitFor();await page.screenshot({path:'card-layout-evidence/editorial-synthetic-dari-preview.png',fullPage:true});console.log('Browser: private Dari preview, isolated theme and viewport verified.');
 await page.getByRole('button',{name:'Review and publish'}).click();
 await page.getByLabel('I reviewed both languages and approve publishing this exact revision.').check();
 await page.getByRole('button',{name:'Confirm identity & publish'}).click();
 const identity=page.getByRole('dialog',{name:'Confirm your identity'});
 await identity.getByLabel('Password').fill(password);
 // A distinct new TOTP step must be inside the accepted tolerance; wait if needed.
 await identity.getByLabel('Authenticator code').fill(await nextCode());await identity.getByRole('button',{name:'Verify identity'}).click();
 await page.getByText(/Both language versions (published successfully|were saved)/).waitFor({timeout:60000});console.log('Browser: exact reviewed publish with fresh MFA verified.');
 await publicPage.reload({waitUntil:'networkidle'});await publicPage.getByRole('heading',{name:'Synthetic browser profile',level:1}).waitFor({timeout:70000});
 await publicPage.goto(origin+'/fa',{waitUntil:'networkidle'});await publicPage.getByRole('heading',{name:'نمایه آزمایشی',level:1}).waitFor();assert.equal(await publicPage.locator('html').getAttribute('dir'),'rtl');assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await publicPage.screenshot({path:'card-layout-evidence/editorial-synthetic-public-dari.png',fullPage:true});console.log('Browser: bilingual published guest projections verified.');
 await page.goto(origin+'/admin',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Dashboard',level:1}).waitFor();
 await page.getByText('No unpublished drafts need review.').waitFor();
 await page.getByRole('link',{name:'View system health'}).click();await page.getByText('Database query and environment marker verified.').waitFor({timeout:30000});
 await page.getByText(/Local test mail sink only/).waitFor();
 await page.getByRole('link',{name:'Activity history',exact:true}).click();await page.getByLabel('Category').selectOption('publication');
 const publication=page.getByRole('row').filter({hasText:'content published'});await publication.getByRole('button',{name:'View safe detail'}).click();await page.getByRole('dialog',{name:'Safe event detail'}).waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('link',{name:'Operational alerts',exact:true}).click();await page.getByRole('heading',{name:'Encrypted backup archive',exact:true}).waitFor();await page.getByText(/No verified backup within the last 24 hours/).waitFor();await page.getByLabel('Category').selectOption('security');await page.getByText('No alerts match these filters').waitFor();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
 await page.screenshot({path:'card-layout-evidence/operations-synthetic-alerts.png',fullPage:true});await publicPage.goto(origin+'/admin/operations/health');await publicPage.waitForURL(/\/admin\/sign-in/);
 assert.deepEqual(errors,[]);await guest.close();await context.close();console.log('Editorial and operations actual browser verification passed: private owner media, bilingual edit, reviewed MFA publication, guest EN/FA and actual dashboard/health/activity/alert controls.');
}finally{
 if(browser)await browser.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})
}
