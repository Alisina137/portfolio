// The retained CI workflow checks actual rebuilt Phase 1 layouts; P3 adds real project-card assertions.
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
  await page.locator('#about').waitFor();
  const measurements=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,dir:document.documentElement.dir,lang:document.documentElement.lang,footerTop:document.querySelector('footer')?.getBoundingClientRect().top,noindex:document.querySelector('meta[name="robots"]')?.content,main:!!document.querySelector('main'),header:!!document.querySelector('header')}));
  assert.equal(measurements.dir,locale==='fa'?'rtl':'ltr');assert.equal(measurements.lang,locale);assert.ok(measurements.scrollWidth<=width+1,JSON.stringify(measurements));assert.ok(measurements.footerTop>=899);assert.match(measurements.noindex,/noindex/);assert.ok(measurements.header&&measurements.main);assert.deepEqual(errors,[]);
  await page.screenshot({path:`card-layout-evidence/foundation-${locale}-${width}.png`,fullPage:true});evidence.push(measurements);
  if(width===390&&locale==='en'){
   await page.getByRole('button',{name:'Theme',exact:true}).click();await page.getByRole('button',{name:'Dark',exact:true}).click();
   assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.reload({waitUntil:'networkidle'});assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.getByRole('button',{name:'Menu',exact:true}).click();await page.locator('.mobile-public-nav').getByRole('link',{name:'About',exact:true}).click();await page.waitForURL(/#about$/);
   await page.getByRole('link',{name:'Dari — دری'}).click();await page.waitForURL(/\/fa#about$/);assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.goto(`${origin}/`,{waitUntil:'networkidle'});assert.ok(page.url().endsWith('/fa'));await page.getByRole('button',{name:'پوسته',exact:true}).click();await page.getByRole('button',{name:'روشن',exact:true}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
   assert.deepEqual(errors,[]);await page.screenshot({path:'card-layout-evidence/theme-fa-light.png',fullPage:true});
  }
  await context.close();
 }
}finally{await browser.close();await writeFile('card-layout-evidence/measurements.json',JSON.stringify(evidence,null,2));}
console.log('Foundation responsive browser assertions passed.');
