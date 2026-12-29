// P02-C actual UI verification. Run after an exact local production-mode build:
// node --conditions=react-server --import tsx scripts/verify-website-browser.mjs
// Synthetic owner and locally isolated PostgreSQL/media only, no production access.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import sharp from 'sharp';
import {startDevelopmentDatabase} from './dev-db.mjs';
const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listener=net.createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(ROOT,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:ROOT,env:{...process.env,...db.env},stdio:'inherit'});
let browser;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
 const {getPool,withTransaction}=await import('../lib/server/db.ts');
 const {publishProfiles}=await import('../lib/server/public-profile.ts');
 const {createOTP}=await import('@better-auth/utils/otp');const {base32}=await import('@better-auth/utils/base32');
 const email='website-browser@test.invalid',password='Synthetic-website-browser-84!';
 let invitation;try{
  // Seed the published P01 prerequisite only in this disposable test DB.
  const p={displayName:'Synthetic website profile',professionalTitle:'Test engineer',heroIntroduction:'Test-only profile',aboutSummary:'Example biography'};
  await withTransaction(tx=>publishProfiles(tx,{en:p,fa:{...p,displayName:'نمایه آزمایشی وب',professionalTitle:'مهندس آزمون',heroIntroduction:'فقط آزمون',aboutSummary:'زندگی نامه آزمایشی'}}));
  invitation=await issueActivation(email);
 }finally{await getPool().end()}
 let ready=false;for(let attempt=0;attempt<80;attempt++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500));}assert.equal(ready,true);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),guest=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await owner.newPage(),publicPage=await guest.newPage(),errors=[];page.setDefaultTimeout(60000);publicPage.setDefaultTimeout(60000);
 for(const p of [page,publicPage]){p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim();const otp=createOTP(base32.decode(secret));const currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 async function savePreview(){await page.getByRole('button',{name:'Save & preview',exact:true}).click();await page.getByRole('heading',{name:'Private preview',exact:true}).waitFor();}
 async function publish(){await page.getByRole('button',{name:'Review and publish',exact:true}).click();const review=page.getByRole('dialog',{name:'Review and publish'});await review.getByLabel('I reviewed and confirm this exact action.').check();await review.getByRole('button',{name:'Confirm identity & continue'}).click();const identity=page.getByRole('dialog',{name:'Confirm your identity'});await identity.getByLabel('Password').fill(password);await identity.getByLabel('Authenticator code').fill(await nextCode());await identity.getByRole('button',{name:'Verify identity'}).click();await page.getByText('The exact reviewed revision has been published in both languages.').waitFor();}
 async function snapshot(locale='en'){const r=await publicPage.request.get(origin+'/api/public/home?locale='+locale);assert.equal(r.status(),200);return (await r.json()).data;}
 await mkdir('card-layout-evidence',{recursive:true});
 await publicPage.goto(origin+'/en/privacy');await publicPage.getByText('Reviewed text has not yet been published.').waitFor();await publicPage.getByRole('button',{name:'Privacy preferences',exact:true}).first().click();let dialog=publicPage.getByRole('dialog',{name:'Privacy preferences'});assert.ok(await dialog.getByLabel('Allow optional analytics (disabled)').isDisabled());assert.equal(await dialog.getByLabel('Allow optional analytics (disabled)').isChecked(),false);await dialog.getByRole('button',{name:'Done',exact:true}).click();

 await page.goto(origin+'/admin/website',{waitUntil:'networkidle'});await page.waitForURL(origin+'/admin/website/layout');
 await page.getByLabel('Experience & education',{exact:true}).check();await page.getByRole('button',{name:'Move Experience & education up'}).click();await page.getByLabel('CV',{exact:true}).check();await page.getByRole('button',{name:'Hide CV'}).click();
 assert.equal((await snapshot()).sections?.layout,undefined);await savePreview();await page.getByLabel('Preview language').selectOption('fa');await page.getByRole('heading',{name:'چیدمان پیشنهادی'}).waitFor();
 await page.getByLabel('Preview viewport').selectOption('phone');await page.screenshot({path:'card-layout-evidence/website-synthetic-layout.png',fullPage:true});await publish();
 const layout=(await snapshot()).sections.layout;assert.deepEqual(layout.order,['hero','work','about','experience','skills','cv','services','contact']);assert.deepEqual(layout.hidden,['cv']);
 assert.equal((await snapshot('fa')).sections.layout.hidden[0],'cv');console.log('Website: mandatory layout, optional keyboard move/hide, preview and exact publication verified.');

 await page.getByRole('link',{name:'Appearance & language',exact:true}).click();await page.getByLabel('Default public theme').selectOption('dark');
 const adminTheme=await page.locator('html').getAttribute('data-theme');await page.getByRole('button',{name:'Light preview',exact:true}).click();await page.locator('.website-theme-preview[data-preview-theme=light]').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),adminTheme);
 await page.getByRole('button',{name:'Choose / upload monogram'}).click();const picker=page.getByRole('dialog',{name:'Choose or upload media'});await picker.getByRole('button',{name:'Upload',exact:true}).click();
 const png=await sharp({create:{width:500,height:500,channels:3,background:'#1657b5'}}).png().toBuffer();await picker.locator('input[type=file]').setInputFiles({name:'test-mark.png',mimeType:'image/png',buffer:png});await picker.getByLabel('Asset label').fill('Synthetic website mark');await picker.getByLabel('Source and usage rights').fill('Generated test fixture only');await picker.getByLabel(/I have permission to use this image on the portfolio/).check();await picker.getByRole('button',{name:'Upload privately'}).click();await picker.getByRole('button',{name:'Select brand'}).click({timeout:60000});await picker.getByRole('button',{name:'Apply selected brand'}).click();
 await page.getByRole('button',{name:'Choose / upload favicon'}).click();await picker.getByRole('button',{name:'Select brand'}).click();await picker.getByRole('button',{name:'Apply selected brand'}).click();
 assert.equal((await snapshot()).sections?.appearance,undefined);await savePreview();await publish();const appearance=(await snapshot()).sections.appearance;
 assert.equal(appearance.defaultTheme,'dark');assert.match(appearance.monogramPath,/^\/api\/public\/website-media\//);assert.equal(appearance.monogramPath,appearance.faviconPath);assert.equal((await publicPage.request.get(origin+appearance.monogramPath)).status(),200);
 await publicPage.goto(origin+'/en',{waitUntil:'networkidle'});assert.equal(await publicPage.locator('html').getAttribute('data-theme'),'dark');assert.ok(await publicPage.locator('link[rel="icon"]').evaluateAll((links,p)=>links.some(link=>link.getAttribute('href')===p),appearance.faviconPath));
 await publicPage.getByRole('combobox',{name:'Theme',exact:true}).selectOption('light');await publicPage.reload();assert.equal(await publicPage.locator('html').getAttribute('data-theme'),'light');console.log('Website: validated mark/favicon, default visitor theme and independent override verified.');

 await page.getByRole('link',{name:'SEO & social',exact:true}).click();await page.locator('#en-title').fill('Synthetic website title');await page.locator('#en-description').fill('Synthetic English description');await page.locator('#fa-title').fill('عنوان وب آزمایشی');await page.locator('#fa-description').fill('توضیح وب آزمایشی');
 await page.locator('#en-socialTitle').fill('Synthetic share title');await page.locator('#fa-socialTitle').fill('عنوان اشتراک آزمایشی');
 assert.equal((await snapshot()).sections?.seo,undefined);await savePreview();await page.getByLabel('Preview language').selectOption('en');await page.getByRole('heading',{name:'Search result preview'}).waitFor();await publish();
 await publicPage.goto(origin+'/en',{waitUntil:'networkidle'});assert.equal(await publicPage.title(),'Synthetic website title');
 assert.match(await publicPage.locator('meta[name=robots]').getAttribute('content'),/noindex/);assert.equal((await publicPage.locator('meta[property="og:title"]').getAttribute('content')),'Synthetic share title');
 const robots=await publicPage.request.get(origin+'/robots.txt');assert.match(await robots.text(),/Disallow: \/\s*$/m);assert.ok(!(await (await publicPage.request.get(origin+'/sitemap.xml')).text()).includes('<loc>'));
 console.log('Website: bilingual eligible SEO, social metadata and development noindex/sitemap gate verified.');

 await page.getByRole('link',{name:'Privacy & terms',exact:true}).click();
 await page.locator('#privacy-en-title').fill('Synthetic privacy policy');await page.locator('#privacy-en-body').fill('## Information\nSynthetic fixture for UI verification only.');await page.locator('#privacy-fa-title').fill('سیاست حریم خصوصی آزمایشی');await page.locator('#privacy-fa-body').fill('## اطلاعات\nفقط متن آزمون رابط کاربری.');
 await page.getByLabel('Policy type').selectOption('terms');await page.locator('#terms-en-title').fill('Synthetic terms');await page.locator('#terms-en-body').fill('Synthetic test fixture only.');await page.locator('#terms-fa-title').fill('شرایط آزمایشی');await page.locator('#terms-fa-body').fill('فقط متن آزمایشی.');
 await page.getByLabel('I reviewed the accuracy of this bilingual policy draft.').check();assert.equal((await snapshot()).sections?.policies,undefined);await savePreview();await page.getByLabel('Preview language').selectOption('fa');await page.getByLabel('Policy preview').selectOption('terms');await page.getByRole('heading',{name:'شرایط آزمایشی'}).waitFor();await publish();
 await publicPage.goto(origin+'/fa/privacy');await publicPage.getByRole('heading',{name:'سیاست حریم خصوصی آزمایشی',level:1}).waitFor();assert.equal(await publicPage.locator('html').getAttribute('dir'),'rtl');
 await publicPage.getByRole('button',{name:'ترجیحات حریم خصوصی',exact:true}).first().click();dialog=publicPage.getByRole('dialog',{name:'ترجیحات حریم خصوصی'});assert.ok(await dialog.getByLabel('اجازه تحلیل اختیاری (غیرفعال)').isDisabled());await dialog.getByRole('button',{name:'بستن',exact:true}).last().click();
 await publicPage.goto(origin+'/en/terms');await publicPage.getByRole('heading',{name:'Synthetic terms',level:1}).waitFor();assert.match(await publicPage.locator('meta[name=robots]').getAttribute('content'),/noindex/);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await publicPage.setViewportSize({width,height:850});assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await publicPage.screenshot({path:'card-layout-evidence/website-synthetic-policy.png',fullPage:true});
 await publicPage.goto(origin+'/admin/website');await publicPage.waitForURL(/\/admin\/sign-in/);assert.deepEqual(errors,[]);console.log('Website C actual browser acceptance passed: layout, appearance, SEO, policies, consent disabled, responsive widths, owner denial.');
 await guest.close();await owner.close();
}finally{
 if(browser)await browser.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(ROOT,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});
}
