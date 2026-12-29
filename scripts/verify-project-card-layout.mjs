// Foundation empty public state and responsive shell; populated Phase 3 cases are tested separately.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const origin=process.env.CARD_LAYOUT_URL||'http://127.0.0.1:3187';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
const evidence=[];await mkdir('card-layout-evidence',{recursive:true});
try{
 for(const width of [320,390,768,1440])for(const locale of ['en','fa']){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto(`${origin}/${locale}`,{waitUntil:'networkidle'});assert.equal(response.status(),200);
  await page.locator('#about').waitFor();await page.locator('#work').waitFor();assert.equal(await page.locator('#work .project-card').count(),0);
  const measurements=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,dir:document.documentElement.dir,lang:document.documentElement.lang,footerTop:document.querySelector('footer')?.getBoundingClientRect().top,noindex:document.querySelector('meta[name="robots"]')?.content,main:!!document.querySelector('main'),header:!!document.querySelector('header')}));
  assert.equal(measurements.dir,locale==='fa'?'rtl':'ltr');assert.equal(measurements.lang,locale);assert.ok(measurements.scrollWidth<=width+1,JSON.stringify(measurements));assert.ok(measurements.footerTop>=899);assert.match(measurements.noindex,/noindex/);assert.ok(measurements.header&&measurements.main);assert.deepEqual(errors,[]);
  await page.screenshot({path:`card-layout-evidence/foundation-${locale}-${width}.png`,fullPage:true});evidence.push(measurements);
  if(width===390&&locale==='en'){
   await page.getByRole('combobox',{name:'Theme',exact:true}).selectOption('dark');
   assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.reload({waitUntil:'networkidle'});assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.getByRole('button',{name:'Menu',exact:true}).click();await page.locator('.mobile-public-nav').getByRole('link',{name:'About',exact:true}).click();await page.waitForURL(/#about$/);
   await page.getByRole('link',{name:'Dari — دری'}).click();await page.waitForURL(/\/fa#about$/);assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.goto(`${origin}/`,{waitUntil:'networkidle'});assert.ok(page.url().endsWith('/fa'));await page.getByRole('combobox',{name:'پوسته',exact:true}).selectOption('light');assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
   assert.deepEqual(errors,[]);await page.screenshot({path:'card-layout-evidence/theme-fa-light.png',fullPage:true});
  }
  if(width===1440&&locale==='en'){
   const menu=page.locator('.mobile-menu-button');assert.equal(await menu.getAttribute('aria-label'),'Menu');assert.equal(await menu.innerText(),'');await menu.click();
   assert.equal(await menu.getAttribute('aria-expanded'),'true');assert.equal(await menu.getAttribute('aria-label'),'Close');await page.locator('.mobile-public-nav').getByRole('link',{name:'About',exact:true}).waitFor({state:'visible'});for(const label of ['Work','About','Services','Contact','Book a consultation'])assert.ok(await page.locator('.mobile-public-nav').getByRole('link',{name:label,exact:true}).isVisible());await page.locator('.mobile-public-nav').getByRole('link',{name:'About',exact:true}).focus();await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
   const hero=await page.locator('.hero-panel').boundingBox();assert.ok(hero.height<380);const size=await page.locator('.hero-title').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));assert.ok(size<=50);
  }
  await context.close();
 }
 // User requested smooth hover style transitions across shared public/admin controls.
 const motionContext=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference'}),motionPage=await motionContext.newPage();
 async function assertControlMotion(control){
  await control.waitFor({state:'visible'});
  const before=await control.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,trans:getComputedStyle(el).transitionProperty,time:getComputedStyle(el).transitionDuration}));
  assert.match(before.trans,/background-color/);assert.match(before.trans,/box-shadow/);assert.ok(before.time.split(',').some(v=>parseFloat(v)>0.05));
  await control.hover();await motionPage.waitForTimeout(260);
  const after=await control.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,shadow:getComputedStyle(el).boxShadow}));
  assert.notEqual(after.bg,before.bg);assert.notEqual(after.shadow,'none');
  await motionPage.emulateMedia({reducedMotion:'reduce'});
  assert.ok(await control.evaluate(el=>getComputedStyle(el).transitionDuration.split(',').every(v=>parseFloat(v)<=0.001)));
  assert.equal(await control.evaluate(el=>getComputedStyle(el).transform),'none');
  await motionPage.emulateMedia({reducedMotion:'no-preference'});
 }
 await motionPage.goto(origin+'/en',{waitUntil:'networkidle'});await assertControlMotion(motionPage.locator('.booking-header-cta'));
 await motionPage.goto(origin+'/admin/sign-in?reason=required',{waitUntil:'networkidle'});await assertControlMotion(motionPage.getByRole('button',{name:'Continue',exact:true}));
 await motionContext.close();console.log('Shared public/admin hover transitions and reduced-motion fallback verified.');
 // User reported desktop sign-in overflow at a 125% browser zoom. Use the equivalent
 // CSS viewports, not a forced zoom override, and preserve mobile access to every control.
 for(const [width,height] of [[1536,704],[1280,640],[1024,600],[390,844],[320,640]]){
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${origin}/admin/sign-in?reason=required`,{waitUntil:'networkidle'});
  const card=page.locator('.admin-entry-card');await card.getByRole('heading',{name:'Sign in to Portfolio Admin'}).waitFor();
  const m=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,card:document.querySelector('.admin-entry-card').getBoundingClientRect().toJSON(),titleSize:parseFloat(getComputedStyle(document.querySelector('.admin-entry-card h1')).fontSize)}));
  assert.ok(m.scrollWidth<=width+1,JSON.stringify(m));assert.ok(m.card.width<=441,JSON.stringify(m));assert.ok(m.titleSize<=30,JSON.stringify(m));
  if(width>=1024){assert.ok(m.scrollHeight<=height+1,JSON.stringify(m));assert.ok(m.card.bottom<=height,JSON.stringify(m));}
  const pass=card.locator('input[name=password]');const eye=page.getByRole('button',{name:'Show password',exact:true});assert.equal(await eye.innerText(),'');assert.ok(await eye.locator('svg').count());await eye.click();assert.equal(await pass.getAttribute('type'),'text');await page.getByRole('button',{name:'Hide password',exact:true}).click();assert.equal(await pass.getAttribute('type'),'password');
  assert.ok(await page.getByRole('link',{name:'Forgot password?'}).isVisible());assert.ok(await page.getByRole('link',{name:'Account recovery guidance'}).isVisible());
  await page.getByRole('combobox',{name:'Theme',exact:true}).selectOption('dark');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await page.reload({waitUntil:'networkidle'});assert.equal(await page.getByRole('combobox',{name:'Theme',exact:true}).inputValue(),'dark');await page.getByRole('combobox',{name:'Theme',exact:true}).selectOption('system');assert.equal(await page.locator('html').getAttribute('data-theme'),'system');
  assert.deepEqual(errors,[]);evidence.push(m);await page.screenshot({path:`card-layout-evidence/compact-sign-in-${width}x${height}.png`,fullPage:true});await context.close();
 }
}finally{await browser.close();await writeFile('card-layout-evidence/measurements.json',JSON.stringify(evidence,null,2));}
console.log('Foundation responsive browser assertions passed.');
