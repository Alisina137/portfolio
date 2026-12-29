import assert from 'node:assert/strict';
/** Real native select focus and keyboard semantics, no fake replacement listbox. */
export async function verifyNativeSelectFocus(page,select){
 await select.waitFor({state:'visible'});
 await select.evaluate(el=>el.blur());
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.waitForTimeout(250);
 const state=()=>select.evaluate(el=>{const s=getComputedStyle(el);return {tag:el.tagName,focused:el===document.activeElement,outline:s.outlineStyle,outlineWidth:s.outlineWidth,border:s.borderTopColor,bg:s.backgroundColor,shadow:s.boxShadow,transitions:s.transitionProperty,duration:s.transitionDuration,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}});
 const before=await state();
 assert.equal(before.tag,'SELECT');
 assert.match(before.transitions,/background-color/);assert.match(before.transitions,/box-shadow/);assert.ok(before.duration.split(',').some(v=>parseFloat(v)>0.05));
 // Keyboard focus and the pointer state share the same visible, borderless surface.
 await select.focus();await page.waitForTimeout(260);
 const after=await state();
 assert.equal(after.focused,true);assert.equal(after.outline,'none');assert.equal(after.outlineWidth,'0px');assert.match(after.border,/rgba\(0, 0, 0, 0\)|transparent/);assert.notEqual(after.bg,before.bg);assert.match(after.shadow,/inset/);
 assert.equal(after.width,before.width);assert.equal(after.height,before.height);
 await select.click();await page.keyboard.press('Escape');await page.waitForTimeout(240);const pointer=await state();assert.equal(pointer.focused,true);assert.equal(pointer.outline,'none');assert.match(pointer.border,/rgba\(0, 0, 0, 0\)|transparent/);
 const values=await select.evaluate(el=>Array.from(el.options).filter(o=>!o.disabled).map(o=>o.value));
 if(values.length>1){const initial=await select.inputValue();await select.selectOption(values.find(v=>v!==initial));assert.notEqual(await select.inputValue(),initial);await select.selectOption(initial);}
 await page.emulateMedia({reducedMotion:'reduce'});const reduced=await state();assert.ok(reduced.duration.split(',').every(v=>parseFloat(v)<=0.001));assert.equal(reduced.outline,'none');assert.match(reduced.shadow,/inset/);
 await select.evaluate(el=>el.blur());
 await page.emulateMedia({reducedMotion:'no-preference'});
}
