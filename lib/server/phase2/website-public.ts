import 'server-only';
import {createHash} from 'node:crypto';
import type {Metadata,MetadataRoute} from 'next';
import type {Locale} from '@/lib/shared/i18n';
import {publicProfileSchema} from '@/lib/shared/public-profile';
import {checkDatabase,getPool,withTransaction} from '@/lib/server/db';
import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {AppError} from '@/lib/server/http';
import {storage} from '@/lib/server/editorial/storage';
import {websiteAppearance,websiteSeo,websitePolicies,websiteImagePathSchema,type PolicyId} from '@/lib/shared/phase2/c';
import {websiteImagePath} from './c';
import {publicProjectSchema,projectSlugSchema} from '@/lib/shared/phase3/projects';

type WebsiteSnapshotRow={locale:Locale;profile:unknown;sections:Record<string,unknown>};
async function publishedRows():Promise<WebsiteSnapshotRow[]>{
 await checkDatabase();
 const {rows}=await getPool().query<WebsiteSnapshotRow>(`
 SELECT l.locale, p.profile,
  COALESCE((SELECT jsonb_object_agg(s.kind,s.projection) FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind
    WHERE s.locale=l.locale AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.kind IN ('appearance','seo','policies','cv') AND s.projection IS NOT NULL),'{}'::jsonb) AS sections
 FROM (VALUES ('en'),('fa')) l(locale) LEFT JOIN portfolio.public_snapshots p ON p.locale=l.locale
 `);
 return rows;
}
type PageTarget='home'|'privacy'|'terms'|'cv';
export function websiteTargetPath(locale:Locale,target:PageTarget){return '/'+locale+(target==='home'?'':'/'+target);}

/** No request origin, forwarded header, draft text or localhost may establish a
 * canonical origin. A future approved Code7 release also requires separately
 * verified origin; the environment remains fail-closed before that release. */
export function verifiedWebsiteOrigin():string|null{
 try{
  if(runtimeEnvironment()!=='production'||process.env.NODE_ENV!=='production'||process.env.PORTFOLIO_RELEASE_APPROVED!=='true')return null;
  const origin=configuredOrigin();
  if(process.env.PORTFOLIO_INDEX_ORIGIN!==origin)return null;
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||url.port||url.hostname==='localhost'||url.hostname.endsWith('.localhost')||!url.hostname.includes('.')||/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname))return null;
  return origin;
 }catch{return null}
}
function homeReady(rows:WebsiteSnapshotRow[]){return rows.length===2&&(['en','fa'] as const).every(locale=>{
 const r=rows.find(v=>v.locale===locale);return !!r&&publicProfileSchema.safeParse(r.profile).success&&!!websiteSeo(r.sections.seo);
});}
function cvEligible(row:WebsiteSnapshotRow){
 // This is the documented Group B public DTO. Do not accept arbitrary URLs or raw storage keys.
 const cv=row.sections.cv;
 if(!cv||typeof cv!=='object')return false;
 const path=(cv as {path?:unknown}).path;
 return typeof path==='string'&&new RegExp('^/'+row.locale+'/cv\\?v=[0-9a-f]{64}$').test(path);
}
function targetEligible(rows:WebsiteSnapshotRow[],target:PageTarget){
 if(!homeReady(rows))return false;
 if(target==='home')return true;
 if(target==='cv')return rows.every(cvEligible);
 return rows.every(row=>!!websitePolicies(row.sections.policies)?.[target]);
}
/** Metadata never reads owner, draft, private revision or object-key tables.
 * Both localized pages must be eligible for reciprocal canonical/alternate URLs. */
