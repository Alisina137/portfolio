import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {activationSchema,activationScope,analyticsEventForPath,consentInputSchema,eventSchema,reportFiltersSchema} from '../lib/shared/phase5/analytics';
test('P05 A strict consent/event scopes reject private routes, arbitrary properties and invalid dates',()=>{
 const binding={revision:randomUUID(),version:3},nonce=randomUUID();
 assert.ok(consentInputSchema.safeParse({choice:'allow',binding}).success);
 assert.equal(consentInputSchema.safeParse({choice:'allow',binding,visitor:'never'}).success,false);
 assert.equal(consentInputSchema.safeParse({choice:'allow'}).success,false);
 assert.equal(consentInputSchema.safeParse({choice:'withdraw',email:'private@test.invalid'}).success,false);
 for(const p of ['/admin','/en/book','/fa/book/verify','/en/contact/verify','/fa/privacy/request','/en/projects/invalid/extra','/en?email=secret','/en/preview','/en/projects/<script>'])assert.equal(analyticsEventForPath(p),null,p);
 assert.deepEqual(analyticsEventForPath('/fa'),{surface:'home',metric:'page_view',locale:'fa'});
 assert.deepEqual(analyticsEventForPath('/en/projects/valid-case'),{surface:'project',metric:'page_view',locale:'en',slug:'valid-case'});
 assert.ok(eventSchema.safeParse({surface:'home',metric:'page_view',locale:'en',nonce}).success);
 for(const invalid of [{ip:'1.2.3.4'},{referrer:'private'},{url:'/admin'},{metric:'conversion'},{locale:'xx'},{nonce:'replay'},{slug:'secret'}])assert.equal(eventSchema.safeParse({surface:'home',metric:'page_view',locale:'en',nonce,...invalid}).success,false);
 for(const range of [{from:'2026-02-30',to:'2026-03-03'},{from:'2026-03-03',to:'2026-03-02'},{from:'2024-01-01',to:'2026-01-01'}])assert.equal(reportFiltersSchema.safeParse(range).success,false);
 assert.equal(activationScope({action:'enable',version:3,policyRevision:binding.revision}),'analytics.enable:3:'+binding.revision);
 assert.equal(activationSchema.safeParse({action:'enable',version:3,policyRevision:binding.revision,proof:'a'.repeat(43),reviewed:false}).success,false);
});
