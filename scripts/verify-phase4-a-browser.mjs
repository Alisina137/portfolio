// Actual owner MFA + private guest booking browser journey, using disposable PostgreSQL and local mail only.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),listener=net.createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});
const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,...db.env},stdio:'inherit'});
let browser,pool;
try{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 const {issueActivation}=await import('../lib/server/auth/private-cli.ts');const {getPool}=await import('../lib/server/db.ts');pool=getPool();
 const {drainCommunications}=await import('../lib/server/phase4/communications.ts');const {communicationStillCurrent}=await import('../lib/server/phase4/consultations.ts');
 const {kabulDate,addDate}=await import('../lib/shared/phase4/consultations.ts');
 const {createOTP}=await import('@better-auth/utils/otp');const {base32}=await import('@better-auth/utils/base32');
 const email='booking-browser-owner@test.invalid',password='Synthetic-portfolio-booking-93!',invitation=await issueActivation(email);
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 const owner=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),visitor=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York',reducedMotion:'reduce'});
 const page=await owner.newPage(),guest=await visitor.newPage(),errors=[];
 for(const p of [page,guest]){p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())})}
 await page.goto(invitation);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.locator('input[name=password]').fill(password);await page.locator('input[name=confirm]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();
 const secret=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(secret));const currentStep=()=>Math.floor(Date.now()/30000);let lastStep=currentStep()-1;
 async function nextCode(){const step=Math.max(lastStep+1,currentStep());while(currentStep()+1<step)await new Promise(r=>setTimeout(r,200));lastStep=step;return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 async function identity(){const challenge=page.getByRole('dialog',{name:'Confirm your identity'});await challenge.getByLabel('Password').fill(password);await challenge.getByLabel('Authenticator code').fill(await nextCode());await challenge.getByRole('button',{name:'Verify identity'}).click()}
 await mkdir('card-layout-evidence',{recursive:true});

 // Reproduce the owner's closed-schedule screenshot and actual current-route contrast.
 async function verifyBookingContrast(link){
  await link.waitFor({state:'visible'});
  assert.equal(await link.getAttribute('aria-current'),'page');
  async function contrast(){
   const ratio=await link.evaluate(el=>{
    const st=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');
    const luminance=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;if(a!==255)throw Error('Unexpected transparent booking CTA color: '+color);return [r,g,b].map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)};
    const fg=luminance(st.color),bg=luminance(st.backgroundColor);return {ratio:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),foreground:st.color,background:st.backgroundColor};
   });
   assert.ok(ratio.ratio>=4.5,JSON.stringify(ratio));
  }
  await contrast();await link.hover();await contrast();await guest.mouse.down();try{await contrast()}finally{await guest.mouse.move(8,Math.max(10,(await guest.viewportSize()).height-8));await guest.mouse.up()}
 }
 for(const locale of ['en','fa']){
  for(const width of [390,1440]){
   await guest.setViewportSize({width,height:900});await guest.goto(origin+'/'+locale+'/book',{waitUntil:'networkidle'});
   const closed=guest.locator('[data-booking-state="closed"]');await closed.waitFor();
   assert.equal(await guest.locator('.booking-mode-switch,.booking-selection,.booking-steps,.booking-week-nav').count(),0);
   assert.equal(await closed.locator('a').getAttribute('href'),'/'+locale+'#contact');
   assert.equal(await guest.locator('.booking-help a').first().getAttribute('href'),'/'+locale+'/book/link');
   for(const theme of ['light','dark']){
    await guest.locator('.theme-select').selectOption(theme);
    await guest.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
    if(width===390){if(await guest.locator('.mobile-menu-button').getAttribute('aria-expanded')!=='true')await guest.locator('.mobile-menu-button').click();}
    const link=guest.locator(width===390?'.mobile-public-nav .booking-header-cta':'.site-nav .booking-header-cta');
    await verifyBookingContrast(link);
    }
   assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await guest.screenshot({path:'card-layout-evidence/phase4-closed-'+locale+'-'+width+'.png',fullPage:true});
  }
 }
 await guest.setViewportSize({width:390,height:844});
 await guest.goto(origin+'/en/book',{waitUntil:'networkidle'});await guest.locator('[data-booking-state="closed"]').waitFor();

 await page.goto(origin+'/admin/consultations/availability',{waitUntil:'networkidle'});await page.getByLabel('Open consultations',{exact:false}).check();
 for(let i=0;i<7;i++)for(const minute of [480,540,600,660]){const cell=page.locator('[data-weekday="'+i+'"] [data-hour="'+minute+'"]');await cell.getByLabel('Online',{exact:true}).check();await cell.getByLabel('In person',{exact:true}).check()}
 await page.getByRole('button',{name:'Review & save'}).click();await page.getByRole('dialog',{name:'Review availability changes'}).getByRole('button',{name:'Confirm identity & continue'}).click();await identity();await page.getByText('Availability saved. Existing reservations remain protected.').waitFor();
 await page.screenshot({path:'card-layout-evidence/phase4-availability-en.png',fullPage:true});
 await guest.getByRole('button',{name:'Check availability again'}).click();await guest.locator('[data-booking-state="open"]').waitFor();await guest.locator('button.slot-tile.available').first().waitFor();assert.equal(await guest.getByRole('button',{name:'Continue',exact:true}).isDisabled(),true);const date=addDate(kabulDate(new Date()),3);await guest.locator('[data-date="'+date+'"]').click();
 assert.equal(await guest.locator('button.slot-tile').count(),4,'Four hourly slots for the configured day');
 assert.equal(await guest.locator('button.slot-tile.available:not(:disabled)').count(),4);
 await guest.locator('button.slot-tile.available').first().click();await guest.getByRole('button',{name:'Continue',exact:true}).click();
 await guest.getByLabel('Full name').fill('Synthetic Booking Visitor');await guest.getByLabel('Email',{exact:false}).fill('booking-browser-guest@test.invalid');await guest.getByLabel('Phone',{exact:false}).fill('+93701234567');await guest.getByLabel('Company / organization (or Individual)').fill('Individual');await guest.getByLabel('Short purpose').fill('Synthetic local appointment');await guest.getByLabel('I acknowledge',{exact:false}).check();
 await guest.getByRole('button',{name:'Send verification email'}).click();await guest.getByRole('heading',{name:'Check your email'}).waitFor();
 assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state='held'")).rows[0].n,0);
 const id=(await pool.query("SELECT id FROM portfolio.consultations WHERE state='unverified'")).rows[0].id;
 async function mail(purpose){for(let i=0;i<30;i++){await drainCommunications({check:communicationStillCurrent,limit:20});const r=(await pool.query('SELECT id,state FROM portfolio.communication_outbox WHERE record_id=$1 AND purpose=$2 ORDER BY created_at DESC LIMIT 1',[id,purpose])).rows[0];if(r?.state==='accepted'){const payload=JSON.parse(await readFile(path.join(db.directory,'mail',r.id+'.json'),'utf8'));const link=payload.text.match(/http[^\s]+\/book\/(?:verify|manage)#[A-Za-z0-9_-]{43}/)?.[0];assert.ok(link);return link}await new Promise(r=>setTimeout(r,300))}throw new Error('Expected local test delivery not accepted')}
 const verification=await mail('booking_verify');await guest.goto(verification,{waitUntil:'networkidle'});await guest.getByRole('button',{name:'Verify request'}).waitFor();assert.equal(new URL(guest.url()).hash,'');assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state='held'")).rows[0].n,0);
 await guest.getByRole('button',{name:'Verify request'}).click();await guest.getByRole('heading',{name:'Pending approval',exact:true}).waitFor();assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state='held'")).rows[0].n,1);
 await guest.screenshot({path:'card-layout-evidence/phase4-booking-pending-mobile.png',fullPage:true});
 await page.goto(origin+'/admin/consultations/requests',{waitUntil:'networkidle'});await page.getByRole('link',{name:'Synthetic Booking Visitor',exact:true}).click();await page.getByRole('heading',{name:'Verified client brief'}).waitFor();
 await page.getByLabel('Private meeting instructions').fill('Private synthetic meeting details');await page.getByLabel('Optional HTTPS meeting or map link').fill('https://example.com/meeting');
 await page.getByRole('button',{name:'Approve consultation'}).click();await page.getByRole('dialog',{name:'Review exact booking action'}).getByRole('button',{name:'Confirm identity & continue'}).click();await identity();await page.getByRole('heading',{name:'Confirmed',exact:true}).waitFor();
 await guest.goto(await mail('booking_status'),{waitUntil:'networkidle'});await guest.getByRole('button',{name:'Open consultation'}).click();await guest.getByRole('heading',{name:'Confirmed',exact:true}).waitFor();await guest.getByText('Private synthetic meeting details',{exact:true}).waitFor();
 await visitor.grantPermissions(['clipboard-read','clipboard-write'],{origin});await guest.getByRole('button',{name:'Copy appointment time'}).click();await guest.getByText('Appointment time copied.',{exact:true}).waitFor();const copied=await guest.evaluate(()=>navigator.clipboard.readText());assert.ok(copied.includes('Kabul'));assert.ok(!copied.includes('Private synthetic meeting details'));await guest.getByRole('button',{name:'Request a new time'}).click();await guest.locator('[data-date="'+date+'"]').click();await guest.locator('button.slot-tile.available').first().click();await guest.getByRole('button',{name:'Submit replacement request'}).click();await guest.getByRole('dialog',{name:'Review this time change'}).getByRole('button',{name:'Confirm action'}).click();await guest.getByRole('heading',{name:'Proposed replacement — original remains confirmed'}).waitFor();
 await page.goto(origin+'/admin/consultations/'+id,{waitUntil:'networkidle'});await page.getByRole('button',{name:'Approve requested time'}).click();await page.getByRole('dialog',{name:'Review exact booking action'}).getByRole('button',{name:'Confirm identity & continue'}).click();await identity();await page.getByText('Consultation updated. Delivery is tracked separately.').waitFor();
 await guest.goto(await mail('booking_status'),{waitUntil:'networkidle'});await guest.getByRole('button',{name:'Open consultation'}).waitFor();assert.equal(new URL(guest.url()).hash,'');assert.equal(await guest.getByText('Private synthetic meeting details',{exact:true}).count(),0);await guest.getByRole('button',{name:'Open consultation'}).click();await guest.getByRole('heading',{name:'Confirmed',exact:true}).waitFor();assert.equal(await guest.getByRole('heading',{name:'Proposed replacement — original remains confirmed'}).count(),0);
 await guest.getByRole('button',{name:'Cancel request / appointment'}).click();await guest.getByRole('dialog',{name:'Cancel this consultation?'}).getByRole('button',{name:'Confirm action'}).click();await guest.getByRole('heading',{name:'Cancelled',exact:true}).waitFor();
 assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.consultation_reservations WHERE state IN ('held','confirmed')")).rows[0].n,0);
 for(const width of [320,390,768,1440]){await guest.setViewportSize({width,height:850});await guest.goto(origin+'/fa/book',{waitUntil:'networkidle'});await guest.getByRole('heading',{name:'درخواست مشاوره',exact:true}).waitFor();assert.equal(await guest.locator('html').getAttribute('dir'),'rtl');assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Dari booking width '+width);await page.setViewportSize({width,height:850});await page.goto(origin+'/admin/consultations/availability',{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Hourly slot planner'}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'owner availability width '+width);}
 await guest.setViewportSize({width:390,height:844});await guest.screenshot({path:'card-layout-evidence/phase4-book-fa-mobile.png',fullPage:true});
 const denied=await guest.request.get(origin+'/api/admin/consultations/'+id);assert.equal(denied.status(),401);
 assert.deepEqual(errors,[]);
 console.log('Phase 4 A actual owner MFA and public browser acceptance: closed availability, exact schedule, local verification mail, private pending hold, approval, alternate atomic swap, cancellation, EN/Dari mobile and anonymous denial passed.');
 await owner.close();await visitor.close();
}finally{await browser?.close();await pool?.end();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true})}
