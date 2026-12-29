import {z} from 'zod';
import type {Locale} from '../i18n';

export const WEBSITE_SECTION_IDS=['hero','work','about','skills','experience','cv','services','contact'] as const;
export const OPTIONAL_WEBSITE_SECTION_IDS=['skills','experience','cv'] as const;
export type WebsiteSectionId=typeof WEBSITE_SECTION_IDS[number];
export type OptionalWebsiteSectionId=typeof OPTIONAL_WEBSITE_SECTION_IDS[number];
const sectionId=z.enum(WEBSITE_SECTION_IDS);
const optionalSection=z.enum(OPTIONAL_WEBSITE_SECTION_IDS);
const text=(max:number)=>z.string().max(max).transform(s=>s.trim());
const imageId=z.uuid().nullable();
const theme=z.enum(['system','light','dark']);
// Reordering is confined to the optional About subsections. Anchor order and mandatory
// entry paths are fixed. Work is visible only when the future P03 content is present.
export const layoutSchema=z.object({order:z.array(sectionId).length(WEBSITE_SECTION_IDS.length),hidden:z.array(optionalSection).max(OPTIONAL_WEBSITE_SECTION_IDS.length)}).strict();
export type LayoutDraft=z.infer<typeof layoutSchema>;
export const blankLayout=():LayoutDraft=>({order:[...WEBSITE_SECTION_IDS],hidden:[]});
export function validateLayout(value:LayoutDraft):Record<string,string>{
 const errors:Record<string,string>={};
 if(new Set(value.order).size!==WEBSITE_SECTION_IDS.length||WEBSITE_SECTION_IDS.some(id=>!value.order.includes(id)))errors.order='Each predefined section must appear exactly once.';
 else if(value.order.slice(0,3).join(',')!=='hero,work,about'||value.order.slice(-2).join(',')!=='services,contact'||value.order.slice(3,-2).some(id=>!OPTIONAL_WEBSITE_SECTION_IDS.includes(id as OptionalWebsiteSectionId)))errors.order='Mandatory identity and entry paths cannot be moved; reorder optional About sections only.';
 if(new Set(value.hidden).size!==value.hidden.length)errors.hidden='Do not repeat hidden sections.';
 return errors;
}
export const publicLayoutSchema=layoutSchema.refine(v=>Object.keys(validateLayout(v)).length===0);
export function websiteLayout(value:unknown):LayoutDraft{const result=publicLayoutSchema.safeParse(value);return result.success?result.data:blankLayout();}
export function moveOptionalSection(value:LayoutDraft,id:OptionalWebsiteSectionId,direction:-1|1):LayoutDraft{
 const from=value.order.indexOf(id),to=from+direction;
 if(from<3||from>5||to<3||to>5)return value;
 const order=[...value.order];[order[from],order[to]]=[order[to]!,order[from]!];return {...value,order};
}
export function toggleOptionalSection(value:LayoutDraft,id:OptionalWebsiteSectionId):LayoutDraft{
 return {...value,hidden:value.hidden.includes(id)?value.hidden.filter(item=>item!==id):[...value.hidden,id]};
}

export const appearanceSchema=z.object({defaultTheme:theme,defaultLocale:z.literal('en'),monogramId:imageId,faviconId:imageId}).strict();
export type AppearanceDraft=z.infer<typeof appearanceSchema>;
export const blankAppearance=():AppearanceDraft=>({defaultTheme:'system',defaultLocale:'en',monogramId:null,faviconId:null});
// Every public media URL is generated from an exact approved asset and verified on every read.
export const websiteImagePathSchema=z.string().regex(/^\/api\/public\/website-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{64}\/(480|960)$/);
export const publicAppearanceSchema=z.object({defaultTheme:theme,defaultLocale:z.literal('en'),monogramPath:websiteImagePathSchema.nullable(),faviconPath:websiteImagePathSchema.nullable()}).strict();
export type PublicAppearance=z.infer<typeof publicAppearanceSchema>;
export function websiteAppearance(value:unknown):PublicAppearance{
 const result=publicAppearanceSchema.safeParse(value);
 return result.success?result.data:{defaultTheme:'system',defaultLocale:'en',monogramPath:null,faviconPath:null};
}

