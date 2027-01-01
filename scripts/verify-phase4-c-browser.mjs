// Actual bilingual guest privacy request, local mail sink, owner MFA retention browser path.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),listener=net.createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,...db.env},stdio:'inherit'});
let browser,pool;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts'),{getPool}=await import('../lib/server/db.ts');
 const {createOTP}=await import('@better-auth/utils/otp'),{base32}=await import('@better-auth/utils/base32');
 pool=getPool();const email='phase4-c-browser-owner@test.invalid',password='Synthetic-phase4-private-73!',invitation=await issueActivation(email);
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),guest=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'}),page=await owner.newPage(),visitor=await guest.newPage(),errors=[];
 page.setDefaultTimeout(60000);visitor.setDefaultTimeout(60000);for(const p of [page,visitor]){p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.locator('input[name=password]').fill(password);await page.locator('input[name=confirm]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const stepNow=()=>Math.floor(Date.now()/30000);let lastStep=stepNow()-1;
 async function nextCode(){const step=Math.max(lastStep+1,stepNow());while(stepNow()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step);}
 // Busy shared CI runners can delay a TOTP between generation and submission.
 // Retry only a rejected authentication once with a fresh code; never retry
 // a mutation or weaken the actual server verification.
 async function verifyIdentity(identity){
  await identity.getByLabel('Password').fill(password);
  for(let attempt=0;attempt<2;attempt++){
   await identity.getByLabel('Authenticator code').fill(await nextCode());
   const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/reauth'&&r.request().method()==='POST');
   await identity.getByRole('button',{name:'Verify identity'}).click();
   const result=await response;
   if(result.ok())return;
   if(result.status()!==401||attempt===1)throw Error('Isolated identity verification failed: HTTP '+result.status());
  }
 }

 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await mkdir('card-layout-evidence',{recursive:true});
 await visitor.goto(origin+'/en/privacy/request');await visitor.getByRole('heading',{name:'Privacy request',exact:true}).waitFor();await visitor.getByLabel('Email',{exact:false}).fill('phase4-c-guest@test.invalid');await visitor.getByLabel('Request type').selectOption('delete');await visitor.getByLabel('Optional details').fill('Synthetic test request.');await visitor.getByRole('button',{name:'Request verification'}).click();await visitor.getByText(/Verification queued/).waitFor();
 assert.equal((await visitor.request.get(origin+'/api/admin/communications/privacy-requests')).status(),401);
 await page.goto(origin+'/admin/operations/delivery');await page.getByRole('heading',{name:'Communication delivery'}).waitFor();await page.getByText('Local mail sink only',{exact:true}).waitFor();await page.getByRole('button',{name:'Process local queue'}).click();await page.getByText('Accepted by local sink',{exact:true}).waitFor();
 const id=(await pool.query("SELECT id FROM portfolio.communication_outbox WHERE purpose='privacy_verify' ORDER BY created_at DESC LIMIT 1")).rows[0].id;const mail=JSON.parse(await readFile(path.join(db.env.PORTFOLIO_MAIL_SINK_DIRECTORY,id+'.json'),'utf8')),link=mail.text.match(/http[^\s]+/)[0];
 await visitor.goto(link);await visitor.getByRole('button',{name:'Verify request',exact:true}).waitFor();assert.ok(!visitor.url().includes('#'));await visitor.getByRole('button',{name:'Verify request',exact:true}).click();await visitor.getByText('Your request is verified and ready for owner review.').waitFor();
 await page.goto(origin+'/admin/operations/privacy');await page.getByRole('link',{name:'Review request',exact:true}).click();await page.getByRole('heading',{name:'Verified delete request'}).waitFor();await page.getByText('Email: phase4-c-guest@test.invalid',{exact:true}).waitFor();await page.getByRole('button',{name:'Review request closure'}).click();await page.getByLabel('I reviewed this exact action and record.').check();await page.getByRole('button',{name:'Confirm identity & continue'}).click();
 const identity=page.getByRole('dialog',{name:'Confirm your identity'});await verifyIdentity(identity);await page.getByText('The reviewed action was recorded.').waitFor();
 const rid=(await pool.query("SELECT id FROM portfolio.privacy_requests WHERE state='closed' ORDER BY closed_at DESC LIMIT 1")).rows[0].id;await pool.query("UPDATE portfolio.privacy_requests SET closed_at=now()-interval '13 months' WHERE id=$1",[rid]);await page.goto(origin+'/admin/operations/privacy/'+rid);await page.getByText('Eligible for individual disposition',{exact:true}).waitFor();await page.getByRole('button',{name:'Review individual disposition'}).click();await page.getByLabel('I reviewed this exact action and record.').check();await page.getByRole('button',{name:'Confirm identity & continue'}).click();await verifyIdentity(identity);await page.getByText('The reviewed action was recorded.').waitFor();
 assert.equal((await pool.query('SELECT private_cipher FROM portfolio.privacy_requests WHERE id=$1',[rid])).rows[0].private_cipher,null);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});await page.goto(origin+'/admin/operations/delivery');await page.getByRole('heading',{name:'Communication delivery'}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'delivery width '+width);}
 await page.screenshot({path:'card-layout-evidence/phase4-delivery.png',fullPage:true});
 await visitor.goto(origin+'/fa/privacy/request');await visitor.getByRole('heading',{name:'درخواست حریم خصوصی'}).waitFor();assert.equal(await visitor.locator('html').getAttribute('dir'),'rtl');assert.ok(await visitor.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await visitor.screenshot({path:'card-layout-evidence/phase4-privacy-fa.png',fullPage:true});
 await visitor.goto(origin+'/admin/operations/privacy');await visitor.waitForURL(/\/admin\/sign-in/);assert.deepEqual(errors,[]);console.log('Phase 4 C actual browser: bilingual privacy request, local sink, explicit verification, owner MFA closure and individual disposition, responsive layout and guest denial passed.');
 await owner.close();await guest.close();
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await pool?.end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});}
