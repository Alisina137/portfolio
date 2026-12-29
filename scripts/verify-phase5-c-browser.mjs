// Real browser evidence with local-only disposable PostgreSQL and RSA test key.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),listener=net.createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});const keys=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const env={...process.env,...db.env,PORTFOLIO_BACKUP_DIRECTORY:path.join(db.directory,'archive'),PORTFOLIO_BACKUP_PUBLIC_KEY:keys.publicKey};Object.assign(process.env,env);const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env,stdio:'inherit'});
let browser,pool,target;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts'),{getPool}=await import('../lib/server/db.ts'),{verifyIsolatedRestore}=await import('../lib/server/phase5/backup-restore.ts');
 const {createOTP}=await import('@better-auth/utils/otp'),{base32}=await import('@better-auth/utils/base32');
 pool=getPool();const email='phase5-c-owner@test.invalid',password='Synthetic-backup-browser-73!',invitation=await issueActivation(email);
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),guest=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'}),page=await owner.newPage(),visitor=await guest.newPage(),errors=[];
 page.setDefaultTimeout(60000);visitor.setDefaultTimeout(60000);for(const p of [page,visitor]){p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 assert.equal((await visitor.request.get(origin+'/api/admin/backups')).status(),401);await visitor.goto(origin+'/admin/operations/backups');await visitor.waitForURL(/\/admin\/sign-in/);
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const stepNow=()=>Math.floor(Date.now()/30000);let lastStep=stepNow()-2;
 async function nextCode(){const step=Math.max(lastStep+1,stepNow()-1);while(stepNow()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.goto(origin+'/admin/operations');await page.getByRole('navigation',{name:'Operations tabs'}).getByRole('link',{name:'Backup & recovery',exact:true}).click();await page.waitForURL(origin+'/admin/operations/backups');await page.getByRole('heading',{name:'Backup & recovery',exact:true}).waitFor();await page.getByText('No backup evidence yet',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Review eligible backup retry'}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm identity & continue'}).click();const identity=page.getByRole('dialog',{name:'Confirm your identity'});await identity.getByLabel('Password').fill(password);await identity.getByLabel('Authenticator code').fill(await nextCode());await identity.getByRole('button',{name:'Verify identity'}).click();await page.getByText('Local encrypted archive verified.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Inspect backup record'}).click();await page.getByRole('dialog',{name:'Backup record evidence'}).getByText('Encrypted manifest checksum',{exact:true}).waitFor();await page.getByRole('button',{name:'Close details'}).click();
 const row=(await pool.query("SELECT id FROM portfolio.backup_manifests WHERE state='verified'")).rows[0];assert.ok(row);target=await startDevelopmentDatabase({kind:'test',webPort:port});const proof=await verifyIsolatedRestore(row.id,Buffer.from(keys.privateKey),target);assert.equal(proof.passed,true);
 await page.getByRole('link',{name:'Recovery procedure',exact:true}).click();await page.getByRole('heading',{name:'Recovery procedure',exact:true}).waitFor();await page.getByRole('button',{name:'View test evidence'}).click();await page.getByRole('dialog',{name:'Isolated recovery test evidence'}).getByText('passed',{exact:true}).waitFor();await page.getByRole('button',{name:'Close evidence'}).click();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});await page.goto(origin+'/admin/operations/backups');await page.getByText('Local archive verified',{exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'backup width '+width);}
 await mkdir('card-layout-evidence',{recursive:true});await page.screenshot({path:'card-layout-evidence/phase5-backups-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'card-layout-evidence/phase5-backups-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
 console.log('Phase 5 C real owner MFA, protected encrypted backup retry, evidence, isolated recovery and responsive desktop/mobile verified. No real email or production.');
 await owner.close();await guest.close();
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await pool?.end();for(const d of [target,db])if(d){await d.stop();if(path.basename(d.directory).startsWith('test-')&&path.dirname(d.directory)===path.join(root,'.portfolio-dev'))await rm(d.directory,{recursive:true,force:true});}}
