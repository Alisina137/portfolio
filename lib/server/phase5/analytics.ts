import 'server-only';
import type {PoolClient} from 'pg';
import {randomUUID} from 'node:crypto';
import {checkDatabase,withTransaction} from '../db';
import {runtimeEnvironment,configuredOrigin} from '../config';
import {digest,randomToken} from '../auth/crypto';
import {AppError} from '../http';
import {policiesSchema,validatePolicies,publicPoliciesSchema} from '@/lib/shared/phase2/c';
import {reportFiltersSchema,analyticsEventForPath,type AnalyticsAdminState,type AnalyticsReport,type ConsentInput,type ConsentState,type PolicyBinding,type AnalyticsEvent,type ActivationInput,type ReportFilters} from '@/lib/shared/phase5/analytics';

type Config={enabled:boolean;policy_revision:string|null;version:number;activated_at:Date|null;activation_environment:string|null};
type CurrentPolicy={revision:string;version:number};
type Guard={config:Config;policy:CurrentPolicy|null;environmentReady:boolean;enabled:boolean};
const invalid=()=>new AppError('INVALID_INPUT','analytics.invalid');
const changed=()=>new AppError('CONFLICT','analytics.policyChanged');
const denied=()=>new AppError('FORBIDDEN','analytics.consentRequired');
const ttlSeconds=30*60;

// Local development/test are explicitly isolated; no production activation is
// inferred from deployment/index readiness or a setting copied from dev.
function environmentReady(){return runtimeEnvironment()!=='production'||(process.env.PORTFOLIO_RELEASE_APPROVED==='true'&&process.env.PORTFOLIO_ANALYTICS_PRODUCTION_REVIEWED==='true'&&process.env.NODE_ENV==='production');}
async function currentPolicy(tx:PoolClient):Promise<CurrentPolicy|null>{
 const rec=(await tx.query<{state:string;published_revision_id:string|null}>("SELECT state,published_revision_id FROM portfolio.section_records WHERE kind='policies' FOR SHARE")).rows[0];
 if(rec?.state!=='published'||!rec.published_revision_id)return null;
 const rev=(await tx.query<{sequence:number;content:unknown}>('SELECT sequence,content FROM portfolio.section_revisions WHERE id=$1',[rec.published_revision_id])).rows[0];
 const p=policiesSchema.safeParse(rev?.content);
 if(!p.success||Object.keys(validatePolicies(p.data)).length||!p.data.reviewedAccuracy)return null;
 // Both current privacy and consent notices, in both locales, must be the
 // actual published projections of the reviewed revision; no missing drafts.
 const rows=(await tx.query<{locale:'en'|'fa';projection:unknown}>("SELECT locale,projection FROM portfolio.section_public_snapshots WHERE kind='policies'")).rows;
 if(rows.length!==2)return null;
 for(const l of ['en','fa'] as const){const result=publicPoliciesSchema.safeParse(rows.find(x=>x.locale===l)?.projection);
  if(!result.success||result.data.version!==rev.sequence)return null;
  for(const key of ['privacy','consent'] as const){const live=result.data[key],review=p.data[key][l];if(!live||!review.title.trim()||!review.body.trim()||live.title!==review.title||live.body!==review.body||live.summary!==review.summary)return null;}
 }
 return {revision:rec.published_revision_id,version:rev.sequence};
}
async function guard(tx:PoolClient,write=false):Promise<Guard>{
 // Lock order matches policy publisher; readers of the current policy cannot
 // race an archive/republication and count a stale event.
 const policy=await currentPolicy(tx);
 const config=(await tx.query<Config>('SELECT enabled,policy_revision,version,activated_at,activation_environment FROM portfolio.analytics_config WHERE singleton'+(write?' FOR UPDATE':' FOR SHARE'))).rows[0];
 if(!config)throw new AppError('UNAVAILABLE','analytics.unavailable');
 const ready=environmentReady(),enabled=!!(ready&&policy&&config.enabled&&config.policy_revision===policy.revision&&config.activation_environment===runtimeEnvironment());
 return {config,policy,environmentReady:ready,enabled};
}
function adminState(g:Guard):AnalyticsAdminState{return {enabled:g.enabled,configuredEnabled:g.config.enabled,version:g.config.version,policyRevision:g.policy?.revision??null,policyVersion:g.policy?.version??null,policyReady:!!g.policy,environmentReady:g.environmentReady,environment:runtimeEnvironment(),activatedAt:g.config.activated_at?.toISOString()??null};}
function binding(g:Guard):PolicyBinding|null{return g.enabled&&g.policy?{revision:g.policy.revision,version:g.config.version}:null;}
function exactBinding(g:Guard,b:PolicyBinding){return g.enabled&&g.policy?.revision===b.revision&&g.config.version===b.version;}
async function findGrant(tx:PoolClient,g:Guard,raw:string|null){if(!g.enabled||!raw)return null;
 return (await tx.query<{expires_at:Date}>('SELECT expires_at FROM portfolio.analytics_consent_grants WHERE digest=$1 AND policy_revision=$2 AND config_version=$3 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE',[digest('analytics-consent',raw),g.policy!.revision,g.config.version])).rows[0]??null;
}
function publicState(g:Guard,expires:Date|null):ConsentState{return {enabled:g.enabled,binding:binding(g),policyVersion:g.policy?.version??null,consented:!!expires,expiresAt:expires?.toISOString()??null};}
export async function pruneAnalytics(tx:PoolClient){await tx.query('DELETE FROM portfolio.analytics_consent_grants WHERE expires_at<=now()');await tx.query('DELETE FROM portfolio.analytics_event_receipts WHERE expires_at<=now()');await tx.query("DELETE FROM portfolio.analytics_rate_windows WHERE window_at<now()-interval '1 hour'");await tx.query("DELETE FROM portfolio.analytics_aggregate_metrics WHERE day<((now() AT TIME ZONE 'UTC')::date-interval '12 months')::date");}
async function limit(tx:PoolClient,kind:'consent'|'events',cap:number){const q=await tx.query(`INSERT INTO portfolio.analytics_rate_windows(kind,window_at,admitted) VALUES($1,date_trunc('minute',now()),1)
 ON CONFLICT(kind,window_at) DO UPDATE SET admitted=portfolio.analytics_rate_windows.admitted+1 WHERE portfolio.analytics_rate_windows.admitted<$2 RETURNING admitted`,[kind,cap]);
 if(!q.rowCount)throw new AppError('RATE_LIMITED','analytics.rateLimited',{retryAfter:60});}
