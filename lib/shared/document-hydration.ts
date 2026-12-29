// Browser extensions can modify the server HTML before React hydrates. These
// exact markers are third-party attributes, not properties of this application.
// Temporarily quarantine only known 'true' values on the root and explicitly
// registered native controls; restore them once that node has actually hydrated.
// Unknown attributes and our lang/dir/theme/panel/form values remain untouched.
export const documentHydratedEvent='portfolio:document-hydrated';
export const controlHydratedEvent='portfolio:control-hydrated';
export const rootExtensionHydrationScript=String.raw`(()=>{
 const root=document.documentElement;if(!root)return;
 const rootNames=['suppresshydrationwarning','data-qb-installed'],controlName='data-has-listeners',controlSelector=':is(button,input,select,textarea)[data-portfolio-hydration-control]';
 const rootSaved=new Map(),controlSaved=new Map(),hydratedControls=new WeakSet();
 let rootReady=false,active=true;
 function quarantineRoot(){if(rootReady||!active)return;for(const name of rootNames){const val=root.getAttribute(name);if(val==='true'){rootSaved.set(name,val);root.removeAttribute(name)}}}
 function quarantineControl(node){if(!active||!node?.matches?.(controlSelector)||hydratedControls.has(node))return;const val=node.getAttribute(controlName);if(val==='true'){controlSaved.set(node,val);node.removeAttribute(controlName)}}
 function inspect(node){if(!node?.querySelectorAll)return;quarantineControl(node);for(const el of node.querySelectorAll(controlSelector+'['+controlName+'="true"]'))quarantineControl(el)}
 const observer=new MutationObserver(records=>{quarantineRoot();for(const record of records??[]){if(record.type==='attributes'&&record.attributeName===controlName)quarantineControl(record.target);else if(record.type==='childList')for(const node of record.addedNodes)inspect(node)}});
 observer.observe(root,{attributes:true,attributeFilter:[...rootNames,controlName],subtree:true,childList:true});
 quarantineRoot();inspect(root);
 function restoreRoot(){if(rootReady)return;rootReady=true;for(const [name,val] of rootSaved){if(!root.hasAttribute(name))root.setAttribute(name,val)}rootSaved.clear()}
 function restoreControl(node){const val=controlSaved.get(node);controlSaved.delete(node);if(val!==undefined&&!node.hasAttribute(controlName))node.setAttribute(controlName,val)}
 function controlReady(event){const node=event.detail;if(!node?.matches?.(controlSelector))return;hydratedControls.add(node);restoreControl(node)}
 function finish(){if(!active)return;active=false;observer.disconnect();clearTimeout(timer);window.removeEventListener('portfolio:document-hydrated',restoreRoot);window.removeEventListener('portfolio:control-hydrated',controlReady);window.removeEventListener('pagehide',finish);restoreRoot();for(const node of controlSaved.keys())restoreControl(node)}
 const timer=setTimeout(finish,60000);
 window.addEventListener('portfolio:document-hydrated',restoreRoot,{once:true});window.addEventListener('portfolio:control-hydrated',controlReady);window.addEventListener('pagehide',finish,{once:true});
})();`;
