import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as analytics from '../app/api/admin/analytics/[[...path]]/route';
import * as backups from '../app/api/admin/backups/[[...path]]/route';
import * as communications from '../app/api/admin/communications/[[...path]]/route';
import * as consultations from '../app/api/admin/consultations/[[...path]]/route';
import * as content from '../app/api/admin/content/[...path]/route';
import * as cv from '../app/api/admin/cv/[...path]/route';
import * as exportsApi from '../app/api/admin/exports/[[...path]]/route';
import * as media from '../app/api/admin/media/[...path]/route';
import * as messages from '../app/api/admin/messages/[[...path]]/route';
import * as operations from '../app/api/admin/operations/[...path]/route';
import * as projects from '../app/api/admin/projects/[[...path]]/route';
import * as projectTools from '../app/api/admin/project-tools/[[...path]]/route';
import * as sections from '../app/api/admin/sections/[[...path]]/route';
import * as translations from '../app/api/admin/translations/[...path]/route';
import {POST as phase2Translation} from '../app/api/admin/phase2-translation/route';
const origin='http://localhost:3000';
const groups=[
 ['analytics',analytics,['config']],['backups',backups,[]],['communications',communications,['retention']],['consultations',consultations,[]],
 ['content',content,['profile']],['cv',cv,['documents']],['exports',exportsApi,[]],['media',media,['library']],
 ['messages',messages,[]],['operations',operations,['health']],['projects',projects,[]],['project-tools',projectTools,[]],['sections',sections,['skills']]
] as const;
const request=(route:string,method:string,source=origin,cookie='portfolio-owner=not-a-session')=>new Request(origin+route,{method,headers:{origin:source,cookie,'content-type':'application/json'},...(method==='POST'?{body:'{}'}:{})});
async function safeDenial(r:Response,statuses:number[],label:string){assert.ok(statuses.includes(r.status),label+' status '+r.status);assert.match(r.headers.get('cache-control')??'',/no-store/);assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');const body=await r.json();assert.ok(['UNAUTHORIZED','FORBIDDEN'].includes(body.code),label+' safe auth code');assert.equal(body.data,undefined);}
test('Phase 6 B: protected admin routes deny malformed session, missing owner and cross-origin modifications',async()=>{
 for(const [name,handler,parts] of groups){
  const p=[...parts],uri='/api/admin/'+name+'/'+p.join('/'),ctx={params:Promise.resolve({path:p})};
  await safeDenial(await handler.GET(request(uri,'GET'),ctx),[401],name+' unauthorized read');
  await safeDenial(await handler.POST(request(uri,'POST'),ctx),[401],name+' unauthorized write');
  await safeDenial(await handler.POST(request(uri,'POST','https://untrusted.invalid'),ctx),[401,403],name+' unauthorized cross-origin');
 }
 await safeDenial(await translations.POST(request('/api/admin/translations/profile','POST'),{params:Promise.resolve({path:['profile']})}),[401],'translation unauthorized');
 await safeDenial(await phase2Translation(request('/api/admin/phase2-translation','POST','https://untrusted.invalid')),[403],'Ollama cross-origin');
});
