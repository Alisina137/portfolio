import {z} from 'zod';
import type {Locale} from '../i18n';

const uuid=z.uuid();
const pair=(limit:number)=>z.object({en:z.string().trim().max(limit),fa:z.string().trim().max(limit)}).strict();
const text=(limit:number)=>z.string().trim().max(limit);
const dateString=z.union([z.literal(''),z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const date=new Date(v+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===v},'Enter a valid date.')]);
const safeUrl=z.union([z.literal(''),z.string().trim().max(1000).refine(v=>{try{const u=new URL(v);return u.protocol==='https:'&&Boolean(u.hostname)&&!u.username&&!u.password&&!u.port&&!/[\u0000-\u001f\u007f]/.test(v)}catch{return false}},'Use a verified HTTPS link without credentials.')]);
const meta={id:uuid,visible:z.boolean(),archived:z.boolean(),updatedAt:z.iso.datetime()};
const imageReference=z.object({id:uuid,alt:pair(300)}).strict().nullable();
const related=z.array(uuid).max(50).refine(a=>new Set(a).size===a.length,'Duplicate relationships are not allowed.');
export const categorySchema=z.object({...meta,name:pair(120),summary:pair(600)}).strict();
export const proficiencyOptions=['beginner','intermediate','advanced'] as const;
export const skillSchema=z.object({...meta,categoryId:uuid,name:text(120),proficiency:z.enum(['',...proficiencyOptions]),explanation:pair(600),icon:imageReference}).strict();
export const skillsSchema=z.object({categories:z.array(categorySchema).max(100),skills:z.array(skillSchema).max(300)}).strict().superRefine((v,ctx)=>{
 const categoryIds=new Set(v.categories.map(c=>c.id));const ids=[...v.categories,...v.skills].map(x=>x.id);
 if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',path:[],message:'Duplicate content identifiers.'});
 v.skills.forEach((s,i)=>{if(!categoryIds.has(s.categoryId))ctx.addIssue({code:'custom',path:['skills',i,'categoryId'],message:'Choose an existing category.'});else if(!s.archived&&v.categories.find(c=>c.id===s.categoryId)?.archived)ctx.addIssue({code:'custom',path:['skills',i,'categoryId'],message:'Move or archive this skill before archiving its category.'})});
});
export type Category=z.infer<typeof categorySchema>;
export type Skill=z.infer<typeof skillSchema>;
export type SkillsDraft=z.infer<typeof skillsSchema>;
export const experienceKind=['experience','education','credential'] as const;
export const experienceTypes=['','full-time','part-time','contract','internship','freelance','volunteer','other'] as const;
const experienceBase={...meta,title:pair(160),organization:pair(160),location:pair(160),summary:pair(2000),achievements:z.array(pair(600)).max(30),relatedSkillIds:related,supporting:imageReference};
export const experienceEntrySchema=z.discriminatedUnion('kind',[
 z.object({...experienceBase,kind:z.literal('experience'),experienceType:z.enum(experienceTypes),startDate:dateString,endDate:dateString,current:z.boolean()}).strict(),
 z.object({...experienceBase,kind:z.literal('education'),startDate:dateString,endDate:dateString,current:z.boolean()}).strict(),
 z.object({...experienceBase,kind:z.literal('credential'),issueDate:dateString,credentialLink:safeUrl}).strict(),
]);
export const experienceSchema=z.object({entries:z.array(experienceEntrySchema).max(200)}).strict().superRefine((v,ctx)=>{
 const ids=v.entries.map(e=>e.id);if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',path:[],message:'Duplicate content identifiers.'});
 v.entries.forEach((e,i)=>{if(e.kind!=='credential'){if(e.current&&e.endDate)ctx.addIssue({code:'custom',path:['entries',i,'endDate'],message:'Current role or study cannot have an end date.'});if(e.startDate&&e.endDate&&e.startDate>e.endDate)ctx.addIssue({code:'custom',path:['entries',i,'endDate'],message:'End date must not precede start date.'});}});
});
export type ExperienceEntry=z.infer<typeof experienceEntrySchema>;
export type ExperienceDraft=z.infer<typeof experienceSchema>;
export const serviceSchema=z.object({...meta,title:pair(160),summary:pair(2000),deliverables:z.array(pair(600)).max(30),clientContext:pair(1000),relatedSkillIds:related}).strict();
export const servicesSchema=z.object({items:z.array(serviceSchema).max(100)}).strict().superRefine((v,ctx)=>{if(new Set(v.items.map(e=>e.id)).size!==v.items.length)ctx.addIssue({code:'custom',path:[],message:'Duplicate content identifiers.'})});
export type Service=z.infer<typeof serviceSchema>;
export type ServicesDraft=z.infer<typeof servicesSchema>;
export function blankSkills():SkillsDraft{return {categories:[],skills:[]}}
export function blankExperience():ExperienceDraft{return {entries:[]}}
export function blankServices():ServicesDraft{return {items:[]}}
export type Bilingual={en:string;fa:string};
export const bilingualBlank=():Bilingual=>({en:'',fa:''});
export const isVisible=(item:{visible:boolean;archived:boolean})=>item.visible&&!item.archived;
export const normalizeName=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase();
function pairIssues(issues:Record<string,string>,path:string,p:Bilingual,required=false){
 for(const l of ['en','fa'] as const)if(required?!p[l].trim():Boolean(p.en.trim())!==Boolean(p.fa.trim())&&!p[l].trim())issues[path+'.'+l]=required?'Required before publication.':'Provide both languages or leave both blank.';
}
function duplicateIssues<T>(arr:T[],key:(item:T)=>string,path:(item:T,index:number)=>string,issues:Record<string,string>){const seen=new Set<string>();arr.forEach((item,i)=>{const k=normalizeName(key(item));if(!k)return;if(seen.has(k))issues[path(item,i)]='Duplicate name.';seen.add(k)})}
export function validateSkills(draft:SkillsDraft):Record<string,string>{
 const issues:Record<string,string>={};
 const categories=draft.categories.filter(isVisible);
 const skills=draft.skills.filter(s=>isVisible(s)&&categories.some(c=>c.id===s.categoryId));
 categories.forEach(c=>{pairIssues(issues,'categories.'+c.id+'.name',c.name,true);pairIssues(issues,'categories.'+c.id+'.summary',c.summary)});
 for(const locale of ['en','fa'] as const)duplicateIssues(categories,c=>c.name[locale],c=>'categories.'+c.id+'.name.'+locale,issues);
 for(const category of categories)duplicateIssues(skills.filter(s=>s.categoryId===category.id),s=>s.name,s=>'skills.'+s.id+'.name',issues);
 skills.forEach(s=>{const p='skills.'+s.id;if(!s.name.trim())issues[p+'.name']='Required before publication.';pairIssues(issues,p+'.explanation',s.explanation);if(s.icon)pairIssues(issues,p+'.icon.alt',s.icon.alt,true)});
 return issues;
}
export function validateExperience(draft:ExperienceDraft,now=new Date()):Record<string,string>{
 const issues:Record<string,string>={},today=now.toISOString().slice(0,10);
 for(const e of draft.entries.filter(isVisible)){
  const p='entries.'+e.id;pairIssues(issues,p+'.title',e.title,true);pairIssues(issues,p+'.organization',e.organization,true);
  pairIssues(issues,p+'.location',e.location);pairIssues(issues,p+'.summary',e.summary,e.kind!=='credential');
  e.achievements.forEach((r,i)=>pairIssues(issues,p+'.achievements.'+i,r));
  if(e.kind==='credential'){if(e.issueDate&&e.issueDate>today)issues[p+'.issueDate']='Issue date cannot be in the future.'}
  else{
   if(!e.startDate)issues[p+'.startDate']='Enter a known start date before publishing.';
   else if(e.startDate>today)issues[p+'.startDate']='Start date cannot be in the future.';
   if(!e.current&&!e.endDate)issues[p+'.endDate']='Enter the known end date or mark as current.';
   if(e.current&&e.endDate)issues[p+'.endDate']='Current role or study cannot have an end date.';
   if(e.startDate&&e.endDate&&e.endDate<e.startDate)issues[p+'.endDate']='End date must not precede start date.';
   if(e.endDate&&e.endDate>today)issues[p+'.endDate']='End date cannot be in the future.';
  }
  if(e.supporting)pairIssues(issues,p+'.supporting.alt',e.supporting.alt,true);
 }
 return issues;
}
export function validateServices(draft:ServicesDraft):Record<string,string>{
 const issues:Record<string,string>={};
 const items=draft.items.filter(isVisible);
 items.forEach(e=>{const p='items.'+e.id;pairIssues(issues,p+'.title',e.title,true);pairIssues(issues,p+'.summary',e.summary,true);pairIssues(issues,p+'.clientContext',e.clientContext);e.deliverables.forEach((r,i)=>pairIssues(issues,p+'.deliverables.'+i,r))});
 for(const locale of ['en','fa'] as const)duplicateIssues(items,e=>e.title[locale],e=>'items.'+e.id+'.title.'+locale,issues);
 return issues;
}
const publicImage=z.string().regex(/^\/api\/public\/media\/[0-9a-f-]{36}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i);
const publicRelated=z.array(z.object({id:uuid,name:text(120)}).strict()).max(50);
export const skillsPublicSchema=z.object({categories:z.array(z.object({id:uuid,label:text(120),summary:text(600).optional(),skills:z.array(z.object({id:uuid,name:text(120),description:text(600).optional(),proficiency:z.enum(proficiencyOptions).optional(),iconPath:publicImage.optional(),iconAlt:text(300).optional()}).strict()).max(300)}).strict()).max(100)}).strict();
export const experiencePublicSchema=z.object({entries:z.array(z.object({id:uuid,kind:z.enum(experienceKind),title:text(160),organization:text(160),startDate:dateString.optional(),endDate:dateString.optional(),issueDate:dateString.optional(),current:z.boolean(),experienceType:z.enum(experienceTypes).optional(),location:text(160).optional(),summary:text(2000).optional(),achievements:z.array(text(600)).max(30),credentialLink:safeUrl.optional(),supportingPath:publicImage.optional(),supportingAlt:text(300).optional(),relatedSkills:publicRelated.optional()}).strict()).max(200)}).strict();
export const servicesPublicSchema=z.object({items:z.array(z.object({id:uuid,title:text(160),summary:text(2000),deliverables:z.array(text(600)).max(30),clientContext:text(1000).optional(),relatedSkills:publicRelated.optional()}).strict()).max(100)}).strict();
export type PublicSkills=z.infer<typeof skillsPublicSchema>;
export type PublicExperience=z.infer<typeof experiencePublicSchema>;
export type PublicServices=z.infer<typeof servicesPublicSchema>;
export function publicSkillsBase(d:SkillsDraft,l:Locale):PublicSkills{
 return {categories:d.categories.filter(isVisible).map(c=>({id:c.id,label:c.name[l],summary:c.summary[l]||undefined,skills:d.skills.filter(s=>isVisible(s)&&s.categoryId===c.id).map(s=>({id:s.id,name:s.name,description:s.explanation[l]||undefined,proficiency:s.proficiency||undefined}))}))};
}
export function publicExperienceBase(d:ExperienceDraft,l:Locale):PublicExperience{
 return {entries:d.entries.filter(isVisible).map(e=>({id:e.id,kind:e.kind,title:e.title[l],organization:e.organization[l],current:e.kind==='credential'?false:e.current,...(e.kind==='credential'?{issueDate:e.issueDate||undefined,credentialLink:e.credentialLink||undefined}:{startDate:e.startDate||undefined,endDate:e.endDate||undefined,...(e.kind==='experience'?{experienceType:e.experienceType||undefined}:{})}),location:e.location[l]||undefined,summary:e.summary[l]||undefined,achievements:e.achievements.map(a=>a[l]).filter(Boolean)}))};
}
export function publicServicesBase(d:ServicesDraft,l:Locale):PublicServices{
 return {items:d.items.filter(isVisible).map(e=>({id:e.id,title:e.title[l],summary:e.summary[l],deliverables:e.deliverables.map(a=>a[l]).filter(Boolean),clientContext:e.clientContext[l]||undefined}))};
}
