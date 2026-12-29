import {z} from 'zod';
const publicAssetPathSchema=z.string().regex(/^\/api\/public\/media\/[0-9a-f-]{36}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i);
import type {SectionRevision,SectionReview} from '../phase2/sections';
const text=(limit:number)=>z.string().trim().max(limit);
const pair=(limit:number)=>z.object({en:text(limit),fa:text(limit)}).strict();
const uuid=z.uuid();
const ids=z.array(uuid).max(50).refine(a=>new Set(a).size===a.length,'Duplicate selections.');
export const projectStatuses=['completed','in-development'] as const;
export const projectPlatforms=['Web','Android','iOS','Desktop','Backend','Other'] as const;
export const projectSlugSchema=z.string().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/,'Use lowercase English letters, numbers and single hyphens.');
const slugDraft=z.union([z.literal(''),projectSlugSchema]);
const safeUrl=z.string().trim().max(1000).refine(v=>{try{const u=new URL(v);return u.protocol==='https:'&&Boolean(u.hostname)&&!u.username&&!u.password&&!u.port&&!/[\u0000-\u0020\u007f]/.test(v)&&!u.hostname.endsWith('.local')&&!u.hostname.endsWith('.internal')&&u.hostname.includes('.')&&!/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)&&!u.hostname.includes(':')&&!/(^|\.)localhost\.?$/i.test(u.hostname)}catch{return false}},'Use a verified public HTTPS link without credentials.');
const allowedUrl=z.union([z.literal(''),safeUrl]);
export const projectMediaClassification=z.enum(['portrait_photo','concept_illustration','reviewed_still','project_screenshot','project_diagram','project_cover']);
export type ProjectMediaClassification=z.infer<typeof projectMediaClassification>;
const cover=z.object({assetId:uuid,alt:pair(300),classification:projectMediaClassification.optional()}).strict().nullable();
const step=z.object({id:uuid,assetId:uuid.nullable(),classification:projectMediaClassification.optional(),heading:pair(160),description:pair(3000),alt:pair(300)}).strict();
const link=z.object({label:pair(120),url:allowedUrl,verified:z.boolean()}).strict();
const uniqueText=(max:number,size:number)=>z.array(text(size)).max(max).refine(a=>new Set(a.map(v=>v.toLowerCase())).size===a.length&&a.every(v=>v.length>0),'Duplicate or empty value.');
const relations=z.object({skills:ids,services:ids,projects:ids}).strict();
export const projectContentSchema=z.object({
 slug:slugDraft,status:z.enum(projectStatuses),platforms:uniqueText(12,80),title:pair(160),summary:pair(600),
 overview:pair(8000),problem:pair(8000),role:pair(8000),features:pair(8000),architecture:pair(8000),challenges:pair(8000),outcomes:pair(8000),technologies:uniqueText(40,100),cover,
 walkthrough:z.array(step).max(60),gallery:z.array(step).max(60),links:z.array(link).max(12),related:relations,
}).strict().superRefine((v,ctx)=>{
 const ids=[...v.walkthrough,...v.gallery].map(s=>s.id);if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',path:['walkthrough'],message:'Duplicate media block identifiers.'});
 const urls=v.links.filter(l=>safeUrl.safeParse(l.url).success).map(l=>new URL(l.url).href);if(new Set(urls).size!==urls.length)ctx.addIssue({code:'custom',path:['links'],message:'Do not duplicate links.'});
});
export type ProjectContent=z.infer<typeof projectContentSchema>;
export type ProjectStep=z.infer<typeof step>;
export type ProjectStatus=typeof projectStatuses[number];
export const projectTextFields=['overview','problem','role','features','architecture','challenges','outcomes'] as const;
export const projectTextLabels:Record<typeof projectTextFields[number],string>={overview:'Overview',problem:'Problem',role:'My role',features:'Features',architecture:'Architecture',challenges:'Challenges',outcomes:'Outcomes'};
export function blankPair(){return {en:'',fa:''};}
export function blankProject():ProjectContent{return {slug:'',status:'in-development',platforms:[],title:blankPair(),summary:blankPair(),overview:blankPair(),problem:blankPair(),role:blankPair(),features:blankPair(),architecture:blankPair(),challenges:blankPair(),outcomes:blankPair(),technologies:[],cover:null,walkthrough:[],gallery:[],links:[],related:{skills:[],projects:[],services:[]}};}
export function blankProjectStep(id:string):ProjectStep{return {id,assetId:null,heading:blankPair(),description:blankPair(),alt:blankPair()};}
export function validateProject(d:ProjectContent){
 const issues:Record<string,string>={};
 const paired=(name:string,p:{en:string;fa:string},required=false)=>{
  for(const l of ['en','fa'] as const)if((required||Boolean(p.en.trim())!==Boolean(p.fa.trim()))&&!p[l].trim())issues[name+'.'+l]=required?'Required before publication.':'Provide both languages or leave both empty.';
 };
 if(!projectSlugSchema.safeParse(d.slug).success)issues.slug='Choose a valid unique project slug.';
 paired('title',d.title,true);paired('summary',d.summary,true);
 for(const f of projectTextFields)paired(f,d[f],['overview','problem','role'].includes(f));
 if(!d.platforms.length)issues.platforms='Choose at least one actual platform.';
 if(d.cover)paired('cover.alt',d.cover.alt,true);
 for(const key of ['walkthrough','gallery'] as const)d[key].forEach(s=>{
  const p=key+'.'+s.id;if(!s.assetId)issues[p+'.assetId']='Select a validated project image.';
  paired(p+'.heading',s.heading);paired(p+'.description',s.description,key==='walkthrough');paired(p+'.alt',s.alt,true);
 });
 d.links.forEach((l,i)=>{const p='links.'+i;paired(p+'.label',l.label,true);if(!l.url)issues[p+'.url']='Provide a verified public HTTPS link or remove this row.';if(!l.verified)issues[p+'.verified']='Confirm this link is accurate, public and safe to share.'});
 return issues;
}
const localizedText=z.string().trim().max(8000);
const publicCover=z.object({url:publicAssetPathSchema,alt:text(300).min(1),classification:projectMediaClassification.optional()}).strict();
const publicStep=publicCover.extend({id:uuid,heading:text(160),description:text(3000)}).strict();
export const publicProjectSchema=z.object({id:uuid,slug:projectSlugSchema,status:z.enum(projectStatuses),platforms:uniqueText(12,80),title:text(160).min(1),summary:text(600).min(1),overview:localizedText.min(1),problem:localizedText.min(1),role:localizedText.min(1),features:localizedText,architecture:localizedText,challenges:localizedText,outcomes:localizedText,technologies:uniqueText(40,100),cover:publicCover.nullable(),walkthrough:z.array(publicStep.extend({description:text(3000).min(1)})).max(60),gallery:z.array(publicStep).max(60),links:z.array(z.object({label:text(120).min(1),url:safeUrl}).strict()).max(12),related:relations}).strict();
export type PublicProject=z.infer<typeof publicProjectSchema>;
export function sanitizePublicProjects(raw:unknown,eligibleSkills:ReadonlySet<string>,eligibleServices:ReadonlySet<string>):PublicProject[]{
 if(!Array.isArray(raw))return [];
 const seen=new Set<string>(),slugs=new Set<string>(),safe:PublicProject[]=[];
 for(const item of raw){const p=publicProjectSchema.safeParse(item);if(!p.success||seen.has(p.data.id)||slugs.has(p.data.slug))continue;seen.add(p.data.id);slugs.add(p.data.slug);safe.push(p.data);}
 return safe.map(p=>({...p,related:{skills:p.related.skills.filter(id=>eligibleSkills.has(id)),services:p.related.services.filter(id=>eligibleServices.has(id)),projects:p.related.projects.filter(id=>id!==p.id&&seen.has(id))}}));
}
export type ProjectRevision=SectionRevision<ProjectContent>;
export type ProjectState={id:string;version:number;state:'draft'|'published'|'archived';draft:ProjectRevision|null;published:ProjectRevision|null};
export type ProjectReview=SectionReview<ProjectContent>;
export type ProjectListItem={id:string;version:number;state:ProjectState['state'];title:string;titleFa:string;slug:string;status:ProjectStatus;draftId:string|null;publishedId:string|null;updatedAt:string};
export const projectActionScope=(id:string,action:'publish'|'archive'|'restore',revisionId:string,version:number)=>'project.'+action+':'+id+':'+revisionId+':'+version;
export type RelationsChoices={skills:{id:string;label:string}[];services:{id:string;label:string}[];projects:{id:string;label:string}[]};
