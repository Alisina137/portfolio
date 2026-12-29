import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir} from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {verifyNativeSelectFocus} from './ui-focus-checks.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listener=net.createServer();await new Promise((r,j)=>{listener.once('error',j);listener.listen(0,'127.0.0.1',r);});const port=listener.address().port;await new Promise(r=>listener.close(r));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
const {getPool}=await import('../lib/server/db.ts');
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const email='browser-owner@test.invalid',password='Synthetic-Browser-Owner-93!';
const invite=await issueActivation(email);
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,stdio:'inherit',env:{...process.env,...db.env}});
let browser;
try{
 let ready=false;for(let i=0;i<70;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}assert.ok(ready);
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 await mkdir('card-layout-evidence',{recursive:true});
 for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/admin/sign-in',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Sign in to Portfolio Admin'}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
  await page.screenshot({path:'card-layout-evidence/owner-sign-in-'+width+'.png',fullPage:true});await context.close();
 }
 const context=await browser.newContext({viewport:{width:390,height:850},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/admin/settings/profile');await page.waitForURL(/\/admin\/sign-in/);assert.equal((await page.request.get(origin+'/api/admin/me')).status(),401);
 await page.goto(invite);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Show new password',exact:true}).click();assert.equal(await page.locator('input[name=password]').getAttribute('type'),'text');await page.getByRole('button',{name:'Hide new password',exact:true}).click();assert.equal(await page.locator('input[name=password]').getAttribute('type'),'password');
 await page.getByRole('button',{name:'Show confirm new password',exact:true}).click();assert.equal(await page.locator('input[name=confirm]').getAttribute('type'),'text');await page.getByRole('button',{name:'Hide confirm new password',exact:true}).click();assert.equal(await page.locator('input[name=confirm]').getAttribute('type'),'password');
 await page.getByRole('button',{name:'Cancel setup',exact:true}).click();await page.getByRole('dialog',{name:'Cancel secure setup?'}).getByRole('button',{name:'Keep setup open'}).click();assert.equal(await page.locator('input[name=password]').inputValue(),password);
 await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();const secret=(await page.locator('code').first().textContent()).trim();assert.ok(secret);assert.ok((await page.url()).indexOf('#')<0);await page.getByRole('button',{name:'Hide setup key'}).click();assert.equal(await page.locator('code').count(),0);assert.equal(await page.getByRole('button',{name:'Copy key',exact:true}).isEnabled(),false);await page.getByRole('button',{name:'Show setup key'}).click();assert.equal((await page.locator('code').first().textContent()).trim(),secret);
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});await page.getByRole('button',{name:'Copy key',exact:true}).click();await page.getByText('Setup key copied. Keep it private.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),secret);

 const totp=createOTP(base32.decode(secret)),currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(resolve=>setTimeout(resolve,200));lastStep=step;return totp.hotp(step)}
 const code=await nextCode();
 await page.getByLabel('Authenticator code').fill(code);await page.getByRole('button',{name:'Verify setup'}).click();
 await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();assert.equal(await page.locator('code').count(),10);
 assert.equal((await page.request.get(origin+'/api/admin/me')).status(),401);
 await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);
 assert.equal((await page.request.get(origin+'/api/admin/me')).status(),401);
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();assert.equal((await page.request.get(origin+'/api/admin/me')).status(),200);
 // Verify the owner dashboard's actual responsive workspace and navigation using the
 // authenticated synthetic owner and real database-backed counts.
 await page.getByRole('link',{name:'Open inbox'}).waitFor();await page.getByRole('link',{name:'Review consultations'}).waitFor();
 await page.setViewportSize({width:1440,height:900});
 assert.equal(await page.locator('.dashboard-metric').count(),4);
 const desktopShell=await page.evaluate(()=>({sidebar: getComputedStyle(document.querySelector('.admin-workspace > .admin-sidebar')).position,content:getComputedStyle(document.querySelector('.admin-content-wrap')).overflowY,bodyWidth:document.documentElement.scrollWidth,viewport:innerWidth,metricCols:getComputedStyle(document.querySelector('.dashboard-metrics')).gridTemplateColumns.split(' ').length}));
 assert.equal(desktopShell.sidebar,'fixed');assert.equal(desktopShell.content,'auto');assert.ok(desktopShell.bodyWidth<=desktopShell.viewport+1);assert.equal(desktopShell.metricCols,4);
 const navIcons=await page.locator('.admin-workspace > .admin-sidebar nav a > [data-icon]').evaluateAll(els=>els.map(e=>e.getAttribute('data-icon')));
 assert.deepEqual(navIcons,['dashboard','content','projects','consultations','messages','website','operations','settings']);
 await page.screenshot({path:'card-layout-evidence/owner-dashboard-1440.png',fullPage:true});
 await page.goto(origin+'/admin/content/skills');await page.getByRole('heading',{name:'Skills and categories'}).waitFor();await verifyNativeSelectFocus(page,page.getByRole('combobox',{name:'Sort'}));await page.goto(origin+'/admin');await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
 await page.getByRole('combobox',{name:'Theme',exact:true}).selectOption('dark');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');await page.screenshot({path:'card-layout-evidence/owner-dashboard-dark.png',fullPage:true});
 await page.getByRole('combobox',{name:'Theme',exact:true}).selectOption('system');
 await page.setViewportSize({width:390,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'card-layout-evidence/owner-dashboard-390.png',fullPage:true});
 const drawerTrigger=page.getByRole('button',{name:'Menu',exact:true});await drawerTrigger.click();
 const drawer=page.getByRole('dialog',{name:'Navigation'});await drawer.getByRole('link',{name:'Messages',exact:true}).waitFor();assert.equal(await drawer.getByRole('link',{name:'Dashboard',exact:true}).getAttribute('aria-current'),'page');await drawer.getByRole('button',{name:'Close navigation'}).click();await drawer.waitFor({state:'hidden'});

 await page.goto(origin+'/admin/settings/profile');await page.getByLabel('Display name').fill('Synthetic browser owner');await page.getByRole('button',{name:'Save profile'}).click();await page.getByText('Private profile saved.').waitFor();assert.equal(await page.getByLabel('Display name').inputValue(),'Synthetic browser owner');
 await page.goto(origin+'/admin/settings/security');await page.getByRole('heading',{name:'Security',exact:true}).waitFor();await page.getByText('MFA is active').waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.screenshot({path:'card-layout-evidence/owner-security-mobile.png',fullPage:true});
 await context.setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await page.getByText(/Private information is hidden/).waitFor();await context.setOffline(false);await page.getByRole('heading',{name:'Security',exact:true}).waitFor({timeout:30000});
 await page.goto(origin+'/admin/sign-out');await page.getByRole('heading',{name:'Sign out?'}).waitFor();await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.waitForURL(/\/admin\/sign-in/);assert.equal((await page.request.get(origin+'/api/admin/me')).status(),401);assert.deepEqual(errors,[]);
 await context.close();
 console.log('Browser authentication acceptance: four responsive sign-in widths; explicit fragment-scrubbed activation, real TOTP, once-only recovery storage, password-only direct denial, owner profile save, protected settings, offline mask and explicit sign-out passed.');
}finally{
 await browser?.close();child.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);child.once('exit',()=>{clearTimeout(timer);r();});});await getPool().end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});
}
