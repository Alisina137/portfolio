import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {getPool,withTransaction} from '../lib/server/db';
import {getRuntimeDatabaseURL} from '../lib/server/config';
import {hostedDevURL,HOSTED_DEV} from '../lib/shared/hosted-dev.mjs';
import {refreshHealth,dashboard,persistHealth,alerts,transitionAlert,auditHistory} from '../lib/server/operations/service';
import {alertFilterSchema,auditFilterSchema} from '../lib/shared/operations';
import {GET as dashboardGET} from '../app/api/admin/dashboard/route';
import {GET as operationsGET,POST as operationsPOST} from '../app/api/admin/operations/[...path]/route';
import {AppError} from '../lib/server/http';
const filters=alertFilterSchema.parse({category:'integration'}),auditFilters=auditFilterSchema.parse({});
const code=(value:string)=>(e:unknown)=>e instanceof AppError&&e.code===value;
after(async()=>getPool().end());
test('exact hosted development target guard; alternate endpoint, role, insecure TLS, production/test and unapproved env denied without connection',()=>{
 const env={PORTFOLIO_RUNTIME_ENV:'development',PORTFOLIO_HOSTED_DEV_APPROVED:'true',PORTFOLIO_RELEASE_APPROVED:'false'};
 const url='postgresql://portfolio_runtime:synthetic-test@'+HOSTED_DEV.host+':5432/portfolio_dev?sslmode=verify-full';
 assert.equal(hostedDevURL(url,'portfolio_runtime',env),url);
 for(const altered of [url.replace(HOSTED_DEV.host,'production.invalid'),url.replace('portfolio_dev?','neondb?'),url.replace('verify-full','require'),url+'&options=unsafe',url.replace('portfolio_runtime','portfolio_migrator'),url.replace(':5432',':5433')])assert.throws(()=>hostedDevURL(altered,'portfolio_runtime',env));
 for(const override of [{PORTFOLIO_RUNTIME_ENV:'test'},{PORTFOLIO_RUNTIME_ENV:'production'},{PORTFOLIO_HOSTED_DEV_APPROVED:'false'},{PORTFOLIO_RELEASE_APPROVED:'true'}])assert.throws(()=>hostedDevURL(url,'portfolio_runtime',{...env,...override}));
 const original={...process.env};try{Object.assign(process.env,env,{PORTFOLIO_DATABASE_URL:url});assert.equal(getRuntimeDatabaseURL(),url);process.env.PORTFOLIO_DATABASE_URL=url.replace(HOSTED_DEV.host,'unrelated.invalid');assert.throws(()=>getRuntimeDatabaseURL(),AppError)}finally{for(const key of Object.keys(process.env))if(!(key in original))delete process.env[key];Object.assign(process.env,original)}
});
test('actual observed local provider status, genuine draft count, safe deduplicated alert lifecycle and immutable activity',async()=>{
 const result=await refreshHealth(true);assert.equal(result.observations.find(x=>x.provider==='database')?.state,'healthy');
 assert.equal(result.observations.find(x=>x.provider==='email')?.state,'local_only');
 assert.equal(result.observations.find(x=>x.provider==='local_ai')?.state,'disabled');
 const stats=await dashboard();const expected=(await getPool().query("SELECT count(*)::int n FROM portfolio.editorial_records WHERE state<>'archived' AND draft_revision_id IS NOT NULL AND draft_revision_id IS DISTINCT FROM published_revision_id")).rows[0].n;assert.equal(stats.drafts?.total,expected);
 // Inject observed test-only safe evidence (no external outage simulated) to exercise durable state.
 await persistHealth([{provider:'media',state:'unavailable',code:'media_access_failed'}]);
 const first=(await alerts(filters)).items.find(a=>a.provider==='media'&&a.state!=='resolved');assert.ok(first);assert.equal(first.canResolve,false);
 await persistHealth([{provider:'media',state:'unavailable',code:'media_access_failed'}]);
 const duplicate=(await alerts(filters)).items.filter(a=>a.provider==='media'&&a.state!=='resolved');assert.equal(duplicate.length,1);
 const acknowledged=await withTransaction(tx=>transitionAlert(tx,first.id,duplicate[0].version,'acknowledge'));assert.equal(acknowledged.state,'acknowledged');assert.equal(acknowledged.canResolve,false);
 await assert.rejects(withTransaction(tx=>transitionAlert(tx,first.id,acknowledged.version,'resolve')),code('CONFLICT'));
 await assert.rejects(withTransaction(tx=>transitionAlert(tx,first.id,first.version,'acknowledge')),code('CONFLICT'));
 await new Promise(r=>setTimeout(r,10));await persistHealth([{provider:'media',state:'healthy',code:'local_private_access_verified'}]);
 const recovered=(await alerts(filters)).items.find(a=>a.id===first.id);assert.ok(recovered?.canResolve);
 const resolved=await withTransaction(tx=>transitionAlert(tx,first.id,recovered.version,'resolve'));assert.equal(resolved.state,'resolved');
 await assert.rejects(getPool().query('DELETE FROM portfolio.operational_alerts'),{code:'42501'});
 const eventId=randomUUID();await getPool().query("INSERT INTO portfolio.audit_events(event_id,actor_scope,action,result_code,correlation_id) VALUES($1,'owner','auth.password_change','completed',$2)",[eventId,randomUUID()]);
 const security=(await alerts(alertFilterSchema.parse({category:'security'}))).items;assert.ok(security.some(a=>a.code==='security_event'));
 const history=await auditHistory(auditFilters);assert.ok(history.items.some(x=>x.id===eventId));assert.ok(history.items.some(x=>x.action==='operations.alert.resolved'));assert.ok(history.items.every(x=>!Object.hasOwn(x,'subject_reference')&&!Object.hasOwn(x,'payload_cipher')));
});
test('all newly protected unauthenticated operational handlers fail closed; cross-origin write denied',async()=>{
 const origin='http://localhost:3000';
 const get=(path:string)=>new Request(origin+path);
 assert.equal((await dashboardGET(get('/api/admin/dashboard'))).status,401);
 for(const action of ['health','alerts','activity'])assert.equal((await operationsGET(get('/api/admin/operations/'+action),{params:Promise.resolve({path:[action]})})).status,401);
 const response=await operationsPOST(new Request(origin+'/api/admin/operations/health/refresh',{method:'POST',headers:{origin:'https://untrusted.invalid'}}),{params:Promise.resolve({path:['health','refresh']})});
 assert.equal(response.status,403);
});
test('production database is separately pinned, TLS verified and runtime-only before network access',async()=>{
 const {productionDatabaseURL}=await import('../lib/shared/production-db.mjs');
 const host='ep-synthetic-prod.c-9.eu-central-1.aws.neon.tech',env={NODE_ENV:'test' as const,PORTFOLIO_RUNTIME_ENV:'production',PORTFOLIO_RELEASE_APPROVED:'true',PORTFOLIO_PRODUCTION_DATABASE_HOST:host,PORTFOLIO_PRODUCTION_DATABASE_NAME:'portfolio_prod'};
 const valid='postgresql://portfolio_runtime:synthetic@'+host+'/portfolio_prod?sslmode=verify-full';
 assert.equal(productionDatabaseURL(valid,env),valid);
 for(const raw of [valid.replace('verify-full','require'),valid.replace('portfolio_runtime','portfolio_migrator'),valid.replace(host,HOSTED_DEV.host),valid.replace('portfolio_prod','portfolio_dev'),valid+'&options=unsafe'])assert.throws(()=>productionDatabaseURL(raw,env));
 for(const override of [{PORTFOLIO_RELEASE_APPROVED:'false'},{PORTFOLIO_RUNTIME_ENV:'development'},{PORTFOLIO_HOSTED_DEV_APPROVED:'true'},{PORTFOLIO_PRODUCTION_DATABASE_HOST:HOSTED_DEV.host},{PORTFOLIO_PRODUCTION_DATABASE_NAME:'portfolio_dev'}])assert.throws(()=>productionDatabaseURL(valid,{...env,...override}));
});

