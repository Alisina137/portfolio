import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("primary navigation goes exclusively to five anchors on one landing page",()=>{
 const header=read("components/site-header.tsx");
 const footer=read("components/site-footer.tsx");
 const home=read("app/page.tsx");
 const rtl=read("components/locale-public-pages.tsx");
 const landing=read("components/portfolio-landing.tsx");
 for(const anchor of ["#selected-work","#expertise","#about","#proof","#contact"]){
   assert.match(header,new RegExp('hash: "'+anchor+'"'));
   assert.ok(footer.includes(anchor),"footer "+anchor);
 }
 for(const id of ["selected-work","expertise","about","proof","contact"]){
   assert.ok(landing.includes('id="'+id+'"'),id);
 }
 assert.match(home,/<PortfolioLanding locale="en" \/>/);
 assert.match(rtl,/<PortfolioLanding locale=\{locale\}\/>/);
 for(const route of ['href: "/services"','href: "/projects"','href: "/impact"','href: "/now"','href: "/testimonials"','href: "/repositories"']){
   assert.ok(!header.includes(route),"no duplicate top-level "+route);
 }
 assert.match(landing,/getPublicIdentity\(\)/);
 assert.match(landing,/getPublicAvailability\(\)/);
 assert.match(landing,/qualifications.education.length>0/);
 assert.match(landing,/testimonials.length>0/);
 assert.match(landing,/writing.length>1/);
 assert.match(landing,/getImpactHighlights\(locale,"preview"\)/);
 assert.match(landing,/getNowFocus\(locale\)/);
 assert.match(landing,/getServices\(locale,"full"\)/);
});
test("all multi-item card collections use native scroll-snap rails on mobile",()=>{
 const landing=read("components/portfolio-landing.tsx");
 const rail=read("components/card-carousel.tsx");
 const css=read("styles/portfolio-landing.css");
 assert.ok((landing.match(/<CardCarousel/g)||[]).length>=4);
 assert.match(rail,/scrollTo\(/);
 assert.match(rail,/onScroll=\{sync\}/);
 assert.match(rail,/aria-live="polite"/);
 assert.match(rail,/aria-label=\{label\}/);
 assert.match(css,/scroll-snap-type:x mandatory/);
 assert.match(css,/overflow-x:auto/);
 assert.match(css,/@media\(max-width:650px\)/);
 assert.match(css,/@media\(max-width:380px\)/);
 assert.match(css,/html\[dir="rtl"\]/);
 assert.match(css,/prefers-reduced-motion/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/landing-project-carousel/);
});