export async function readConsent(raw:string|null){await checkDatabase();return withTransaction(async tx=>{const g=await guard(tx);const grant=await findGrant(tx,g,raw);return publicState(g,grant?.expires_at??null)});}
export async function chooseConsent(raw:string|null,input:ConsentInput):Promise<{state:ConsentState;token:string|null}>{
 await checkDatabase();return withTransaction(async tx=>{
  const g=await guard(tx,true);
  // Always permit refusal/withdrawal, even after disable or a policy change.
  if(input.choice==='decline'||input.choice==='withdraw'){
   if(raw)await tx.query('UPDATE portfolio.analytics_consent_grants SET revoked_at=now() WHERE digest=$1 AND revoked_at IS NULL',[digest('analytics-consent',raw)]);
   return {state:publicState(g,null),token:null};
  }
  if(!exactBinding(g,input.binding))throw changed();
  const existing=await findGrant(tx,g,raw);
  // A renewal can only rotate a live, current grant. No durable identity or
  // linkage to the replacement is retained; an expired preference cannot revive it.
  if(input.choice==='renew'&&(!existing||!raw))throw denied();
  if(existing&&raw){
   if(input.choice==='allow'||+existing.expires_at-Date.now()>5*60*1000)return {state:publicState(g,existing.expires_at),token:raw};
   await tx.query('UPDATE portfolio.analytics_consent_grants SET revoked_at=now() WHERE digest=$1',[digest('analytics-consent',raw)]);
  }
  await limit(tx,'consent',120);await pruneAnalytics(tx);
  const token=randomToken();
  const expires=(await tx.query<{expires_at:Date}>(`INSERT INTO portfolio.analytics_consent_grants(digest,policy_revision,config_version,expires_at)
    VALUES($1,$2,$3,now()+interval '30 minutes') RETURNING expires_at`,[digest('analytics-consent',token),g.policy!.revision,g.config.version])).rows[0].expires_at;
  return {state:publicState(g,expires),token};
 });
}
export function eventFromRequest(request:Request,event:AnalyticsEvent){
 // Never persist any source header. A fixed same-origin published path with no
 // query is required, excluding private or prefetch/bot access. Missing or
 // suppressed referrer means no collection.
 const ua=request.headers.get('user-agent')??'';
 if(!ua||/bot|crawler|spider|slurp|curl|wget|headless|preview|monitor|python|node-fetch|axios/i.test(ua))throw denied();
 if(request.headers.get('purpose')==='prefetch'||request.headers.get('sec-purpose')?.includes('prefetch'))throw denied();
 let url:URL;try{url=new URL(request.headers.get('referer')??'')}catch{throw denied();}
 const expected=analyticsEventForPath(url.pathname);
 if(url.origin!==configuredOrigin()||url.search||url.hash||!expected||event.locale!==expected.locale||event.surface!==expected.surface||event.metric!==expected.metric||event.surface==='project'&&(!('slug' in expected)||expected.slug!==event.slug))throw denied();
}
export async function acceptEvent(raw:string|null,event:AnalyticsEvent){
 if(!raw)throw denied();await checkDatabase();
 return withTransaction(async tx=>{
  const g=await guard(tx);const grant=await findGrant(tx,g,raw);if(!grant)throw denied();
  let projectKey='home';
  if(event.surface==='project'){
   const row=(await tx.query<{project_id:string}>(`SELECT s.project_id FROM portfolio.project_public_snapshots s JOIN portfolio.project_records p ON p.id=s.project_id
    WHERE s.locale=$1 AND s.slug=$2 AND s.projection IS NOT NULL AND p.state='published' AND p.published_revision_id IS NOT NULL FOR SHARE OF p`,[event.locale,event.slug])).rows[0];
   if(!row)throw denied();projectKey=row.project_id;
  }
  // The approved localized homepage route exists even with honestly empty
  // profile content. Guard already requires a currently published bilingual
  // policy and affirmative proof, so a qualifying page view is real, not a
  // fabricated visitor count. Projects additionally require exact publication.
  await limit(tx,'events',240);
  const receipt=await tx.query(`INSERT INTO portfolio.analytics_event_receipts(digest,expires_at) VALUES($1,now()+interval '30 minutes') ON CONFLICT(digest) DO NOTHING RETURNING digest`,[digest('analytics-event',event.nonce)]);
  if(!receipt.rowCount)return {accepted:true,duplicate:true};
  await tx.query(`INSERT INTO portfolio.analytics_aggregate_metrics(day,locale,surface,project_key,metric_type,tally)
   VALUES((now() AT TIME ZONE 'UTC')::date,$1,$2,$3,'page_view',1)
   ON CONFLICT(day,locale,surface,project_key,metric_type) DO UPDATE SET tally=portfolio.analytics_aggregate_metrics.tally+1`,[event.locale,event.surface,projectKey]);
  return {accepted:true,duplicate:false};
 });
}
export async function updateAnalytics(tx:PoolClient,input:ActivationInput,fresh:()=>Promise<unknown>){
 const g=await guard(tx,true);
 if(g.config.version!==input.version||input.policyRevision!==(g.policy?.revision??null))throw changed();
 if(input.action==='enable'&&(!g.policy||!g.environmentReady||g.enabled))throw changed();
 if(input.action==='disable'&&!g.config.enabled)throw changed();
 await fresh();
 await tx.query(`UPDATE portfolio.analytics_config SET enabled=$1,policy_revision=$2,activated_at=CASE WHEN $1 THEN now() ELSE NULL END,activation_environment=$3,version=version+1 WHERE singleton`,[input.action==='enable',input.action==='enable'?g.policy!.revision:null,input.action==='enable'?runtimeEnvironment():null]);
 await tx.query('UPDATE portfolio.analytics_consent_grants SET revoked_at=now() WHERE revoked_at IS NULL');
 await tx.query("INSERT INTO portfolio.audit_events(actor_scope,action,subject_reference,result_code,correlation_id) VALUES('owner',$1,$2,'success',$3)",['analytics.'+(input.action==='enable'?'enabled':'disabled'),g.policy?.revision??null,randomUUID()]);
 return adminState(await guard(tx));
}
export async function analyticsConfig(){await checkDatabase();return withTransaction(async tx=>adminState(await guard(tx)));}
export async function analyticsReport(filters:ReportFilters):Promise<AnalyticsReport>{
 const result=reportFiltersSchema.safeParse(filters);if(!result.success)throw invalid();const f=result.data;
 await checkDatabase();
 return withTransaction(async tx=>{
  const g=await guard(tx),config=adminState(g);
  const today=(await tx.query<{today:string;oldest:string}>(`SELECT ((now() AT TIME ZONE 'UTC')::date)::text today,(((now() AT TIME ZONE 'UTC')::date-interval '12 months')::date)::text oldest`)).rows[0];
  if(f.from<today.oldest||f.to>today.today)throw invalid();
  if(!g.enabled)return {config,range:f,rows:[],total:null,state:'disabled'};
  // Suppression before returning rows AND summary; never expose or make
  // small cells recoverable via parent totals or overlapping report filters.
  const rows=(await tx.query<{day:string;locale:'en'|'fa';surface:'home'|'project';project:string|null;project_title:string|null;count:string|null}>(`SELECT m.day::text,m.locale,m.surface,
   CASE WHEN m.surface='project' AND m.tally>=5 THEN m.project_key ELSE NULL END AS project,
   CASE WHEN m.surface='project' AND m.tally>=5 AND p.state='published' THEN s.projection->>'title' ELSE NULL END AS project_title,
   CASE WHEN m.tally>=5 THEN m.tally::text ELSE NULL END AS count
   FROM portfolio.analytics_aggregate_metrics m LEFT JOIN portfolio.project_records p ON p.id::text=m.project_key
   LEFT JOIN portfolio.project_public_snapshots s ON s.project_id=p.id AND s.locale=m.locale
   WHERE m.day BETWEEN $1::date AND $2::date AND ($3='all' OR m.locale=$3) AND ($4='all' OR m.surface=$4)
   ORDER BY m.day DESC,m.locale,m.surface,m.project_key LIMIT 10001`,[f.from,f.to,f.locale,f.surface])).rows;
  // If an extreme result cannot be returned in full, require a narrower filter.
  if(rows.length>10000)throw invalid();
  // Do not reveal number of suppressed project cells; aggregate to one
  // suppressed marker per date/locale/surface, no project identifier/title.
  const cells:AnalyticsReport['rows']=[],suppressed=new Set<string>();let sum=0;
  for(const row of rows){if(row.count===null){const key=[row.day,row.locale,row.surface].join('/');if(!suppressed.has(key)){suppressed.add(key);cells.push({day:row.day,locale:row.locale,surface:row.surface,count:null,project:null,projectTitle:null});}}else{const count=Number(row.count);if(!Number.isSafeInteger(count)||!Number.isSafeInteger(sum+count))throw new AppError('UNAVAILABLE','analytics.unavailable');sum+=count;cells.push({day:row.day,locale:row.locale,surface:row.surface,project:row.project,projectTitle:row.project_title,count});}}
  return {config,range:f,rows:cells,total:suppressed.size?null:sum,state:!rows.length?'empty':suppressed.size?'suppressed':'ready'};
 });
}
export const consentCookieSeconds=ttlSeconds;