test('production migration guard requires distinct migrator and explicit Code 7 before any network action',async()=>{
 const {productionMigrationURL,productionDatabaseURL}=await import('../lib/shared/production-db.mjs');
 const host='ep-synthetic-prod.c-9.eu-central-1.aws.neon.tech';const env={NODE_ENV:'test' as const,PORTFOLIO_RUNTIME_ENV:'production',PORTFOLIO_RELEASE_APPROVED:'true',PORTFOLIO_CODE7_MIGRATION_APPROVED:'true',PORTFOLIO_PRODUCTION_DATABASE_HOST:host,PORTFOLIO_PRODUCTION_DATABASE_NAME:'portfolio_prod'};
 const url='postgresql://portfolio_migrator:synthetic@'+host+':5432/portfolio_prod?sslmode=verify-full';
 assert.equal(productionMigrationURL(url,env),url);assert.throws(()=>productionDatabaseURL(url,env));
 for(const o of [{PORTFOLIO_CODE7_MIGRATION_APPROVED:'false'},{PORTFOLIO_RELEASE_APPROVED:'false'},{PORTFOLIO_RUNTIME_ENV:'test'},{PORTFOLIO_HOSTED_DEV_APPROVED:'true'}])assert.throws(()=>productionMigrationURL(url,{...env,...o}));
 for(const wrong of [url.replace('portfolio_migrator','portfolio_runtime'),url.replace('verify-full','require'),url.replace('portfolio_prod','portfolio_dev'),url+'&options=unsafe'])assert.throws(()=>productionMigrationURL(wrong,env));
 const pooled=host.replace('.','-pooler.');assert.throws(()=>productionMigrationURL(url.replace(host,pooled),{...env,PORTFOLIO_PRODUCTION_DATABASE_HOST:pooled}));
});
