// Run after a production-mode local build: node --conditions=react-server --import tsx scripts/verify-phase2-b-browser.mjs
// No live browser, credentials or production data: fresh embedded test database and synthetic owner.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {PDFDocument,StandardFonts} from 'pdf-lib';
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
 const email='browser-cv-owner@test.invalid',password='Synthetic-CV-Browser-72!';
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
 await page.goto(origin+'/admin/content/cv',{waitUntil:'networkidle'});
 await page.getByRole('heading',{name:'CV',exact:true}).waitFor();await page.locator('#primaryLanguage').selectOption('en');
 await page.getByRole('button',{name:'Choose / upload PDF',exact:true}).click();
 const picker=page.getByRole('dialog',{name:'Choose or upload approved CV PDF'});
 const doc=await PDFDocument.create(),pdfPage=doc.addPage([595,842]);const font=await doc.embedFont(StandardFonts.Helvetica);pdfPage.drawText('Synthetic portfolio CV test',{x:28,y:720,font,size:15});const bytes=Buffer.from(await doc.save({useObjectStreams:false}));
 await picker.locator('input[type=file]').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:bytes});
 await picker.getByRole('button',{name:'Upload & validate'}).click();
 await picker.getByRole('button',{name:'Use selected PDF'}).click({timeout:60000});
 await page.locator('#rightsReviewed').check();await page.locator('#label-en').fill('Curriculum vitae');await page.locator('#label-fa').fill('رزومه');
 await page.getByRole('button',{name:'Save & preview'}).click();await page.getByRole('heading',{name:'Private preview'}).waitFor();
 await publicPage.goto(origin+'/en#about',{waitUntil:'networkidle'});assert.equal(await publicPage.getByRole('link',{name:'Open Curriculum vitae'}).count(),0);
 assert.equal(await publicPage.evaluate(async()=> (await fetch('/api/public/cv?locale=en')).status),404);
 async function freshAction(){
  const review=page.getByRole('dialog',{name:/Review and publish|Archive publication/});await review.getByLabel('I reviewed and confirm this exact action.').check();await review.getByRole('button',{name:'Confirm identity & continue'}).click();
  const reauth=page.getByRole('dialog',{name:'Confirm your identity'});await reauth.locator('input[name=password]').fill(password);await reauth.getByLabel('Authenticator code').fill(await nextCode());await reauth.getByRole('button',{name:'Verify identity'}).click();
 }
 await page.getByRole('button',{name:'Review and publish',exact:true}).click();await freshAction();
 await page.getByText('The exact reviewed revision has been published in both languages.').waitFor();
 await publicPage.reload({waitUntil:'networkidle'});const open=publicPage.getByRole('link',{name:'Open Curriculum vitae'});await open.waitFor();const cvPath=await open.getAttribute('href');assert.match(cvPath,/^\/en\/cv\?v=[0-9a-f]{64}$/);
 const downloaded=await publicPage.evaluate(async href=>{const r=await fetch(href+'&download=1');return {status:r.status,mime:r.headers.get('content-type'),disposition:r.headers.get('content-disposition'),size:(await r.arrayBuffer()).byteLength}},cvPath);
 assert.equal(downloaded.status,200);assert.equal(downloaded.mime,'application/pdf');assert.match(downloaded.disposition,/attachment/);assert.equal(downloaded.size,bytes.length);
 await publicPage.goto(origin+'/fa#about',{waitUntil:'networkidle'});await publicPage.getByText('فایل انگلیسی',{exact:true}).waitFor();
 const {verifyRebuiltPortfolio}=await import('./smoke-deployed.mjs');
 await verifyRebuiltPortfolio({origin,allowLoopback:true,fixture:true,allowEmptyWork:true});
 await page.getByRole('button',{name:'Archive publication',exact:true}).click();await freshAction();await page.getByText('This publication was archived in both languages. History was retained.').waitFor();
 assert.equal(await publicPage.evaluate(async href=>(await fetch(href)).status,cvPath),404);
 await page.goto(origin+'/admin/content/contact',{waitUntil:'networkidle'});await page.locator('#heading-en').fill('Get in touch');await page.locator('#heading-fa').fill('تماس بگیرید');
 await page.getByRole('button',{name:'Add channel',exact:true}).click();
 await page.locator('input[id$="-label-en"]').fill('Public email');await page.locator('input[id$="-label-fa"]').fill('ایمیل عمومی');
 await page.locator('input[id$="-address"]').fill('synthetic-public@test.invalid');
 await page.getByRole('button',{name:'Validate link'}).click();await page.getByText(/Format is valid/).waitFor();
 await page.getByLabel('Ownership, accuracy and public sharing reviewed').check();await page.getByLabel('Visible in public after publication').check();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await page.getByRole('button',{name:'Save & preview'}).click();await page.getByRole('button',{name:'Review and publish',exact:true}).click();await freshAction();await page.getByText('The exact reviewed revision has been published in both languages.').waitFor();
 await publicPage.goto(origin+'/en#contact',{waitUntil:'networkidle'});const link=publicPage.locator('#contact a[href="mailto:synthetic-public@test.invalid"]');await link.waitFor();assert.ok(!await publicPage.locator('#contact').innerText().then(t=>t.includes(email)));
 await publicPage.goto(origin+'/fa#contact',{waitUntil:'networkidle'});await publicPage.locator('#contact a[href="mailto:synthetic-public@test.invalid"]').waitFor();assert.equal(await publicPage.locator('html').getAttribute('dir'),'rtl');
 await mkdir('card-layout-evidence',{recursive:true});await publicPage.screenshot({path:'card-layout-evidence/phase2-b-public-contact-fa.png',fullPage:true});await page.screenshot({path:'card-layout-evidence/phase2-b-owner-contact.png',fullPage:true});
 assert.deepEqual(errors,[]);await guest.close();await context.close();
 console.log('Phase 2 Group B browser acceptance: actual owner CV upload, draft privacy, MFA publication, PDF read/download/withdrawal, responsive direct-contact editor, bilingual public contact, private owner identity exclusion.');
}finally{
 if(browser)await browser.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})
}
