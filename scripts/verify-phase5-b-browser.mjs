// Actual browser owner activation/MFA, reviewed confidential scope, one-time private download.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm,readFile} from 'node:fs/promises';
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
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts'),{getPool}=await import('../lib/server/db.ts'),{digest,encrypt}=await import('../lib/server/auth/crypto.ts');
 const {createOTP}=await import('@better-auth/utils/otp'),{base32}=await import('@better-auth/utils/base32');
 pool=getPool();const email='phase5-b-browser-owner@test.invalid',password='Synthetic-phase5-export-71!',invitation=await issueActivation(email);
 const ref=randomUUID(),privateEmail='phase5b-export-fixture@test.invalid',detail='Never show synthetic details in scope preview';
 await pool.query("INSERT INTO portfolio.privacy_requests(id,email_digest,private_cipher,request_kind,locale,state,token_expires_at,verified_at) VALUES($1,$2,$3,'access','en','verified',now()-interval '1 hour',now())",[ref,digest('privacy-email',privateEmail),encrypt('privacy:'+ref,JSON.stringify({email:privateEmail,details:detail}))]);
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce',acceptDownloads:true}),guest=await browser.newContext(),page=await owner.newPage(),visitor=await guest.newPage(),errors=[];
 page.setDefaultTimeout(60000);for(const p of [page,visitor]){p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const stepNow=()=>Math.floor(Date.now()/30000);let lastStep=stepNow()-1;
 async function nextCode(){const step=Math.max(lastStep+1,stepNow());while(stepNow()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step);}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 const identity=page.getByRole('dialog',{name:'Confirm your identity'});
 async function verify(){await identity.getByLabel('Password').fill(password);await identity.getByLabel('Authenticator code').fill(await nextCode());await identity.getByRole('button',{name:'Verify identity'}).click();}
 await mkdir('card-layout-evidence',{recursive:true});
 await visitor.goto(origin+'/admin/operations/exports');await visitor.waitForURL(/\/admin\/sign-in/);assert.equal((await visitor.request.get(origin+'/api/admin/exports')).status(),401);
 await page.goto(origin+'/admin/operations');await page.getByRole('navigation',{name:'Operations tabs'}).getByRole('link',{name:'Data exports',exact:true}).click();await page.waitForURL(origin+'/admin/operations/exports');await page.getByRole('heading',{name:'Data exports',exact:true}).waitFor();await page.getByRole('button',{name:'Create export'}).click();const dialog=page.getByRole('dialog',{name:'Review export scope'});await dialog.locator('select').first().selectOption('privacy_requests');await dialog.getByLabel('Purpose (private scope)',{exact:false}).fill('Synthetic verified access test');await dialog.getByLabel('Verified email').check();await dialog.getByRole('button',{name:'Preview scope'}).click();await dialog.getByRole('heading',{name:'Exact scope preview'}).waitFor();await dialog.getByText('1 eligible record(s)',{exact:true}).waitFor();assert.equal(await dialog.getByText(privateEmail,{exact:true}).count(),0);assert.equal(await dialog.getByText(detail,{exact:true}).count(),0);
 await page.screenshot({path:'card-layout-evidence/phase5-export-review.png',fullPage:true});
 await dialog.getByRole('button',{name:'Confirm & verify identity'}).click();await verify();await page.getByRole('link',{name:'Download eligible'}).waitFor();await page.getByRole('button',{name:'Inspect export'}).click();await page.getByText('Integrity SHA-256',{exact:true}).waitFor();
 const row=(await pool.query("SELECT id,artifact_cipher,state FROM portfolio.export_jobs")).rows[0];assert.equal(row.state,'ready');assert.ok(row.artifact_cipher);assert.ok(!row.artifact_cipher.includes(privateEmail));
 await page.screenshot({path:'card-layout-evidence/phase5-export-ready.png',fullPage:true});
 await page.getByRole('link',{name:'Download eligible'}).click();await page.getByRole('heading',{name:'Private export download'}).waitFor();await page.getByRole('button',{name:'Download export'}).click();const delivered=page.waitForEvent('download');await verify();const file=await delivered;const filePath=await file.path();const json=JSON.parse(await readFile(filePath,'utf8'));assert.equal(json.records.length,1);assert.equal(json.records[0].reference,ref);assert.equal(json.records[0].email,privateEmail);assert.ok(!JSON.stringify(json).includes(detail));await page.getByText('Download requested.',{exact:false}).waitFor();assert.equal((await pool.query('SELECT artifact_cipher FROM portfolio.export_jobs WHERE id=$1',[row.id])).rows[0].artifact_cipher,null);
 await page.getByRole('link',{name:/Back to data exports/}).click();for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});await page.getByRole('heading',{name:'Data exports',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'data exports width '+width);}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'card-layout-evidence/phase5-export-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Phase 5 B actual owner browser: private scope review, mandatory MFA, encrypted temporary job, one-use integrity-checked attachment, anonymous denial and responsive layout passed.');
 await owner.close();await guest.close();
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await pool?.end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});}
