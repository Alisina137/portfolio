import { spawn } from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import net from 'node:net';
import {rm} from 'node:fs/promises';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=net.createServer();await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});const webPort=server.address().port;await new Promise(r=>server.close(r));
const db=await startDevelopmentDatabase({kind:'test',webPort});
const base='http://127.0.0.1:'+webPort;
const child=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(webPort)],{cwd:root,stdio:'inherit',env:{...process.env,...db.env}});
async function get(path){return fetch(base+path,{redirect:'manual'});}
try{
 let ready=false;for(let i=0;i<50;i++){try{const r=await get('/api/health');if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
 assert.ok(ready,'isolated application/database ready');
 const redirect=await get('/');assert.ok([307,308].includes(redirect.status));assert.equal(new URL(redirect.headers.get('location'),base).pathname,'/en');
 for(const locale of ['en','fa']){const r=await get('/'+locale);assert.equal(r.status,200);assert.match(r.headers.get('x-robots-tag')??'',/noindex/);const html=await r.text();assert.match(html,new RegExp('<html[^>]+lang="'+locale+'"'));assert.match(html,new RegExp('dir="'+(locale==='fa'?'rtl':'ltr')+'"'));assert.ok(!/old-project-data-fake-fixture/.test(html));}
 for(const route of ['/ps','/projects','/studio','/en/nonexistent','/fa/unknown'])assert.equal((await get(route)).status,404,route);
 // Guest capabilities and intake pages are no-store/no-referrer. Direct
 // opening without a capability must never reveal a private booking or inbox.
 for(const locale of ['en','fa'])for(const suffix of ['/book','/book/verify','/book/manage','/book/link','/contact/verify','/privacy/request']){
  const r=await get('/'+locale+suffix);assert.equal(r.status,200,locale+suffix);assert.match(r.headers.get('cache-control')??'',/no-store/i);assert.match(r.headers.get('x-robots-tag')??'',/noindex/i);assert.equal(r.headers.get('referrer-policy'),'no-referrer');
 }
 const robots=await get('/robots.txt');assert.equal(robots.status,200);assert.match(await robots.text(),/Disallow: \/\s*$/m);
 const sitemap=await get('/sitemap.xml');assert.equal(sitemap.status,200);assert.ok(!(await sitemap.text()).includes('<loc>'));
 const home=await get('/api/public/home?locale=en');assert.equal(home.status,200);const body=await home.json();assert.equal(body.data.profile,null);assert.equal(body.data.generation,'0');assert.deepEqual(body.data.projects,[]);assert.deepEqual(body.data.curation,{flagshipId:null,featuredIds:[],orderedIds:[]});
 const etag=home.headers.get('etag');assert.ok(etag);const unchanged=await fetch(base+'/api/public/home?locale=en',{headers:{'If-None-Match':etag}});assert.equal(unchanged.status,304);
 assert.equal((await get('/api/public/home?locale=ps')).status,422);
 // Prior unauthenticated owner content must not be served; B adds real authentication redirects.
 const admin=await get('/admin');assert.ok([307,308].includes(admin.status),'unauthenticated owner shell redirected');assert.equal(new URL(admin.headers.get('location'),base).pathname,'/admin/sign-in');assert.equal((await get('/api/admin/me')).status,401);
 for(const route of ['/admin/consultations','/admin/messages','/admin/operations/delivery','/admin/operations/privacy','/admin/website/analytics','/admin/operations/exports','/admin/operations/backups','/admin/operations/backups/recovery']){const r=await get(route);assert.ok([307,308].includes(r.status),route);assert.equal(new URL(r.headers.get('location'),base).pathname,'/admin/sign-in');}
 for(const route of ['/api/admin/consultations','/api/admin/messages','/api/admin/analytics','/api/admin/exports','/api/admin/backups'])assert.equal((await get(route)).status,401,route);assert.equal((await get('/admin/sign-in')).status,200);assert.equal((await get('/api/private-unused-auth/get-session')).status,404);
 console.log('HTTP acceptance: root redirect; EN/FA; noindex; honest unsupported routes; empty + ETag; database readiness; owner boundary passed.');
}finally{child.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);child.once('exit',()=>{clearTimeout(timer);r();});});await db.stop();if(path.basename(db.directory).startsWith('test-')&&path.dirname(db.directory)===path.join(root,'.portfolio-dev'))await rm(db.directory,{recursive:true,force:true});}
