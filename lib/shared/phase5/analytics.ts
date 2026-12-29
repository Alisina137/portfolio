import {z} from 'zod';
const revision=z.uuid();
export const proofSchema=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const policyBindingSchema=z.object({revision,version:z.number().int().positive()}).strict();
export type PolicyBinding=z.infer<typeof policyBindingSchema>;
export const consentInputSchema=z.discriminatedUnion('choice',[
 z.object({choice:z.literal('allow'),binding:policyBindingSchema}).strict(),
 z.object({choice:z.literal('decline')}).strict(),
 z.object({choice:z.literal('withdraw')}).strict(),
 z.object({choice:z.literal('renew'),binding:policyBindingSchema}).strict()
]);
export type ConsentInput=z.infer<typeof consentInputSchema>;
export type ConsentState={enabled:boolean;binding:PolicyBinding|null;policyVersion:number|null;consented:boolean;expiresAt:string|null};
export const eventSchema=z.discriminatedUnion('surface',[
 z.object({surface:z.literal('home'),metric:z.literal('page_view'),locale:z.enum(['en','fa']),nonce:z.uuid()}).strict(),
 z.object({surface:z.literal('project'),metric:z.literal('page_view'),locale:z.enum(['en','fa']),slug:z.string().max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),nonce:z.uuid()}).strict()
]);
export type AnalyticsEvent=z.infer<typeof eventSchema>;
const isoDay=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v},'Invalid date');
export const reportFiltersSchema=z.object({from:isoDay,to:isoDay,locale:z.enum(['all','en','fa']).default('all'),surface:z.enum(['all','home','project']).default('all')}).strict().refine(v=>v.to>=v.from&&(+new Date(v.to)-+new Date(v.from))/86400000<=365,'Choose a date range of no more than 366 days.');
export type ReportFilters=z.infer<typeof reportFiltersSchema>;
export type AnalyticsAdminState={enabled:boolean;configuredEnabled:boolean;version:number;policyRevision:string|null;policyVersion:number|null;policyReady:boolean;environmentReady:boolean;environment:'development'|'test'|'production';activatedAt:string|null};
export type AnalyticsReport={config:AnalyticsAdminState;range:ReportFilters;rows:{day:string;locale:'en'|'fa';surface:'home'|'project';project:string|null;projectTitle:string|null;count:number|null}[];total:number|null;state:'disabled'|'empty'|'suppressed'|'ready'};
export const activationSchema=z.object({action:z.enum(['enable','disable']),version:z.number().int().positive(),policyRevision:revision.nullable(),reviewed:z.literal(true),proof:proofSchema}).strict();
export type ActivationInput=z.infer<typeof activationSchema>;
export function activationScope(input:Pick<ActivationInput,'action'|'version'|'policyRevision'>){return 'analytics.'+input.action+':'+input.version+':'+(input.policyRevision??'none')}
export function defaultAnalyticsRange(now=Date.now()):ReportFilters{return {from:new Date(now-29*86400000).toISOString().slice(0,10),to:new Date(now).toISOString().slice(0,10),locale:'all',surface:'all'};}
export function analyticsEventForPath(path:string):Omit<AnalyticsEvent,'nonce'>|null{
 const m=path.match(/^\/(en|fa)(?:\/projects\/([a-z0-9]+(?:-[a-z0-9]+)*))?\/?$/);
 if(!m||m[2]&&m[2].length>120)return null;
 const locale=m[1] as 'en'|'fa';
 return m[2]?{locale,surface:'project',metric:'page_view',slug:m[2]} as Omit<Extract<AnalyticsEvent,{surface:'project'}>,'nonce'>:{locale,surface:'home',metric:'page_view'};
}
