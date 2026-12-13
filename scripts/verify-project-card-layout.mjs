// Browser-level acceptance for the project-card density redesign.
// Executes against a production Next server with Playwright installed by the workflow.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
const modulePath=process.env.PLAYWRIGHT_MODULE;
if(!modulePath) throw new Error("PLAYWRIGHT_MODULE is required");
const { chromium }=await import(pathToFileURL(modulePath).href);
const url=process.env.CARD_LAYOUT_URL??"http://127.0.0.1:3187";
const folder="card-layout-evidence";
mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true});
const results=[];
try{
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
  for(const width of [320,360,599,699,700,768,1024,1280,1440]){
    await page.setViewportSize({width,height:900});
    await page.goto(url+"/",{waitUntil:"networkidle"});
    await page.locator("#selected-work .project-card").first().waitFor();
    const data=await page.evaluate(()=>{
      const grid=document.querySelector("#selected-work .projects-grid");
      const cards=[...grid.querySelectorAll(".project-card")];
      const rect=element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right}};
      return {
        grid:rect(grid),
        lead:rect(cards[0]),
        support:cards.slice(1).map(rect),
        classes:cards.map(c=>[...c.classList]),
        titles:cards.map(c=>c.querySelector(".project-info h3")?.textContent),
        links:cards.map(c=>({case:c.querySelector("h3 a")?.getAttribute("href"),source:c.querySelector(".project-card-source")?.getAttribute("href")})),
        docWidth:document.documentElement.scrollWidth
      };
    });
    assert.equal(data.classes.length,6,"six featured cases at "+width);
    assert.ok(data.classes[0].includes("project-card--lead"),"lead at "+width);
    assert.ok(data.classes.slice(1).every(c=>c.includes("project-card--compact")),"compact cards at "+width);
    assert.ok(data.links.every(l=>l.case?.startsWith("/projects/")),"case links at "+width);
    assert.ok(data.links.every(l=>l.source?.startsWith("https://github.com/")),"source links at "+width);
    assert.ok(data.support.every(r=>r.width>=100&&r.height>0),"visible compact cards at "+width);
    assert.ok(data.support.every(r=>r.x>=-1&&r.right<=width+1),"no horizontal card overflow at "+width);
    assert.ok(data.lead.x>=-1&&data.lead.right<=width+1,"lead within viewport at "+width);
    if(width>=1051){
      assert.ok(data.lead.width>data.support[0].width*2,"lead has prominent width at "+width);
      assert.ok(Math.abs(data.support[0].y-data.support[1].y)<3 && Math.abs(data.support[0].y-data.support[2].y)<3,"3 supporting columns at "+width);
    }else if(width>=700){
      assert.ok(data.lead.width>data.support[0].width*1.6,"lead spans two columns at "+width);
      assert.ok(Math.abs(data.support[0].y-data.support[1].y)<3,"2 supporting columns at "+width);
    }else{
      assert.ok(data.lead.height>data.support[0].height*1.4,"mobile lead stays distinctive at "+width);
      assert.ok(data.support.every(r=>r.height<340),"compact mobile rows at "+width);
    }
    results.push({width,lead:data.lead,support:data.support[0],documentWidth:data.docWidth});
    if([320,360,768,1280].includes(width)){
      await page.locator("#selected-work").screenshot({path:path.join(folder,"home-work-"+width+".png")});
    }
  }
  for(const width of [360,1280]){
    await page.setViewportSize({width,height:900});
    await page.goto(url+"/projects",{waitUntil:"networkidle"});
    assert.equal(await page.locator(".catalog-grid .project-card").count(),6);
    assert.equal(await page.locator(".catalog-grid .project-card--lead").count(),1);
    assert.equal(await page.locator(".catalog-grid .project-card--compact").count(),5);
    await page.locator(".catalog-grid").screenshot({path:path.join(folder,"catalog-"+width+".png")});
    await page.goto(url+"/projects?q=Futsal",{waitUntil:"networkidle"});
    assert.equal(await page.locator(".catalog-grid .project-card").count(),1);
    assert.equal(await page.locator(".catalog-grid .project-card--lead").count(),0);
    assert.equal(await page.locator(".catalog-grid .project-card--compact").count(),1);
    const link=page.locator(".catalog-grid .project-card h3 a").first();
    assert.match(await link.getAttribute("href"),/\/projects\/futsal/);
  }
  writeFileSync(path.join(folder,"results.json"),JSON.stringify({success:true,results},null,2));
  console.log("Browser layout verified at 9 widths, home + catalog. Mobile rows, featured lead and filtered controls passed.");
}finally{
  await browser.close();
}