const seoLocale=z.object({title:text(120),description:text(300),socialTitle:text(120),socialDescription:text(300),socialImageAlt:text(300)}).strict();
export const seoSchema=z.object({en:seoLocale,fa:seoLocale,socialImageId:imageId}).strict();
export type SeoDraft=z.infer<typeof seoSchema>;
const blankSeoLocale=()=>({title:'',description:'',socialTitle:'',socialDescription:'',socialImageAlt:''});
export const blankSeo=():SeoDraft=>({en:blankSeoLocale(),fa:blankSeoLocale(),socialImageId:null});
export function validateSeo(value:SeoDraft):Record<string,string>{
 const errors:Record<string,string>={};
 for(const locale of ['en','fa'] as const){
  const v=value[locale];for(const field of ['title','description'] as const)if(!v[field])errors[locale+'.'+field]='Required before publication.';
  if(value.socialImageId&&!v.socialImageAlt)errors[locale+'.socialImageAlt']='Describe the selected image in both languages.';
 }
 for(const field of ['socialTitle','socialDescription'] as const)if(Boolean(value.en[field])!==Boolean(value.fa[field]))errors[(value.en[field]?'fa':'en')+'.'+field]='Provide the corresponding translation or clear both overrides.';
 return errors;
}
export const publicSeoSchema=z.object({title:z.string().min(1).max(120),description:z.string().min(1).max(300),socialTitle:z.string().min(1).max(120),socialDescription:z.string().min(1).max(300),socialImagePath:websiteImagePathSchema.nullable(),socialImageAlt:z.string().max(300)}).strict().refine(v=>!v.socialImagePath||!!v.socialImageAlt);
export type PublicSeo=z.infer<typeof publicSeoSchema>;
export function websiteSeo(value:unknown):PublicSeo|null{const result=publicSeoSchema.safeParse(value);return result.success?result.data:null;}

export const POLICY_IDS=['privacy','terms','consent'] as const;
export type PolicyId=typeof POLICY_IDS[number];
const policyLocale=z.object({title:text(140),summary:text(1000),body:text(12000)}).strict();
const policyPair=z.object({en:policyLocale,fa:policyLocale}).strict();
export const policiesSchema=z.object({privacy:policyPair,terms:policyPair,consent:policyPair,reviewedAccuracy:z.boolean()}).strict();
export type PoliciesDraft=z.infer<typeof policiesSchema>;
const blankPolicyLocale=()=>({title:'',summary:'',body:''});
const blankPolicyPair=()=>({en:blankPolicyLocale(),fa:blankPolicyLocale()});
export const blankPolicies=():PoliciesDraft=>({privacy:blankPolicyPair(),terms:blankPolicyPair(),consent:blankPolicyPair(),reviewedAccuracy:false});
export const hasPolicyText=(value:PoliciesDraft[PolicyId])=>['en','fa'].some(locale=>Object.values(value[locale as Locale]).some(Boolean));
export function validatePolicies(value:PoliciesDraft):Record<string,string>{
 const errors:Record<string,string>={};
 for(const id of POLICY_IDS){
  const pair=value[id];if(!hasPolicyText(pair))continue;
  for(const locale of ['en','fa'] as const){
   for(const field of ['title','body'] as const)if(!pair[locale][field])errors[id+'.'+locale+'.'+field]='Required for both language revisions.';
  }
  if(Boolean(pair.en.summary)!==Boolean(pair.fa.summary))errors[id+'.'+(pair.en.summary?'fa':'en')+'.summary']='Provide the matching summary or clear both.';
 }
 if(!POLICY_IDS.some(id=>hasPolicyText(value[id])))errors.privacy='Enter an actual reviewed policy, terms or consent notice. To withdraw the publication use Archive.';
 if(!value.reviewedAccuracy)errors.reviewedAccuracy='Confirm that the actual wording, bilingual accuracy and processing details were reviewed.';
 return errors;
}
const publishedPolicySchema=z.object({title:z.string().min(1).max(140),summary:z.string().max(1000),body:z.string().min(1).max(12000)}).strict();
export const publicPoliciesSchema=z.object({privacy:publishedPolicySchema.optional(),terms:publishedPolicySchema.optional(),consent:publishedPolicySchema.optional(),effectiveAt:z.iso.datetime(),version:z.number().int().positive()}).strict();
export type PublicPolicies=z.infer<typeof publicPoliciesSchema>;
export function websitePolicies(value:unknown):PublicPolicies|null{const result=publicPoliciesSchema.safeParse(value);return result.success?result.data:null;}
