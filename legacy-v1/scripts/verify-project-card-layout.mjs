/** Browser acceptance for the one-page portfolio, desktop and touch-first carousels.
 * Uses the same production build as Render, never staged/mocked content. */
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import path from "node:path";
const modulePath=process.env.PLAYWRIGHT_MODULE;
if(!modulePath)throw new Error("PLAYWRIGHT_MODULE is required");
const {chromium}=await import(pathToFileURL(modulePath).href);
const origin=process.env.CARD_LAYOUT_URL??"http://127.0.0.1:3187";
const folder="card-layout-evidence";mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true});
const results=[];
const anchorIds=["selected-work","expertise","about","proof","contact"];
try{
const page=await browser.newPage({viewport:{width:1280,height:920},deviceScaleFactor:1});
for(const width of [320,360,390,430,599,699,768,1024,1280,1440]){
  await page.setViewportSize({width,height:920});
  await page.goto(origin+"/",{waitUntil:"networkidle"});
  await page.locator("#selected-work .landing-featured .project-card").first().waitFor();
  assert.equal(await page.locator("h1").count(),1,"one meaningful page H1 at "+width);
  for(const anchor of anchorIds)assert.equal(await page.locator("#"+anchor).count(),1,anchor+" present at "+width);
  assert.equal(await page.locator(".landing-featured .project-card--lead").count(),1,"one lead at "+width);
  assert.equal(await page.locator(".landing-project-carousel .project-card--compact").count(),5,"five compact projects at "+width);
  assert.equal(await page.locator(".landing-service-carousel .landing-small-card").count(),6,"six source-backed services at "+width);
  assert.equal(await page.locator(".portfolio-header .desktop-nav a").count(),5,"five clear anchors at "+width);
  assert.equal(await page.locator(".portfolio-mobile-nav a").count(),5,"five mobile anchors at "+width);
  const data=await page.evaluate(()=>{
    const rect=(sel)=>{const e=document.querySelector(sel);const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right};};
    const rail=document.querySelector(".landing-project-carousel .portfolio-rail");
    return {
      viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      lead:rect(".landing-featured .project-card"),
      item:rect(".landing-project-carousel .project-card"),
      horizontalRail:rail.scrollWidth>rail.clientWidth+20,
      links:[...document.querySelectorAll(".landing-featured .project-card h3 a,.landing-project-carousel .project-card h3 a")].map(a=>a.getAttribute("href")),
      headerHeight:document.querySelector(".portfolio-header").getBoundingClientRect().height,
    };
  });
  assert.ok(data.scrollWidth<=width+3,"no document overflow at "+width+" (scrollWidth "+data.scrollWidth+")");
  assert.ok(data.lead.x>=-1 && data.lead.right<=width+1,"featured card inside screen at "+width);
  assert.ok(data.links.length===6&&data.links.every(x=>x?.startsWith("/projects/")),"six working case links at "+width);
  if(width<=650){
    assert.ok(data.horizontalRail,"mobile project rail actually scrolls at "+width);
    assert.ok(data.item.width<width*.9,"mobile cards occupy less than viewport at "+width);
    assert.ok(data.lead.height<500,"featured card compact at "+width);
    assert.ok(data.headerHeight>=90 && data.headerHeight<150,"mobile header compact with visible navigation at "+width);
    assert.ok(await page.locator(".landing-project-carousel .portfolio-carousel-controls").isVisible(),"rail buttons visible at "+width);
  }else{
    assert.ok(data.item.width<width*.5,"desktop/tabled support card appropriately small at "+width);
  }
  if([320,360,390,768,1280].includes(width)){
    await page.locator("#selected-work").screenshot({path:path.join(folder,"work-"+width+".png")});
    if(width<=390)await page.locator("#expertise").screenshot({path:path.join(folder,"expertise-"+width+".png")});
  }
  if(width===360){
    const rail=page.locator(".landing-project-carousel .portfolio-rail");
    const start=await rail.evaluate(e=>e.scrollLeft);
    await page.getByRole("button",{name:/Next more projects/i}).click();
    await page.waitForTimeout(480);
    const end=await rail.evaluate(e=>e.scrollLeft);
    assert.ok(end>start+10,"next button advances carousel");
    await page.locator(".portfolio-mobile-nav a[href='/#contact']").click();
    await page.waitForTimeout(340);
    assert.equal(new URL(page.url()).hash,"#contact","mobile section link works");
    assert.ok(await page.locator("#contact").isVisible(),"contact is on the landing page");
  }
  results.push({width,...data});
}
for(const width of [360,1280]){
  await page.setViewportSize({width,height:900});
  await page.goto(origin+"/projects",{waitUntil:"networkidle"});
  assert.equal(await page.locator(".catalog-grid .project-card").count(),6,"deep catalog retained");
  await page.goto(origin+"/projects?q=Futsal",{waitUntil:"networkidle"});
  assert.equal(await page.locator(".catalog-grid .project-card").count(),1,"filters preserved");
  assert.match(await page.locator(".catalog-grid .project-card h3 a").first().getAttribute("href"),/\/projects\/futsal/);
}
await page.goto(origin+"/projects/maktablink",{waitUntil:"networkidle"});
assert.equal(await page.locator("h1").count(),1,"case study deep link still works");
writeFileSync(path.join(folder,"results.json"),JSON.stringify({success:true,results},null,2));
console.log("Portfolio browser acceptance: 10 widths, no overflow, compact cards, touch carousel, five working section links and deep case/catalog routes passed.");
}finally{await browser.close();}
