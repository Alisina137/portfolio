import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PublicProjectCard} from '../lib/shared/public-profile';
import {orderedProjects,matchesProject,projectPage,PROJECT_PAGE_SIZE} from '../lib/shared/phase3/discovery';
const p=(id:string,overrides:Partial<PublicProjectCard>={}):PublicProjectCard=>({id,slug:id,title:'نمونه کتاب '+id,summary:'Bilingual portfolio',status:'completed',platforms:['Web'],technologies:['TypeScript'],cover:null,related:{skills:[],projects:[],services:[]},...overrides});
test('published curation filters unknown and duplicate IDs, does not invent a flagship, and appends newly published cards',()=>{
 const projects=[p('a'),p('b'),p('c'),p('d')];
 const result=orderedProjects(projects,{flagshipId:'missing',featuredIds:['c','c','missing'],orderedIds:['d','c','b','missing']});
 assert.equal(result.flagship,undefined);assert.deepEqual(result.featured.map(p=>p.id),['c']);assert.deepEqual(result.remaining.map(p=>p.id),['d','b','a']);
 const explicit=orderedProjects(projects,{flagshipId:'a',featuredIds:['b','a'],orderedIds:['b','c']});
 assert.equal(explicit.flagship?.id,'a');assert.deepEqual(explicit.all.map(p=>p.id),['a','b','c','d']);
});
test('project discovery combines normalized bilingual query, platform, accurate development status and bounded incremental pages',()=>{
 const items=Array.from({length:18},(_,n)=>p(String(n),n===5?{status:'in-development',platforms:['Android']}:{}));
 assert.equal(matchesProject(items[0],{query:'كتاب',platform:'Web',status:'completed'}),true);
 assert.equal(matchesProject(items[0],{query:' typescript ',platform:'',status:''}),true);
 assert.equal(matchesProject(items[5],{query:'typescript',platform:'Android',status:'in-development'}),true);
 assert.equal(matchesProject(items[5],{query:'typescript',platform:'Android',status:'completed'}),false);
 const first=projectPage(items,{query:'',platform:'',status:''},PROJECT_PAGE_SIZE);assert.equal(first.items.length,12);assert.equal(first.next,24);
 const second=projectPage(items,{query:'',platform:'',status:''},first.next!);assert.equal(second.items.length,18);assert.equal(second.next,null);
 const none=projectPage(items,{query:'missing',platform:'',status:''},12);assert.deepEqual(none,{items:[],total:0,next:null});
 const filtered=projectPage(items,{query:'',platform:'Android',status:'in-development'},12);assert.deepEqual(filtered.items.map(p=>p.id),['5']);
});
