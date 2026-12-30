/** Read-only smoke of the rebuilt portfolio, using only current published projections.
 * The operator must independently verify the exact Render deploy SHA first.
 * Direct-link launch is intentionally noindex until indexing has separate approval.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const safeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const mediaPath = /^\/api\/public\/media\/[0-9a-f-]{36}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i;
const noindex = res => /\bnoindex\b/i.test(res.headers.get('x-robots-tag') ?? '');
export async function verifyRebuiltPortfolio({origin,allowLoopback=false,allowEmptyWork=false,fixture=false,requireFixtureMedia=false}){
 const base = new URL(origin);
 assert.equal(base.origin,origin,'Supply exact origin (no path, query or credentials)');
 const isolatedLoopback=allowLoopback&&base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname)&&!!base.port;
 assert.ok(base.protocol==='https:'||isolatedLoopback,'Hosted verification requires HTTPS');
 assert.ok(!fixture||isolatedLoopback,'Fixture exemptions are restricted to isolated loopback builds');
 const req = async path => {
  const target=new URL(path,base);
  assert.equal(target.origin,base.origin,'Only same-origin endpoints are tested');
  return fetch(target,{redirect:'manual',signal:AbortSignal.timeout(90000),headers:{'User-Agent':'PortfolioRebuildSmoke/1.0'}});
 };
 const check = (ok,label) => {assert.ok(ok,label);console.log('PASS: '+label)};
 const html = async (path,locale) => {
  const r=await req(path);check(r.status===200,path+' HTTP 200');
  check(r.headers.get('x-content-type-options')==='nosniff',path+' nosniff');
  check(noindex(r),path+' noindex header');
  const body=await r.text();
  check(new RegExp('<html[^>]+lang="'+locale+'"').test(body)&&new RegExp('dir="'+(locale==='fa'?'rtl':'ltr')+'"').test(body),path+' language and direction');
  check(body.includes('<main'),path+' main content');return body;
 };
 const health=await req('/api/health');check(health.ok&&(await health.json()).data?.status==='ready','Database readiness');
 const root=await req('/');check([307,308].includes(root.status)&&new URL(root.headers.get('location'),base).pathname==='/en','Root redirects to English');
 const missing='smoke-not-found-'+randomUUID();
 const snapshots=[];
 for(const locale of ['en','fa']){
  const home=await html('/'+locale,locale);
  const response=await req('/api/public/home?locale='+locale);
  check(response.ok,locale+' published snapshot available');const data=(await response.json()).data;
  check(data?.locale===locale&&data.schemaVersion===1&&Array.isArray(data.projects)&&typeof data.generation==='string',locale+' rebuild snapshot contract');
  snapshots.push(data);
  if(!fixture)check(data.profile?.displayName&&data.profile?.professionalTitle,locale+' published owner profile');
  const projects=data.projects;
  if(projects.length){
   const project=projects.find(p=>p.id===data.curation?.flagshipId)??projects.find(p=>p.cover)??projects[0];
   check(safeSlug.test(project.slug)&&project.slug.length<=180,locale+' published case study slug');
   const caseHtml=await html('/'+locale+'/projects/'+project.slug,locale);
   check(caseHtml.includes('data-case-study'),locale+' actual published case study');
  }else{
   check(allowEmptyWork,locale+' no published work (explicit empty-work allowance)');
  }
  const media=[data.profile?.portrait?.path,...projects.map(p=>p.cover?.url)].filter(Boolean);
  if(requireFixtureMedia)check(media.length>0,locale+' seeded case media exists');
  if(media.length){
   const path=media[0];check(mediaPath.test(path),locale+' same-origin published media path');
   const m=await req(path);check(m.ok&&/^image\/webp\b/i.test(m.headers.get('content-type')??''),locale+' actual published image response');
   const bytes=new Uint8Array(await m.arrayBuffer());
   check(bytes.length>12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP',locale+' WebP file integrity marker');
  }
  const cv=data.sections?.cv?.path;
  if(!fixture||cv){
   check(typeof cv==='string'&&new RegExp('^/'+locale+'/cv\\?v=[0-9a-f]{64}$').test(cv),locale+' published versioned CV link');
   const pdf=await req(cv);check(pdf.ok&&/^application\/pdf\b/i.test(pdf.headers.get('content-type')??''),locale+' public PDF response');
   const bytes=new Uint8Array(await pdf.arrayBuffer());check(bytes.length>8&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-',locale+' PDF file signature');
  }
  await html('/'+locale+'/book',locale);
  await html('/'+locale+'/privacy',locale);
  await html('/'+locale+'/terms',locale);
  const absent=await req('/'+locale+'/projects/'+missing);
  // The persistent localized Suspense shell can stream before a missing case resolves.
  // Distinguish that noindex fallback from a real 404 on unsupported routes below.
  check(absent.status===404||(absent.status===200&&noindex(absent)),locale+' unknown project safe noindex fallback');
  check(!((await absent.text()).includes('data-case-study')),locale+' missing project has no case study');
 }
 check(snapshots[0].generation===snapshots[1].generation,'Bilingual publication generation agrees');
 for(const path of ['/projects','/en/nonexistent-'+missing]){const r=await req(path);check(r.status===404,path+' real 404')}
 const admin=await req('/admin');check([307,308].includes(admin.status)&&new URL(admin.headers.get('location'),base).pathname==='/admin/sign-in','Unauthenticated admin redirected');
 check((await req('/api/admin/me')).status===401,'Private owner API denies guest access');
 const robots=await req('/robots.txt');check(robots.ok&&/Disallow: \/\s*$/m.test(await robots.text()),'Direct-link robots policy');
 const sitemap=await req('/sitemap.xml');check(sitemap.ok&&!(await sitemap.text()).includes('<loc>'),'No sitemap entries before separate indexing approval');
 console.log('PASS: rebuilt portfolio HTTP acceptance; no deployment or write performed.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const origin=process.argv.find(x=>x.startsWith('--url='))?.slice(6)||process.env.PORTFOLIO_DEPLOYED_URL;
 const mode=process.argv.find(x=>x.startsWith('--mode='))?.slice(7)||'preview';
 if(!origin||mode!=='preview')throw Error('Supply --url=https://approved-origin --mode=preview. Search indexing needs separate approval and verification.');
 await verifyRebuiltPortfolio({origin,allowEmptyWork:process.argv.includes('--allow-empty-work')});
}
