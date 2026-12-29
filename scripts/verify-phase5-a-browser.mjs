// Actual desktop owner and dual-tab guests, real isolated PostgreSQL and production Next.js.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {randomUUID} from 'node:crypto';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),listener=net.createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,...db.env},stdio:'inherit'});
let browser,pool;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts'),{getPool,withTransaction}=await import('../lib/server/db.ts');
 const {publishProfiles}=await import('../lib/server/public-profile.ts'),{policiesDefinition}=await import('../lib/server/phase2/c.ts');
 const {readSection,saveSection,reviewSection,publishSection}=await import('../lib/server/phase2/sections.ts'),{blankPolicies}=await import('../lib/shared/phase2/c.ts'),{sectionActionScope}=await import('../lib/shared/phase2/sections.ts');
 const {createOTP}=await import('@better-auth/utils/otp'),{base32}=await import('@better-auth/utils/base32');
 pool=getPool();const email='phase5-a-browser-owner@fixture.invalid',password='Synthetic-phase5-analytics-97!',invitation=await issueActivation(email);
 // Only the disposable synthetic content fixtures are seeded; all analytics
 // approval, identity, consent, withdrawal and reporting use actual UI handlers.
 const en={displayName:'Synthetic portfolio fixture',professionalTitle:'Synthetic test',heroIntroduction:'No real data or launch',aboutSummary:'Synthetic browser content'};
 await withTransaction(tx=>publishProfiles(tx,{en,fa:{...en,displayName:'نمونه آزمایشی'}}));
 const draft=blankPolicies();for(const kind of ['privacy','consent'])draft[kind]={en:{title:kind==='privacy'?'Synthetic privacy policy':'Synthetic consent notice',summary:'Fixture only',body:'Local test only. Aggregate views are optional; affirmative consent required. Withdraw at any time.'},fa:{title:'سیاست آزمایشی',summary:'فقط آزمایش',body:'تنها آزمایش محلی؛ شمارش اختیاری با رضایت.'}};draft.reviewedAccuracy=true;
 let section=await readSection(policiesDefinition);section=await saveSection(policiesDefinition,{version:section.version,content:draft});
 const review=await reviewSection(policiesDefinition,{version:section.version,revisionId:section.draft.id},'synthetic-browser-fixture');assert.deepEqual(review.issues,{});
 await publishSection(policiesDefinition,{version:section.version,revisionId:section.draft.id,receipt:review.receipt,proof:'a'.repeat(43),reviewed:true},'synthetic-browser-fixture',async(_tx,scope)=>assert.equal(scope,sectionActionScope('policies','publish',section.draft.id,section.version)));
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 // The approved bot-denial filter rejects headless identifiers. A standard
 // browser user-agent simulates a genuine guest; bot denial tested separately.
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const guest=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',userAgent:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'});
 await guest.addInitScript(()=>{window.__readyConsentControls=new WeakSet();window.addEventListener('portfolio:control-hydrated',e=>window.__readyConsentControls.add(e.detail));});
 const page=await owner.newPage(),visitor=await guest.newPage(),errors=[];
 async function openPreferences(target,label){
  await target.waitForFunction(text=>Array.from(document.querySelectorAll('button')).some(el=>el.textContent.trim()===text&&window.__readyConsentControls?.has(el)),label);
  const button=target.getByRole('button',{name:label,exact:true}).first();
  const response=target.waitForResponse(r=>new URL(r.url()).pathname==='/api/public/consent'&&r.request().method()==='GET',{timeout:30000});
  await button.click();const result=await response;assert.equal(result.status(),200,await result.text());
  const dialog=target.getByRole('dialog',{name:label});await dialog.waitFor({state:'visible'});return dialog;
 }
 for(const p of [page,visitor]){p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 let events=0;guest.on('request',r=>{if(new URL(r.url()).pathname==='/api/public/analytics/events')events++});
 async function total(){return Number((await pool.query('SELECT COALESCE(sum(tally),0)::int n FROM portfolio.analytics_aggregate_metrics')).rows[0].n)}
 async function waitTotal(expected){for(let i=0;i<100;i++){if(await total()===expected)return;await new Promise(r=>setTimeout(r,100))}assert.equal(await total(),expected);}
 await visitor.goto(origin+'/en',{waitUntil:'networkidle'});const initial=await visitor.request.get(origin+'/api/public/consent');assert.equal(initial.status(),200);assert.equal((await initial.json()).data.enabled,false);let prefs=await openPreferences(visitor,'Privacy preferences');
 await prefs.getByText('Not enabled by the owner. Optional analytics is off.',{exact:true}).waitFor();assert.ok(await prefs.getByLabel('Allow optional analytics (disabled)').isDisabled());assert.equal(events,0);await prefs.getByRole('button',{name:'Done',exact:true}).click();
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const key=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(key));const stepNow=()=>Math.floor(Date.now()/30000);let lastStep=stepNow()-1;
 async function nextCode(){const step=Math.max(lastStep+1,stepNow());while(stepNow()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step);}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.goto(origin+'/admin/website');await page.getByRole('navigation',{name:'Website sections'}).getByRole('link',{name:'Analytics',exact:true}).click();await page.waitForURL(origin+'/admin/website/analytics');await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();await page.getByText('Report unavailable while disabled',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Enable optional analytics'}).click();let reviewDialog=page.getByRole('dialog',{name:'Enable optional analytics?'});
 await reviewDialog.getByLabel('I reviewed the exact current policy, environment and action.').check();await reviewDialog.getByRole('button',{name:'Confirm activation'}).click();
 async function identity(){const challenge=page.getByRole('dialog',{name:'Confirm your identity'});await challenge.getByLabel('Password').fill(password);await challenge.getByLabel('Authenticator code').fill(await nextCode());await challenge.getByRole('button',{name:'Verify identity'}).click()}
 await identity();await page.getByText('Collection enabled',{exact:true}).waitFor();await page.getByRole('heading',{name:'No eligible views yet'}).waitFor();assert.equal(await total(),0);
 await visitor.bringToFront();prefs=await openPreferences(visitor,'Privacy preferences');
 await prefs.getByRole('button',{name:'Decline optional analytics',exact:true}).click();assert.equal(events,0);await prefs.getByRole('button',{name:'Save preferences'}).click();await prefs.getByText('Optional analytics declined.',{exact:true}).waitFor();await prefs.getByRole('button',{name:'Done',exact:true}).click();
 assert.equal(await total(),0);assert.equal(events,0);
 prefs=await openPreferences(visitor,'Privacy preferences');await prefs.getByRole('button',{name:'Allow optional analytics',exact:true}).click();assert.equal(await total(),0);await prefs.getByRole('button',{name:'Save preferences'}).click();await prefs.getByText('Optional analytics allowed for this short-lived consent.',{exact:true}).waitFor();
 await mkdir('card-layout-evidence',{recursive:true});await visitor.screenshot({path:'card-layout-evidence/phase5-consent-en-mobile.png',fullPage:true});await prefs.getByRole('button',{name:'Done',exact:true}).click();await waitTotal(1);
 const proofCookie=(await guest.cookies()).find(c=>c.name==='portfolio-consent');assert.ok(proofCookie?.httpOnly&&proofCookie.sameSite==='Strict');
 // Legitimate new document views only; no duplicate hydration or raw history.
 for(let n=2;n<=5;n++){await visitor.reload();await visitor.getByRole('heading',{name:'Synthetic portfolio fixture',level:1,exact:true}).waitFor();await waitTotal(n)}
 const second=await guest.newPage();second.setDefaultTimeout(60000);second.on('pageerror',e=>errors.push(e.message));
 await second.bringToFront();await second.goto(origin+'/fa');await second.getByRole('button',{name:'ترجیحات حریم خصوصی',exact:true}).first().waitFor();await waitTotal(6);
 assert.equal(await second.locator('html').getAttribute('dir'),'rtl');
 const faPrefs=await openPreferences(second,'ترجیحات حریم خصوصی');
 await faPrefs.getByRole('button',{name:'لغو رضایت',exact:true}).click();await faPrefs.getByRole('button',{name:'ذخیره ترجیحات'}).click();await faPrefs.getByText('تحلیل اختیاری رد شد.',{exact:true}).waitFor();await faPrefs.getByRole('button',{name:'بستن',exact:true}).last().click();
 const rejected=await fetch(origin+'/api/public/analytics/events',{method:'POST',headers:{origin,referer:origin+'/en','content-type':'application/json','user-agent':'Mozilla/5.0 Chrome/149.0',cookie:proofCookie.name+'='+proofCookie.value},body:JSON.stringify({surface:'home',locale:'en',metric:'page_view',nonce:randomUUID()})});assert.equal(rejected.status,403);
 await visitor.bringToFront();await visitor.reload();await visitor.getByRole('heading',{name:'Synthetic portfolio fixture',level:1,exact:true}).waitFor();assert.equal(await total(),6);
 assert.equal((await visitor.request.get(origin+'/api/admin/analytics/report')).status(),401);
 await page.getByRole('button',{name:'Retry report'}).click();await page.locator('.analytics-summary-count strong').filter({hasText:'Suppressed'}).waitFor();await page.getByLabel('Language',{exact:true}).selectOption('en');await page.getByRole('button',{name:'Apply date range'}).click();await page.locator('.analytics-summary-count strong').filter({hasText:/^5$/}).waitFor();
 await page.screenshot({path:'card-layout-evidence/phase5-analytics-desktop.png',fullPage:true});
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'analytics width '+width);}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'card-layout-evidence/phase5-analytics-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Disable collection'}).click();reviewDialog=page.getByRole('dialog',{name:'Disable analytics collection?'});await reviewDialog.getByLabel('I reviewed the exact current policy, environment and action.').check();await reviewDialog.getByRole('button',{name:'Confirm disable'}).click();await identity();await page.getByText('Collection off',{exact:true}).waitFor();assert.equal(await total(),6);
 assert.deepEqual(errors,[]);
 console.log('Phase 5 A browser: owner MFA consent activation/disable, refusal/explicit opt-in, actual bilingual views, cross-tab withdrawal and stale-proof denial, suppressed reports, owner-only route, responsive widths, no hydration errors.');
 await owner.close();await guest.close();
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await pool?.end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});}
