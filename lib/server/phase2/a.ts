import 'server-only';
import type {PoolClient} from 'pg';
import type {SectionDefinition} from './definition';
import type {Locale} from '@/lib/shared/i18n';
import {assetForReference,publicAssetPath} from '../editorial/media';
import {skillsSchema,skillsPublicSchema,experienceSchema,experiencePublicSchema,servicesSchema,servicesPublicSchema,blankSkills,blankExperience,blankServices,validateSkills,validateExperience,validateServices,isVisible,publicSkillsBase,publicExperienceBase,publicServicesBase,type SkillsDraft,type ExperienceDraft,type ServicesDraft,type PublicSkills,type PublicExperience,type PublicServices} from '@/lib/shared/phase2/a';

export async function eligibleSkills(tx:PoolClient,locale:Locale):Promise<Array<{id:string;name:string;category:string}>>{
 const {rows}=await tx.query('SELECT projection FROM portfolio.section_public_snapshots WHERE kind=$1 AND locale=$2',['skills',locale]);
 if(!rows.length||rows[0].projection===null)return [];
 const safe=skillsPublicSchema.parse(rows[0].projection);
 return safe.categories.flatMap(c=>c.skills.map(s=>({id:s.id,name:s.name,category:c.label})));
}
async function verifyReferences(tx:PoolClient,references:Array<{id:string;path:string}>,issues:Record<string,string>){
 const valid=new Map<string,boolean>();
 for(const {id,path} of references){
  if(!valid.has(id)){try{await assetForReference(tx,id,true,'brand');valid.set(id,true)}catch{valid.set(id,false)}}
  if(!valid.get(id))issues[path]='Select a validated image with approved usage rights.';
 }
}
async function validateRelations(tx:PoolClient,records:Array<{id:string;relatedSkillIds:string[]}>,prefix:string,issues:Record<string,string>){
 if(!records.some(r=>r.relatedSkillIds.length))return;
 const eligible=new Set((await eligibleSkills(tx,'en')).map(s=>s.id));
 for(const r of records)if(r.relatedSkillIds.some(id=>!eligible.has(id)))issues[prefix+'.'+r.id+'.relatedSkillIds']='Remove unavailable skills or publish the eligible skill first.';
}
async function localizedRelations(tx:PoolClient,locale:Locale,ids:string[]){
 if(!ids.length)return undefined;
 const items=new Map((await eligibleSkills(tx,locale)).map(s=>[s.id,s]));
 return ids.flatMap(id=>{const item=items.get(id);return item?[{id,name:item.name}]:[]});
}
export const skillsDefinition:SectionDefinition<SkillsDraft,PublicSkills>={
 kind:'skills',schema:skillsSchema,publicSchema:skillsPublicSchema,blank:blankSkills,
 assetReferences:draft=>draft.skills.flatMap(s=>s.icon?[{assetId:s.icon.id,role:'skill_icon'}]:[]),
 publicMediaPaths:projection=>projection.categories.flatMap(c=>c.skills.flatMap(s=>s.iconPath?[s.iconPath]:[])),
 async validate(draft,tx){
  const issues=validateSkills(draft);
  const visibleCategories=new Set(draft.categories.filter(isVisible).map(c=>c.id));
  await verifyReferences(tx,draft.skills.filter(s=>isVisible(s)&&visibleCategories.has(s.categoryId)&&s.icon).map(s=>({id:s.icon!.id,path:'skills.'+s.id+'.icon'})),issues);
  return issues;
 },
 async project(draft,locale,tx){
  const out=publicSkillsBase(draft,locale);
  for(const category of out.categories)for(const skill of category.skills){
   const source=draft.skills.find(s=>s.id===skill.id)!;
   if(source.icon){const asset=await assetForReference(tx,source.icon.id,true,'brand');skill.iconPath=publicAssetPath(asset.id,asset.hash,'480');skill.iconAlt=source.icon.alt[locale]}
  }
  return skillsPublicSchema.parse(out);
 },
};
export const experienceDefinition:SectionDefinition<ExperienceDraft,PublicExperience>={
 kind:'experience',schema:experienceSchema,publicSchema:experiencePublicSchema,blank:blankExperience,
 assetReferences:draft=>draft.entries.flatMap(e=>e.supporting?[{assetId:e.supporting.id,role:'experience_supporting'}]:[]),
 publicMediaPaths:projection=>projection.entries.flatMap(e=>e.supportingPath?[e.supportingPath]:[]),
 async validate(draft,tx){
  const issues=validateExperience(draft);
  const visible=draft.entries.filter(isVisible);
  await verifyReferences(tx,visible.filter(e=>e.supporting).map(e=>({id:e.supporting!.id,path:'entries.'+e.id+'.supporting'})),issues);
  await validateRelations(tx,visible,'entries',issues);
  return issues;
 },
 async project(draft,locale,tx){
  const out=publicExperienceBase(draft,locale);
  for(const entry of out.entries){
   const source=draft.entries.find(e=>e.id===entry.id)!;
   if(source.supporting){const a=await assetForReference(tx,source.supporting.id,true,'brand');entry.supportingPath=publicAssetPath(a.id,a.hash,'960');entry.supportingAlt=source.supporting.alt[locale]}
   entry.relatedSkills=await localizedRelations(tx,locale,source.relatedSkillIds);
  }
  return experiencePublicSchema.parse(out);
 },
};
export const servicesDefinition:SectionDefinition<ServicesDraft,PublicServices>={
 kind:'services',schema:servicesSchema,publicSchema:servicesPublicSchema,blank:blankServices,
 async validate(draft,tx){
  const issues=validateServices(draft);
  await validateRelations(tx,draft.items.filter(isVisible),'items',issues);
  return issues;
 },
 async project(draft,locale,tx){
  const out=publicServicesBase(draft,locale);
  for(const item of out.items)item.relatedSkills=await localizedRelations(tx,locale,draft.items.find(e=>e.id===item.id)!.relatedSkillIds);
  return servicesPublicSchema.parse(out);
 },
};
