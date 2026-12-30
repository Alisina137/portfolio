// Actual local Next development hydration diagnostics (the mode in the screenshot).
// The ordinary production preview cannot prove a dev-only console diagnostic isn't masked.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {startDevelopmentDatabase} from './dev-db.mjs';
import {verifyNativeSelectFocus} from './ui-focus-checks.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),listener=net.createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)});const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const db=await startDevelopmentDatabase({kind:'test',webPort:port});
const origin=db.env.PORTFOLIO_APP_ORIGIN;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'dev','--hostname','127.0.0.1','--port',String(port)],{cwd:root,stdio:'inherit',env:{...process.env,...db.env,NEXT_TELEMETRY_DISABLED:'1'}});
const diagnostic=/hydration|hydrated|server rendered html|server-rendered html|didn.t match|Detected .scroll-behavior/i;
let browser;
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(origin+'/api/health',{signal:AbortSignal.timeout(5000)})).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500));}assert.ok(ready,'Isolated Next dev never became ready');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 await mkdir('card-layout-evidence',{recursive:true});
 async function contextFor({known=false,unknown=false,width=390}={}){
  const context=await browser.newContext({viewport:{width,height:860},reducedMotion:'no-preference'});
  await context.addInitScript(({known,unknown})=>{
   const probe={injected:false,controlInjected:false,controlReady:[],honeypotInjected:false,honeypotReady:[],ready:false,rootMarkers:[],unknownAtReady:null};
   window.__phase5HydrationProbe=probe;
   window.addEventListener('portfolio:document-hydrated',()=>{if(probe.ready)return;probe.ready=true;const root=document.documentElement;probe.rootMarkers=['suppresshydrationwarning','data-qb-installed'].map(k=>root.getAttribute(k));probe.unknownAtReady=root.getAttribute('data-test-unknown-mismatch')});
   window.addEventListener('portfolio:control-hydrated',event=>{if(event.detail?.matches?.('.theme-select'))probe.controlReady.push(event.detail.getAttribute('data-has-listeners'));if(event.detail?.matches?.('.contact-honeypot input[name="website"]'))probe.honeypotReady.push({marker:event.detail.getAttribute('data-has-listeners'),injected:probe.honeypotInjected})});
   // An extension may mark both a streaming fallback and the final SSR shell.
   // Mark the theme control and the exact contact honeypot once, like the reported extension.
   const marked=new WeakSet();
   function injectControls(){for(const node of document.querySelectorAll('.theme-select,.contact-honeypot input[name="website"]')){if(marked.has(node))continue;marked.add(node);node.setAttribute('data-has-listeners','true');if(node.matches('.theme-select'))probe.controlInjected=true;else probe.honeypotInjected=true}}
   if(known){injectControls();const controlObserver=new MutationObserver(injectControls);controlObserver.observe(document,{childList:true,subtree:true});window.addEventListener('pagehide',()=>controlObserver.disconnect(),{once:true})}
   function inject(){const root=document.documentElement;if(!root)return false;if(known){root.setAttribute('suppresshydrationwarning','true');root.setAttribute('data-qb-installed','true')}if(unknown)root.setAttribute('data-test-unknown-mismatch','visible');probe.injected=true;return true;}
   if(!inject()){const observer=new MutationObserver(()=>{if(inject())observer.disconnect()});observer.observe(document,{childList:true,subtree:true})}
  },{known,unknown});
  const page=await context.newPage(),hydration=[],uncaught=[];
  page.setDefaultTimeout(90000);
  page.on('console',m=>{if((m.type()==='warning'||m.type()==='error')&&diagnostic.test(m.text()))hydration.push(m.text())});
  page.on('pageerror',e=>uncaught.push(e.message));
  return {context,page,hydration,uncaught};
 }
 for(const locale of ['en','fa']){
  const {context,page,hydration,uncaught}=await contextFor({known:true,width:locale==='en'?1440:390});
  await page.goto(origin+'/'+locale,{waitUntil:'domcontentloaded',timeout:90000});await page.locator('section#work.work-section').waitFor({state:'visible'});
  await page.waitForFunction(()=>window.__phase5HydrationProbe.ready);
  const probe=await page.evaluate(()=>window.__phase5HydrationProbe);
  assert.ok(probe.injected);assert.deepEqual(probe.rootMarkers,[null,null]);
  await page.waitForFunction(()=>document.documentElement.getAttribute('data-qb-installed')==='true'&&document.documentElement.getAttribute('suppresshydrationwarning')==='true');
  const html=page.locator('html');assert.equal(await html.getAttribute('lang'),locale);assert.equal(await html.getAttribute('dir'),locale==='fa'?'rtl':'ltr');assert.equal(await html.getAttribute('data-panel'),'public');assert.equal(await html.getAttribute('data-scroll-behavior'),'smooth');
  const theme=page.getByRole('combobox',{name:locale==='fa'?'پوسته':'Theme',exact:true});await page.waitForFunction(()=>window.__phase5HydrationProbe.controlReady.length>0);assert.ok(await page.evaluate(()=>window.__phase5HydrationProbe.controlInjected));assert.equal(await page.evaluate(()=>window.__phase5HydrationProbe.controlReady[0]),null);await page.waitForFunction(()=>document.querySelector('.theme-select')?.getAttribute('data-has-listeners')==='true');await verifyNativeSelectFocus(page,theme);
  // The hidden anti-spam field must hydrate without the extension attribute, then receive it back.
  await page.locator('.contact-honeypot input[name="website"]').waitFor({state:'attached'});
  await page.waitForFunction(()=>window.__phase5HydrationProbe.honeypotReady.length>0);
  assert.deepEqual(await page.evaluate(()=>window.__phase5HydrationProbe.honeypotReady[0]),{marker:null,injected:true});
  await page.waitForFunction(()=>document.querySelector('.contact-honeypot input[name="website"]')?.getAttribute('data-has-listeners')==='true');
  assert.equal(await page.locator('.contact-honeypot input[name="website"]').inputValue(),'');
  await theme.selectOption('dark');assert.equal(await html.getAttribute('data-theme'),'dark');
  assert.ok(await page.locator('.theme-control [data-icon=moon]').count());
  const menu=page.locator('.mobile-menu-button');assert.ok(await menu.locator('[data-icon=menu]').count());await menu.click();assert.ok(await menu.locator('[data-icon=close]').count());
  const nav=page.locator('.mobile-public-nav');assert.deepEqual(await nav.locator('.public-nav-link [data-icon]').evaluateAll(els=>els.map(el=>el.getAttribute('data-icon'))),['projects','profile','services','contact']);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'card-layout-evidence/phase5-ui-'+locale+'.png',fullPage:true});await page.locator('.mobile-public-nav a[href$="/book"]').click();await page.waitForURL(new RegExp('/'+locale+'/book$'));await page.waitForTimeout(400);assert.deepEqual(hydration,[]);assert.deepEqual(uncaught,[]);await context.close();
 }
 {
  const {context,page,hydration,uncaught}=await contextFor({known:false});await page.goto(origin+'/en/privacy/request',{waitUntil:'domcontentloaded',timeout:90000});await page.waitForFunction(()=>window.__phase5HydrationProbe.ready);
  const select=page.getByRole('combobox',{name:'Request type'});await verifyNativeSelectFocus(page,select);assert.equal(await page.locator('html').getAttribute('data-qb-installed'),null);
  await page.goto(origin+'/admin/sign-in',{waitUntil:'domcontentloaded',timeout:90000});await page.waitForFunction(()=>window.__phase5HydrationProbe.ready);assert.equal(await page.locator('html').getAttribute('data-panel'),'admin');await verifyNativeSelectFocus(page,page.getByRole('combobox',{name:'Theme',exact:true}));assert.deepEqual(hydration,[]);assert.deepEqual(uncaught,[]);await context.close();
 }
 {
  const {context,page,hydration,uncaught}=await contextFor({known:true,width:1440});await page.goto(origin+'/admin/sign-in',{waitUntil:'domcontentloaded',timeout:90000});await page.waitForFunction(()=>window.__phase5HydrationProbe.ready);assert.deepEqual(await page.evaluate(()=>window.__phase5HydrationProbe.rootMarkers),[null,null]);await page.waitForFunction(()=>document.documentElement.getAttribute('data-qb-installed')==='true'&&window.__phase5HydrationProbe.controlReady.length>0);assert.equal(await page.evaluate(()=>window.__phase5HydrationProbe.controlReady[0]),null);assert.equal(await page.getByRole('combobox',{name:'Theme',exact:true}).getAttribute('data-has-listeners'),'true');await verifyNativeSelectFocus(page,page.getByRole('combobox',{name:'Theme',exact:true}));assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.deepEqual(hydration,[]);assert.deepEqual(uncaught,[]);await context.close();
 }
 // Negative control: if root-wide suppression had accidentally been introduced,
 // an unrelated injected root attribute would no longer produce the genuine warning.
 {
  const {context,page,hydration}=await contextFor({unknown:true,width:1440});await page.goto(origin+'/fa',{waitUntil:'domcontentloaded',timeout:90000});await page.waitForFunction(()=>window.__phase5HydrationProbe.ready);
  assert.equal(await page.evaluate(()=>window.__phase5HydrationProbe.unknownAtReady),'visible');
  for(let i=0;i<30&&!hydration.length;i++)await page.waitForTimeout(200);
  assert.ok(hydration.some(message=>diagnostic.test(message)),'Unknown root attribute must still produce a real development hydration diagnostic');
  await context.close();
 }
 console.log('Phase 5 UI: EN/Dari and admin development hydration, known root marker restoration, unrelated mismatch still diagnosed, real native select focus/motion and shared semantic icons passed.');
}finally{await browser?.close();child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(resolve,5000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});}