export async function websiteMetadata(locale:Locale,target:PageTarget='home'):Promise<Metadata>{
 const fa=locale==='fa',fallbackTitle=target==='privacy'?(fa?'سیاست حریم خصوصی':'Privacy policy'):target==='terms'?(fa?'شرایط استفاده':'Terms of use'):target==='cv'?(fa?'رزومه':'CV'):(fa?'علی سینا سروری · نمونه‌کارها':'Alisina Sarwari · Portfolio');
 const fallbackDescription=fa?'نمونه‌کارها و اطلاعات حرفه‌ای':'Portfolio and professional information';
 const fallback:Metadata={title:fallbackTitle,description:fallbackDescription,robots:{index:false,follow:false},icons:{icon:'/icon.svg'}};
 try{
  const rows=await publishedRows(),row=rows.find(v=>v.locale===locale);if(!row)return fallback;
  const appearance=websiteAppearance(row.sections.appearance),seo=websiteSeo(row.sections.seo),policies=websitePolicies(row.sections.policies);
  const policy=(target==='privacy'||target==='terms')?policies?.[target]:undefined;
  const origin=verifiedWebsiteOrigin(),eligible=targetEligible(rows,target),indexEnabled=!!origin&&eligible&&process.env.PORTFOLIO_INDEX_APPROVED==='true';
  const title=target==='home'&&seo&&row.profile?seo.title:policy?.title??fallbackTitle;
  const description=target==='home'&&seo&&row.profile?seo.description:policy?.summary||fallbackDescription;
  return {title,description,robots:{index:indexEnabled,follow:indexEnabled},icons:{icon:appearance.faviconPath??'/icon.svg'},
   ...(origin&&eligible?{metadataBase:new URL(origin),alternates:{canonical:origin+websiteTargetPath(locale,target),languages:{en:origin+websiteTargetPath('en',target),'fa-AF':origin+websiteTargetPath('fa',target)}}}:{}),
   ...(target==='home'&&seo&&row.profile?{openGraph:{type:'website',title:seo.socialTitle,description:seo.socialDescription,
    // A custom image must be an exact current published path; relative images
    // need a genuinely verified HTTPS origin. Never advertise a localhost URL.
    ...(origin&&seo.socialImagePath?{images:[{url:origin+seo.socialImagePath,alt:seo.socialImageAlt}]}:{}),...(origin&&eligible?{url:origin+websiteTargetPath(locale,target)}:{})},
   twitter:{card:origin&&seo.socialImagePath?'summary_large_image':'summary',title:seo.socialTitle,description:seo.socialDescription,...(origin&&seo.socialImagePath?{images:[{url:origin+seo.socialImagePath,alt:seo.socialImageAlt}]}:{})}}:{})
  };
 }catch{return fallback}
}
// Discover canonical case-study paths only from both current localized published
// snapshots. A reserved slug, stale draft, or corrupt projection cannot be indexed.
async function indexableCaseStudies():Promise<{id:string;en:string;fa:string}[]>{
 const {rows}=await getPool().query<{project_id:string;locale:Locale;slug:string;projection:unknown}>(`
 SELECT s.project_id,s.locale,s.slug,s.projection
 FROM portfolio.project_public_snapshots s JOIN portfolio.project_records r ON r.id=s.project_id
 WHERE r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL
 ORDER BY s.project_id,s.locale`);
 const all=new Map<string,Partial<Record<Locale,string>>>();
 for(const row of rows){
  const parsed=publicProjectSchema.safeParse(row.projection);
  if(!parsed.success||parsed.data.id!==row.project_id||parsed.data.slug!==row.slug||!projectSlugSchema.safeParse(row.slug).success)continue;
  const item=all.get(row.project_id)??{};item[row.locale]=row.slug;all.set(row.project_id,item);
 }
 return [...all.entries()].flatMap(([id,slugs])=>slugs.en&&slugs.fa?[{id,en:slugs.en,fa:slugs.fa}]:[]);
}
const casePath=(locale:Locale,slug:string)=>'/'+locale+'/projects/'+encodeURIComponent(slug);
export async function projectWebsiteMetadata(locale:Locale,slug:string,title:string,summary:string,cover?:{url:string;alt:string}|null):Promise<Metadata>{
 const metadata:Metadata={title,description:summary,robots:{index:false,follow:false},openGraph:{type:'article',title,description:summary}};
 try{
  const rows=await publishedRows(),row=rows.find(v=>v.locale===locale);
  const origin=verifiedWebsiteOrigin(),eligible=!!origin&&homeReady(rows);
  const canonical=eligible?(await indexableCaseStudies()).find(p=>p[locale]===slug):null;
  const index=!!canonical&&process.env.PORTFOLIO_INDEX_APPROVED==='true';
  const image=cover&&/^\/api\/public\/media\/[0-9a-f-]{36}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i.test(cover.url)?cover:null;
  return {...metadata,robots:{index,follow:index},icons:{icon:websiteAppearance(row?.sections.appearance).faviconPath??'/icon.svg'},
    ...(origin&&canonical?{metadataBase:new URL(origin),alternates:{canonical:origin+casePath(locale,slug),languages:{en:origin+casePath('en',canonical.en),'fa-AF':origin+casePath('fa',canonical.fa)}},
      openGraph:{type:'article',title,description:summary,url:origin+casePath(locale,slug),...(image?{images:[{url:origin+image.url,alt:image.alt}]}:{})}}:{})};
 }catch{return metadata}
}
export async function websiteSitemap():Promise<MetadataRoute.Sitemap>{
 const origin=verifiedWebsiteOrigin();
 if(!origin||process.env.PORTFOLIO_INDEX_APPROVED!=='true')return [];
 try{
  const rows=await publishedRows();
  const targets:PageTarget[]=['home','privacy','terms','cv'];
  const base=targets.filter(target=>targetEligible(rows,target)).flatMap(target=>(['en','fa'] as const).map(locale=>({url:origin+websiteTargetPath(locale,target),alternates:{languages:{en:origin+websiteTargetPath('en',target),'fa-AF':origin+websiteTargetPath('fa',target)}}})));
  if(!homeReady(rows))return base;
  const cases=await indexableCaseStudies();
  return [...base,...cases.flatMap(c=>(['en','fa'] as const).map(locale=>({url:origin+casePath(locale,c[locale]),alternates:{languages:{en:origin+casePath('en',c.en),'fa-AF':origin+casePath('fa',c.fa)}}})))];
 }catch{return []}
}
export async function websiteRobots():Promise<MetadataRoute.Robots>{
 const entries=await websiteSitemap();const origin=verifiedWebsiteOrigin();
 return origin&&entries.length?{rules:{userAgent:'*',allow:['/en','/fa'],disallow:['/admin/','/api/']},sitemap:origin+'/sitemap.xml'}:{rules:{userAgent:'*',disallow:'/'}};
}
type BrandAssetRow={id:string;content_hash:string;variants:Record<string,{hash:string;size:number}>};
/** Website image URL access is independently checked against the exact current
 * projection AND its recorded immutable revision/asset reference, not the owner
 * draft, any historical reference or the URL's caller-controlled hash alone. */
