// Actual owner and guest browser journey on a disposable local PostgreSQL and filesystem mail sink only.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rm,mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listener=net.createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,...db.env},stdio:'inherit'});
let browser;let pool;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
 const {getPool}=await import('../lib/server/db.ts');pool=getPool();
 const {contactCommunicationStillCurrent,applyContactCommunicationOutcome}=await import('../lib/server/phase4/contacts.ts');
 const {drainCommunications}=await import('../lib/server/phase4/communications.ts');
 const {createOTP}=await import('@better-auth/utils/otp');const {base32}=await import('@better-auth/utils/base32');
 const email='phase4-b-owner@test.invalid',password='Synthetic-Message-Owner-73!',invite=await issueActivation(email);
 let ready=false;for(let attempt=0;attempt<80;attempt++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),guest=await browser.newContext({viewport:{width:390,height:844}});const page=await owner.newPage(),publicPage=await guest.newPage(),errors=[];for(const p of [page,publicPage]){p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message));}
 await publicPage.goto(origin+'/en#contact',{waitUntil:'networkidle'});const form=publicPage.locator('.contact-form-panel');await form.getByRole('heading',{name:'Message on WhatsApp'}).waitFor();
 const projectContact=publicPage.locator('.public-service-footer').getByRole('link',{name:'Contact on WhatsApp'});
 assert.equal(new URL(await projectContact.getAttribute('href')).pathname,'/93775668812');
 await guest.route('https://wa.me/**',route=>route.fulfill({status:200,contentType:'text/plain',body:'Synthetic WhatsApp destination'}));
 assert.equal(await form.getByLabel('Email address').count(),0);
 await form.getByRole('button',{name:'Open WhatsApp'}).click();await publicPage.waitForFunction(()=>document.activeElement?.getAttribute('name')==='name');
 await form.getByLabel('Your name').fill('Synthetic contact sender');await form.getByLabel('Subject').fill('Synthetic contact browser question');await form.getByLabel('Message',{exact:false}).fill('A private synthetic message for automated browser verification.');
 const whatsappPage=guest.waitForEvent('page');await form.getByRole('button',{name:'Open WhatsApp'}).click();const whatsapp=await whatsappPage;await whatsapp.waitForLoadState();assert.equal(new URL(whatsapp.url()).pathname,'/93775668812');assert.match(new URL(whatsapp.url()).searchParams.get('text'),/Synthetic contact sender/);await whatsapp.close();
 await publicPage.goto(origin+'/en/contact',{waitUntil:'networkidle'});await form.getByRole('heading',{name:'Send a message'}).waitFor();
 await form.getByRole('button',{name:'Send message'}).click();await publicPage.waitForFunction(()=>document.activeElement?.getAttribute('name')==='name');
 await form.getByLabel('Your name').fill('Synthetic contact sender');await form.getByLabel('Email address').fill('browser-message@test.invalid');await form.getByLabel('Subject').fill('Synthetic contact browser question');await form.getByLabel('Message',{exact:false}).fill('A private synthetic message for automated browser verification.');
 await form.getByRole('button',{name:'Send message'}).click();await form.getByRole('heading',{name:'Local test verification queued'}).waitFor();
 const out=(await pool.query("SELECT id,record_id FROM portfolio.communication_outbox WHERE purpose='contact_verify'")).rows[0];assert.equal((await pool.query('SELECT verified_at FROM portfolio.contact_submissions WHERE id=$1',[out.record_id])).rows[0].verified_at,null);
 assert.equal((await publicPage.request.get(origin+'/api/admin/messages/'+out.record_id)).status(),401);
 await drainCommunications({check:contactCommunicationStillCurrent,hook:applyContactCommunicationOutcome});
 const mail=JSON.parse(await readFile(path.join(db.env.PORTFOLIO_MAIL_SINK_DIRECTORY,out.id+'.json'),'utf8'));assert.equal(mail.mode,'local');assert.equal(mail.recipient,'browser-message@test.invalid');
 const link=mail.text.match(/https?:\/\/[^\s]+/)[0];
 await publicPage.goto(link,{waitUntil:'networkidle'});await publicPage.getByRole('heading',{name:'Verify your message'}).waitFor();assert.ok(!publicPage.url().includes('#'));assert.equal((await pool.query('SELECT verified_at FROM portfolio.contact_submissions WHERE id=$1',[out.record_id])).rows[0].verified_at,null);
 await publicPage.getByRole('button',{name:'Verify message',exact:true}).click();await publicPage.getByRole('heading',{name:'Message received',exact:true}).waitFor();
 assert.equal((await pool.query('SELECT state FROM portfolio.contact_submissions WHERE id=$1',[out.record_id])).rows[0].state,'unread');
 await mkdir('card-layout-evidence',{recursive:true});await publicPage.screenshot({path:'card-layout-evidence/phase4-contact-receipt.png',fullPage:true});
 await page.goto(invite);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.locator('input[name=password]').fill(password);await page.locator('input[name=confirm]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const step=()=>Math.floor(Date.now()/30000);let last=step()-2;
 async function nextCode(){const next=Math.max(last+1,step());while(step()+1<next)await new Promise(r=>setTimeout(r,200));last=next;return otp.hotp(next)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.goto(origin+'/admin/messages',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Messages',exact:true}).waitFor();await page.getByLabel('Search messages').fill('Synthetic contact browser question');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('link',{name:'Synthetic contact browser question'}).click();await page.waitForURL(/\/admin\/messages\/[0-9a-f-]{36}$/);
 await page.getByText('Message marked read.').waitFor();await page.getByLabel('Reply subject').fill('Reviewed browser reply');await page.getByLabel('Reply body').fill('Synthetic owner reply; local verification only.');
 await page.getByRole('button',{name:'Save reply draft',exact:true}).click();await page.getByText('Reply draft saved privately.').waitFor();
 await page.getByRole('button',{name:'Review reply',exact:true}).click();const review=page.getByRole('dialog',{name:'Review and send reply'});await review.getByText('browser-message@test.invalid',{exact:true}).waitFor();await review.getByLabel('I reviewed this exact recipient, subject and message.').check();await review.getByRole('button',{name:'Send reply',exact:true}).click();
 const challenge=page.getByRole('dialog',{name:'Confirm your identity'});await challenge.getByLabel('Password').fill(password);await challenge.getByLabel('Authenticator code').fill(await nextCode());await challenge.getByRole('button',{name:'Verify identity'}).click();await page.getByText('Reviewed reply queued. This is not provider acceptance or inbox delivery.').waitFor();
 await drainCommunications({check:contactCommunicationStillCurrent,hook:applyContactCommunicationOutcome});await page.getByRole('button',{name:'Refresh status'}).click();await page.getByText('Provider accepted (not delivery)',{exact:true}).waitFor();
 const result=(await (await page.request.get(origin+'/api/admin/messages/'+out.record_id)).json()).data;assert.equal(result.state,'replied');assert.ok(result.closedAt);
 await page.getByRole('button',{name:'Archive',exact:true}).click();await page.getByRole('dialog',{name:'Archive conversation'}).getByRole('button',{name:'Confirm archive'}).click();await page.getByText('Conversation archived. Retention continues.').waitFor();await page.getByRole('button',{name:'Restore conversation',exact:true}).click();await page.getByRole('dialog',{name:'Restore conversation'}).getByRole('button',{name:'Confirm restore'}).click();await page.getByText('Conversation restored. Retention clock unchanged.').waitFor();
 const restored=(await (await page.request.get(origin+'/api/admin/messages/'+out.record_id)).json()).data;assert.equal(restored.closedAt,result.closedAt);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'message width '+width)}
 await page.screenshot({path:'card-layout-evidence/phase4-owner-message.png',fullPage:true});await page.getByRole('button',{name:/Back to messages/}).click();await page.waitForURL(origin+'/admin/messages');assert.equal(await page.getByLabel('Search messages').inputValue(),'Synthetic contact browser question');
 await publicPage.goto(origin+'/fa/contact',{waitUntil:'networkidle'});await publicPage.getByRole('heading',{name:'ارسال پیام'}).waitFor();assert.equal(await publicPage.locator('html').getAttribute('dir'),'rtl');assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(errors,[]);await owner.close();await guest.close();
 console.log('Phase 4 B actual guest verification, local mail sink, authenticated inbox, exact MFA-reviewed reply, accepted status, archive/restore and EN/FA browser journey passed.');
}finally{await browser?.close();await pool?.end();child.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);child.once('exit',()=>{clearTimeout(timer);r()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})}
