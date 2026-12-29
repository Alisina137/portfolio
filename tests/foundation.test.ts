import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {getPool,checkDatabase,withTransaction} from '../lib/server/db';
import {queryPublishedSnapshot,publishProfiles} from '../lib/server/public-profile';
import {emptyPublicSnapshot,publicSnapshotETag,publicProfileSchema} from '../lib/shared/public-profile';
import {chooseLocale,localeDir,normalizeSearch} from '../lib/shared/i18n';
import {AppError,assertSameOrigin,jsonBody,fail,ok} from '../lib/server/http';
import {getRuntimeDatabaseURL} from '../lib/server/config';

after(async()=>{await getPool().end();});
test('foundation database isolated and nonprivileged runtime cannot DDL, alter marker or mutate audit history',async()=>{
 await checkDatabase();
 const q=await getPool().query('SELECT current_user,current_database(), current_schema(), (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS superuser');
 assert.equal(q.rows[0].current_user,'portfolio_runtime');assert.equal(q.rows[0].current_database,'portfolio_test');assert.equal(q.rows[0].current_schema,'portfolio');assert.equal(q.rows[0].superuser,false);
 await assert.rejects(getPool().query('CREATE TABLE portfolio.unsafe_runtime_ddl(id int)'),{code:'42501'});
 await assert.rejects(getPool().query("UPDATE portfolio.portfolio_environment SET environment_kind='production'"),{code:'42501'});
 await assert.rejects(getPool().query('DELETE FROM portfolio.audit_events'),{code:'42501'});
 await assert.rejects(getPool().query('SELECT * FROM portfolio.schema_migrations'),{code:'42501'});
});
test('blank published snapshot is genuine, locale scoped and safe DTO',async()=>{
 const e=await queryPublishedSnapshot('en'),f=await queryPublishedSnapshot('fa');
 assert.deepEqual(e,emptyPublicSnapshot('en'));assert.deepEqual(f,emptyPublicSnapshot('fa'));assert.notEqual(publicSnapshotETag(e),publicSnapshotETag(f));
 assert.equal(publicProfileSchema.safeParse({displayName:'Example',professionalTitle:'Example',heroIntroduction:'Example',aboutSummary:'Example',portrait:{path:'https://example.com/private',alt:'Example'}}).success,false);
});
test('publish both reviewed locale projections in one transaction; rollback/invalid bilingual keeps public snapshot',async()=>{
 const en={displayName:'Synthetic example',professionalTitle:'Engineer',heroIntroduction:'Synthetic text',aboutSummary:'Synthetic biography'};
 const fa={displayName:'نمونه',professionalTitle:'مهندس',heroIntroduction:'نمونه متن',aboutSummary:'زندگی‌نامه نمونه'};
 await assert.rejects(withTransaction(c=>publishProfiles(c,{en,fa:null})),e=>e instanceof AppError&&e.code==='INVALID_INPUT');
 assert.equal((await queryPublishedSnapshot('en')).profile,null);
 await assert.rejects(withTransaction(async c=>{await publishProfiles(c,{en,fa});throw new Error('rollback');}));
 assert.equal((await queryPublishedSnapshot('en')).profile,null);assert.equal((await queryPublishedSnapshot('fa')).profile,null);
 const gen=await withTransaction(c=>publishProfiles(c,{en:{...en,privateEmail:'never-expose@example.invalid'} as typeof en,fa}));
 const e=await queryPublishedSnapshot('en'),f=await queryPublishedSnapshot('fa');
 assert.equal(e.generation,gen);assert.equal(f.generation,gen);assert.deepEqual(e.profile,en);assert.deepEqual(f.profile,fa);assert.equal(JSON.stringify(e).includes('privateEmail'),false);
 await withTransaction(c=>publishProfiles(c,{en:null,fa:null}));
 assert.equal((await queryPublishedSnapshot('en')).profile,null);
});
test('bad runtime URL cannot connect to another project',()=>{
 const previous=process.env.PORTFOLIO_DATABASE_URL;
 try{process.env.PORTFOLIO_DATABASE_URL='postgresql://portfolio_runtime:synthetic@somewhere.invalid/production';assert.throws(()=>getRuntimeDatabaseURL(),AppError);}
 finally{process.env.PORTFOLIO_DATABASE_URL=previous;}
});
test('locale, direction and search semantics; no Pashto alias',()=>{assert.equal(chooseLocale('ps'),'en');assert.equal(localeDir('fa'),'rtl');assert.equal(localeDir('en'),'ltr');assert.equal(normalizeSearch('كتاب يكي'),normalizeSearch('کتاب یکی'));});
test('typed response, safe errors, exact same-origin and payload validation',async()=>{
 const success=ok({value:'approved'});assert.equal(success.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal((await success.json()).data.value,'approved');
 const unknown=fail(new Error('private token example should not leak'));assert.equal(unknown.status,500);assert.ok(!(await unknown.text()).includes('private token'));
 const known=fail(new AppError('CONFLICT','content.stale'));assert.equal(known.status,409);
 const req=new Request('http://localhost:3000/api/admin/example',{method:'POST',headers:{origin:'http://evil.invalid','Content-Type':'application/json'},body:'{}'});
 assert.throws(()=>assertSameOrigin(req,'http://localhost:3000'),e=>e instanceof AppError&&e.code==='FORBIDDEN');
 const same=new Request('http://localhost:3000/api/admin/example',{method:'POST',headers:{origin:'http://localhost:3000','Content-Type':'application/json'},body:'{"value":1}'});
 assert.doesNotThrow(()=>assertSameOrigin(same,'http://localhost:3000'));assert.deepEqual(await jsonBody(same),{value:1});
 const large=new Request('http://localhost:3000/api/admin/example',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"value":"too large"}'});
 await assert.rejects(jsonBody(large,8),e=>e instanceof AppError&&e.code==='PAYLOAD_TOO_LARGE');
});
test('JSON MIME is exact and untrusted fetch metadata fails closed',async()=>{
 const req=(type:string,site='same-origin')=>new Request('http://localhost:3000/api/admin/example',{method:'POST',headers:{origin:'http://localhost:3000','sec-fetch-site':site,'content-type':type},body:'{}'});
 for(const mime of ['application/jsonp','application/json-other','text/plain'])await assert.rejects(jsonBody(req(mime)),(e:AppError)=>e.code==='UNSUPPORTED_MEDIA');
 assert.deepEqual(await jsonBody(req('application/json; charset=UTF-8')),{});
 assert.throws(()=>assertSameOrigin(req('application/json','cross-site'),'http://localhost:3000'),(e:AppError)=>e.code==='FORBIDDEN');
});
