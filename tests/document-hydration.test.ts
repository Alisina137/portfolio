import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {controlHydratedEvent,documentHydratedEvent,rootExtensionHydrationScript} from '../lib/shared/document-hydration';
function fixture(initial:Record<string,string>){
 const attrs=new Map(Object.entries(initial)),listeners=new Map<string,(event?:unknown)=>void>();let observed:MutationObserverInit|undefined,mutation:((records?:unknown[])=>void)|undefined,active=false,timeout:(()=>void)|undefined;
 const makeNode=(values:Map<string,string>,registered=false)=>({getAttribute:(k:string)=>values.get(k)??null,setAttribute:(k:string,v:string)=>values.set(k,v),removeAttribute:(k:string)=>values.delete(k),hasAttribute:(k:string)=>values.has(k),matches:()=>registered,querySelectorAll:()=>[]});
 const root=makeNode(attrs);
 class Observer{constructor(handler:(records?:unknown[])=>void){mutation=handler}observe(node:unknown,options:MutationObserverInit){assert.equal(node,root);observed=options;active=true}disconnect(){active=false}}
 vm.runInNewContext(rootExtensionHydrationScript,{document:{documentElement:root},window:{addEventListener:(k:string,f:(event?:unknown)=>void)=>listeners.set(k,f),removeEventListener:(k:string)=>listeners.delete(k)},MutationObserver:Observer,Map,WeakSet,setTimeout:(f:()=>void)=>{timeout=f;return 1},clearTimeout:()=>{timeout=undefined}});
 function mutateControl(control:ReturnType<typeof makeNode>){if(active)mutation?.([{type:'attributes',attributeName:'data-has-listeners',target:control}]);}
 return {attrs,observed,makeNode,mutateControl,change:(key:string,value:string)=>{root.setAttribute(key,value);if(active&&observed?.attributeFilter?.includes(key))mutation?.();},event:(name:string,detail?:unknown)=>listeners.get(name)?.({detail}),expire:()=>timeout?.(),active:()=>active};
}
test('quarantines exactly the two observed root markers only until React is hydrated',()=>{
 const f=fixture({lang:'fa',dir:'rtl','data-theme':'dark','data-panel':'public','data-qb-installed':'true',suppresshydrationwarning:'true','data-other-extension':'true'});
 assert.deepEqual([...f.observed!.attributeFilter!],['suppresshydrationwarning','data-qb-installed','data-has-listeners']);assert.equal(f.attrs.has('data-qb-installed'),false);assert.equal(f.attrs.has('suppresshydrationwarning'),false);
 assert.equal(f.attrs.get('data-other-extension'),'true');assert.equal(f.attrs.get('lang'),'fa');assert.equal(f.attrs.get('dir'),'rtl');assert.equal(f.attrs.get('data-theme'),'dark');assert.equal(f.attrs.get('data-panel'),'public');
 f.change('data-qb-installed','true');assert.equal(f.attrs.has('data-qb-installed'),false);
 f.event(documentHydratedEvent);assert.equal(f.attrs.get('data-qb-installed'),'true');assert.equal(f.attrs.get('suppresshydrationwarning'),'true');
 f.change('data-qb-installed','true');assert.equal(f.attrs.get('data-qb-installed'),'true');
 f.event('pagehide');assert.equal(f.active(),false);
});
test('leaves other values intact, restores owned marker on timeout or pagehide without overwriting newer value',()=>{
 const f=fixture({'data-qb-installed':'false',suppresshydrationwarning:'true','data-panel':'admin'});
 assert.equal(f.attrs.get('data-qb-installed'),'false');f.change('suppresshydrationwarning','changed-by-extension');f.expire();assert.equal(f.active(),false);assert.equal(f.attrs.get('suppresshydrationwarning'),'changed-by-extension');assert.equal(f.attrs.get('data-panel'),'admin');
 const g=fixture({'data-qb-installed':'true'});g.event('pagehide');assert.equal(g.active(),false);assert.equal(g.attrs.get('data-qb-installed'),'true');
});
test('only registered controls with the exact extension marker are quarantined through their own React commit',()=>{
 const f=fixture({}),known=f.makeNode(new Map([['data-has-listeners','true'],['value','dark'],['data-other-extension','true']]),true),unknown=f.makeNode(new Map([['data-has-listeners','true']]),false);
 f.mutateControl(known);assert.equal(known.hasAttribute('data-has-listeners'),false);assert.equal(known.getAttribute('value'),'dark');assert.equal(known.getAttribute('data-other-extension'),'true');
 f.mutateControl(unknown);assert.equal(unknown.getAttribute('data-has-listeners'),'true');
 f.event(documentHydratedEvent);assert.equal(known.hasAttribute('data-has-listeners'),false);
 f.event(controlHydratedEvent,known);assert.equal(known.getAttribute('data-has-listeners'),'true');f.mutateControl(known);assert.equal(known.getAttribute('data-has-listeners'),'true');
 f.expire();assert.equal(f.active(),false);
});