export async function publishedWebsiteImage(id:string,hash:string,variant:string){
 const path=websiteImagePath(id,hash,variant as '480'|'960');
 if(!websiteImagePathSchema.safeParse(path).success)throw new AppError('NOT_FOUND','media.notFound');
 await checkDatabase();
 return withTransaction(async tx=>{
  const row=(await tx.query<BrandAssetRow>(`
   SELECT a.id,a.content_hash,a.variants
   FROM portfolio.editorial_assets a
   JOIN portfolio.section_asset_references ref ON ref.asset_id=a.id
   JOIN portfolio.section_records rec ON rec.published_revision_id=ref.revision_id
   JOIN portfolio.section_public_snapshots s ON s.kind=rec.kind
   WHERE a.id=$1 AND a.content_hash=$2 AND a.kind='brand' AND a.state='validated' AND rec.state='published'
    AND ((rec.kind='appearance' AND ((ref.role='appearance.monogram' AND s.projection->>'monogramPath'=$3) OR (ref.role='appearance.favicon' AND s.projection->>'faviconPath'=$3)))
     OR (rec.kind='seo' AND ref.role='seo.social' AND s.projection->>'socialImagePath'=$3))
   LIMIT 1 FOR SHARE OF a,rec,s`,[id,hash,path])).rows[0];
  if(!row)throw new AppError('NOT_FOUND','media.notFound');
  const descriptor=row.variants?.[variant];
  if(!descriptor||!Number.isSafeInteger(descriptor.size)||descriptor.size<=0||descriptor.size>10*1024*1024||!(/^[0-9a-f]{64}$/).test(descriptor.hash))throw new AppError('UNAVAILABLE','media.integrityFailed');
  const data=await storage().get(runtimeEnvironment()+'/'+row.id+'/'+row.content_hash+'/'+variant+'.webp');
  if(data.length!==descriptor.size||createHash('sha256').update(data).digest('hex')!==descriptor.hash)throw new AppError('UNAVAILABLE','media.integrityFailed');
  return {data,etag:'"'+descriptor.hash+'"'};
 });
}
