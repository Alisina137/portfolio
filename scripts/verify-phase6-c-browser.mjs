// P06 C targeted verification: real Chrome + isolated DB/production build, no live traffic.
// Browser metrics are local laboratory samples, explicitly distinguished from field p75/INP.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {blankLayout,blankAppearance,blankSeo} from '../lib/shared/phase2/c.ts';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listener=net.createServer();await new Promise((r,j)=>{listener.once('error',j);listener.listen(0,'127.0.0.1',r)});const port=listener.address().port;await new Promise(r=>listener.close(r));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});Object.assign(process.env,db.env);
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const {getPool,withTransaction}=await import('../lib/server/db.ts');
const {publishProfiles}=await import('../lib/server/public-profile.ts');
const {issueActivation}=await import('../lib/server/auth/private-cli.ts');
const evidence={scope:'isolated local synthetic production-mode build, Chromium CDP; no field data or physical device',viewportProfiles:[],contrast:[],lab:[],capacity:[],cache:{},accessibility:{},targetMisses:[]};
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,stdio:'inherit',env:{...process.env,...db.env}});
let browser;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const percentile=(samples,p)=>{const sorted=samples.slice().sort((a,b)=>a-b);return sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]};
const tnow=()=>performance.now();
function hexLum(v){let h=v.trim().replace(/^#/,'');if(h.length===3)h=[...h].map(c=>c+c).join('');assert.match(h,/^[\da-f]{6}$/i);const x=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return .2126*x[0]+.7152*x[1]+.0722*x[2];}
function contrast(a,b){const x=hexLum(a),y=hexLum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
const pairs=[['ink','bg',4.5],['ink','paper',4.5],['mut','bg',4.5],['mut','paper',4.5],['brand','bg',4.5],['brand','paper',4.5],['brand','tint',4.5],['on','brand',4.5],['ok','okbg',4.5],['warn','warnbg',4.5],['bad','badbg',4.5],['ctl','paper',3],['ctl','bg',3]];
async function checkContrast(page,panel,locale){
 for(const theme of ['light','dark']){
  await page.getByRole('combobox',{name:locale==='fa'?'پوسته':'Theme',exact:true}).selectOption(theme);
  await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
  const values=await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue('--'+k).trim()])),[...new Set(pairs.flatMap(p=>p.slice(0,2)))]);
  for(const [a,b,min] of pairs){const ratio=contrast(values[a],values[b]);evidence.contrast.push({panel,locale,theme,pair:a+'/'+b,ratio:Number(ratio.toFixed(2)),target:min});assert.ok(ratio>=min,`${panel} ${locale} ${theme} ${a}/${b} ${ratio}`)}
 }
}
async function skip(page,id){
 const skip=page.locator('.skip-link');await skip.focus();assert.equal(await skip.evaluate(e=>document.activeElement===e),true);await page.keyboard.press('Enter');
 await page.waitForFunction(id=>document.activeElement?.id===id,id);
 assert.equal(await page.locator('main#'+id).getAttribute('tabindex'),'-1');
}
async function timed(url,options){const start=tnow();const response=await fetch(url,options);const body=response.status===304?'':await response.text();return {status:response.status,ms:Math.round(tnow()-start),body,etag:response.headers.get('etag')};}
function trackTarget(name,value,limit){if(value===null||!Number.isFinite(value))evidence.targetMisses.push({name,status:'not observed',limit});else if(value>limit)evidence.targetMisses.push({name,value,limit});}
await mkdir('card-layout-evidence',{recursive:true});
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await delay(500)}assert.ok(ready);
 const p={displayName:'Synthetic performance profile',professionalTitle:'Fixture engineer',heroIntroduction:'Synthetic test publication',aboutSummary:'Local verification only'};
 await withTransaction(tx=>publishProfiles(tx,{en:p,fa:{...p,displayName:'نمایه آزمایشی',professionalTitle:'مهندس آزمون',heroIntroduction:'معرفی نمونه',aboutSummary:'زندگی‌نامه نمونه'}}));
 // Warm the shared public projection independently of a fresh client cache.
 const warm=await timed(origin+'/api/public/home?locale=en');assert.equal(warm.status,200);assert.ok(warm.etag);
 const unchanged=await timed(origin+'/api/public/home?locale=en',{headers:{'If-None-Match':warm.etag}});assert.equal(unchanged.status,304);assert.equal(unchanged.body,'');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 const errors=[];
 const instrument=async context=>{
  await context.addInitScript(()=>{
   window.__p6cMetrics={lcp:null,layoutShifts:[],events:[]};
   try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__p6cMetrics.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true})}catch{}
   try{new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__p6cMetrics.layoutShifts.push({time:e.startTime,value:e.value})}).observe({type:'layout-shift',buffered:true})}catch{}
   try{new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.interactionId)window.__p6cMetrics.events.push({name:e.name,duration:e.duration})}).observe({type:'event',buffered:true,durationThreshold:16})}catch{}
  });
 };
 function listen(page){page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|uncaught|error boundary/i.test(m.text()))errors.push(m.text())});}
 for(const locale of ['en','fa']){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});await instrument(context);
  const page=await context.newPage();listen(page);const cdp=await context.newCDPSession(page);
  // Document cache cold, server warm. Controlled mobile/3G approximation; not a service cold start.
  await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:1600000/8,uploadThroughput:750000/8,connectionType:'cellular3g'});
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  const response=await page.goto(origin+'/'+locale,{waitUntil:'networkidle',timeout:90000});assert.equal(response.status(),200);
  await page.locator('h1.hero-title').waitFor();await page.evaluate(()=>document.fonts.ready);await delay(500);
  const first=await page.evaluate(()=>{
   const p=window.__p6cMetrics,resources=performance.getEntriesByType('resource');
   let max=0,curr=0,start=-Infinity,last=-Infinity;
   for(const shift of p.layoutShifts){if(shift.time-last>1000||shift.time-start>5000){start=shift.time;curr=0}curr+=shift.value;max=Math.max(max,curr);last=shift.time}
   const js=resources.filter(e=>new URL(e.name).pathname.endsWith('.js'));
   const media=resources.filter(e=>e.initiatorType==='img');
   const fonts=resources.filter(e=>/\.woff2?(?:$|\?)/i.test(e.name));
   const nav=performance.getEntriesByType('navigation')[0];
   return {lcpMs:p.lcp===null?null:Math.round(p.lcp),cls:Number(max.toFixed(4)),jsEncodedBytes:js.reduce((a,e)=>a+e.encodedBodySize,0),mediaEncodedBytes:media.reduce((a,e)=>a+e.encodedBodySize,0),fontEncodedBytes:fonts.reduce((a,e)=>a+e.encodedBodySize,0),totalTransferBytes:(nav?.transferSize??0)+resources.reduce((a,e)=>a+e.transferSize,0),externalFonts:fonts.filter(e=>new URL(e.name).origin!==location.origin).length,resources:resources.length};
  });
  assert.equal(first.externalFonts,0);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const doc=await cdp.send('DOM.getDocument');const node=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'h1.hero-title'});
  const used=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId:node.nodeId})).fonts;
  assert.ok(used.some(f=>f.isCustomFont&&f.glyphCount>0&&(locale==='fa'?/Noto Sans Arabic/i:/Inter/i).test(f.familyName)),`Custom ${locale} typography not rendered`);
  // Observe a genuine interaction; this is a sample of event duration, not field INP.
  await page.getByRole('button',{name:locale==='fa'?'فهرست':'Menu',exact:true}).click();await delay(250);
  const events=await page.evaluate(()=>window.__p6cMetrics.events);
  const eventSampleMs=events.length?Math.max(...events.map(e=>e.duration)):null;
  evidence.lab.push({locale,network:'150ms latency, 1.6 Mbps down, 0.75 Mbps up, CPU 4x',...first,eventSampleMs,customFonts:used.filter(f=>f.isCustomFont).map(f=>({family:f.familyName,glyphs:f.glyphCount}))});
  trackTarget(locale+' local lab LCP sample',first.lcpMs,2500);trackTarget(locale+' CLS laboratory window',first.cls,.1);
  if(eventSampleMs!==null)trackTarget(locale+' sampled interaction duration (not INP)',eventSampleMs,200);
  trackTarget(locale+' initial total compressed JS',first.jsEncodedBytes,300000);trackTarget(locale+' media transfer encoded bytes',first.mediaEncodedBytes,700000);trackTarget(locale+' first home transfer bytes',first.totalTransferBytes,1000000);
  await page.getByRole('button',{name:locale==='fa'?'بستن':'Close',exact:true}).click();await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  await checkContrast(page,'public',locale);
  await skip(page,'content');const ax=await cdp.send('Accessibility.getFullAXTree');assert.ok(ax.nodes.some(n=>!n.ignored&&n.role?.value==='main'));assert.ok(ax.nodes.some(n=>!n.ignored&&n.role?.value==='heading'));
  for(const width of [320,640,768,1440]){await page.setViewportSize({width,height:900});const m=await page.evaluate(()=>({viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,dir:document.documentElement.dir}));assert.ok(m.documentWidth<=width+1);assert.equal(m.dir,locale==='fa'?'rtl':'ltr');evidence.viewportProfiles.push({panel:'public',locale,...m})}
  if(locale==='en'){
   // Previously published content remains as safe stale display during failure/offline.
   const name=await page.locator('h1.hero-title').textContent();
   await context.setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
   await page.getByText(/Offline. Showing the last available published information/).waitFor();
   assert.equal(await page.locator('h1.hero-title').textContent(),name);assert.equal(await page.locator('.public-home .skeleton-layout').count(),0);
   await page.route('**/api/public/home?locale=en',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}));
   await context.setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await page.getByText(/Could not refresh. Showing the last available published information/).waitFor();
   assert.equal(await page.locator('h1.hero-title').textContent(),name);assert.equal(await page.locator('.public-home .skeleton-layout').count(),0);
   await page.unroute('**/api/public/home?locale=en');await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText(/Could not refresh. Showing the last available published information/).waitFor({state:'hidden'});
   evidence.cache.publicOfflineAndStaleRefresh='observed: retained published content, no skeleton or fabricated fresh data';
  }
  await page.screenshot({path:`card-layout-evidence/phase6-lab-${locale}.png`,fullPage:true});await context.close();
 }
 // Real owner setup, MFA, route caching and 3 independent writes competing with 10 guest reads.
 const email='phase6-c-owner@test.invalid',password='Synthetic-Performance-Owner-29!';
 const invite=await issueActivation(email),context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),page=await context.newPage();listen(page);
 await page.goto(invite,{waitUntil:'networkidle'});await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByRole('heading',{name:'Set up your authenticator'}).waitFor();const key=(await page.locator('code').first().textContent()).trim(),otp=createOTP(base32.decode(key));let step=Math.floor(Date.now()/30000)-1;
 async function nextCode(){step=Math.max(step+1,Math.floor(Date.now()/30000));while(Math.floor(Date.now()/30000)+1<step)await delay(200);return otp.hotp(step)}
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify setup'}).click();
 await page.getByRole('heading',{name:'Store your recovery codes'}).waitFor();await page.getByLabel('I have stored my recovery codes securely').check();await page.getByRole('button',{name:'Complete setup'}).click();await page.waitForURL(/\/admin\/sign-in/);
 await page.getByLabel('Email').fill(email);await page.locator('input[name=password]').fill(password);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(/\/admin\/sign-in\/mfa/);
 await page.getByLabel('Authenticator code').fill(await nextCode());await page.getByRole('button',{name:'Verify',exact:true}).click();await page.waitForURL(origin+'/admin');
 await page.getByRole('link',{name:'Review consultations'}).waitFor();
 await skip(page,'admin-content');await checkContrast(page,'admin','en');
 await page.evaluate(()=>{window.__phase6Document='owner-document';window.__phase6WarmSkeleton=0;new MutationObserver(()=>{if(document.querySelector('.dashboard-metrics .skeleton-layout'))window.__phase6WarmSkeleton++}).observe(document.body,{subtree:true,childList:true})});
 const nav=page.locator('.admin-workspace > .admin-sidebar nav');await nav.getByRole('link',{name:'Operations',exact:true}).click();await page.waitForURL(/\/admin\/operations(?:\/health)?$/);await page.getByRole('heading',{name:'System health',exact:true}).waitFor();
 const start=tnow();await nav.getByRole('link',{name:'Dashboard',exact:true}).click();await page.waitForURL(origin+'/admin');await page.getByRole('link',{name:'Review consultations'}).waitFor();const warmMs=Math.round(tnow()-start);
 const observed=await page.evaluate(()=>({sameDocument:window.__phase6Document==='owner-document',skeletonObservations:window.__phase6WarmSkeleton,visibleCounts:document.querySelectorAll('.dashboard-metrics .operations-number').length}));assert.equal(observed.sameDocument,true);assert.equal(observed.skeletonObservations,0);assert.ok(observed.visibleCounts>=3);
 evidence.cache.adminWarm={...observed,routeClickToVisibleMs:warmMs};trackTarget('warm owner navigation local route click to visible',warmMs,200);
 // Protected cache must mask during connectivity loss, including current dashboard.
 await context.setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await page.getByText(/Private information is hidden/).waitFor();assert.equal(await page.locator('.dashboard-metrics').count(),0);
 await context.setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.getByRole('link',{name:'Review consultations'}).waitFor();
 evidence.cache.adminOffline='observed: private view removed while offline, restored after real owner session check';
 // Three distinct draft records, never publish; exact schema/version and owner origin required.
 const plans=[['layout',blankLayout()],['appearance',blankAppearance()],['seo',blankSeo()]];
 const writes=plans.map(async([kind,content])=>{const t=tnow();const r=await page.request.patch(origin+'/api/admin/sections/'+kind,{headers:{origin},data:{version:0,content}});const body=await r.json();assert.equal(r.status(),200,kind);assert.equal(body.data.version,1);return {kind,status:r.status(),ms:Math.round(tnow()-t)}});
 const reads=Array.from({length:10},()=>timed(origin+'/api/public/home?locale=en').then(r=>{assert.equal(r.status,200);const data=JSON.parse(r.body).data;assert.equal(data.profile.displayName,p.displayName);assert.equal(data.sections.appearance,undefined);return {status:r.status,ms:r.ms}}));
 const [writeResults,readResults]=await Promise.all([Promise.all(writes),Promise.all(reads)]);
 const ownerReads=await Promise.all(Array.from({length:10},async()=>{const t=tnow(),r=await page.request.get(origin+'/api/admin/dashboard');assert.equal(r.status(),200);await r.json();return Math.round(tnow()-t)}));
 const readP95=percentile(readResults.map(x=>x.ms),.95),writeP95=percentile(writeResults.map(x=>x.ms),.95),ownerP95=percentile(ownerReads,.95);
 evidence.capacity={guestReads:readResults,ownerDraftWrites:writeResults,ownerSimpleReads:ownerReads,guestReadP95Ms:readP95,ownerReadP95Ms:ownerP95,mutationP95Ms:writeP95};
 trackTarget('warm public read p95',readP95,1000);trackTarget('warm owner read p95',ownerP95,1500);trackTarget('local draft mutation p95 (three concurrent)',writeP95,2000);
 for(const width of [320,640,768,1440]){await page.setViewportSize({width,height:900});const m=await page.evaluate(()=>({viewport:innerWidth,documentWidth:document.documentElement.scrollWidth}));assert.ok(m.documentWidth<=width+1);evidence.viewportProfiles.push({panel:'admin',locale:'en',...m})}
 evidence.accessibility={skipTargets:'public EN/FA and owner actual keyboard focus',landmarks:'Chromium AX tree main and headings',fonts:'real custom glyphs via CSS.getPlatformFontsForNode',contrast:'representative computed shared tokens in both themes',physicalDevice:'not observed',screenReader:'actual assistive software not tested',browserZoom:'640 CSS px equivalent reflow checked, not physical 200% zoom',next:'owner actual device/Safari/Firefox and full accessibility acceptance'};
 assert.deepEqual(errors,[]);await context.close();
 console.log('Phase 6 C observed local Chromium lab, cache/offline, representative contrast and AX, responsive widths, and 10 guest reads + 3 owner writes. Target observations reported without fabricated field metrics:',JSON.stringify(evidence.targetMisses));
}finally{
 await browser?.close();
 child.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);child.once('exit',()=>{clearTimeout(timer);r()})});
 await getPool().end();await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});
 await writeFile('card-layout-evidence/phase6-c-lab.json',JSON.stringify(evidence,null,2));
}
