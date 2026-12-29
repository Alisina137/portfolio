import {z} from 'zod';
import type {SectionKind} from './phase2/sections';
const field=(max:number)=>z.string().max(max).transform(v=>v.trim());
export const locales=['en','fa'] as const;
export const fieldLimits={displayName:120,professionalTitle:160,heroIntroduction:1200,aboutSummary:2000,longerNarrative:8000,location:150,availabilityLabel:180,availabilityDescription:600,strengths:2000,portraitAlt:300} as const;
export type ProfileField=keyof typeof fieldLimits;
export const textFields=Object.keys(fieldLimits) as ProfileField[];
const localizedShape={
 displayName:field(120),professionalTitle:field(160),heroIntroduction:field(1200),aboutSummary:field(2000),
 longerNarrative:field(8000),location:field(150),availabilityLabel:field(180),availabilityDescription:field(600),strengths:field(2000),portraitAlt:field(300)
};
export const localizedProfileSchema=z.object(localizedShape).strict();
export const profileDraftSchema=z.object({en:localizedProfileSchema,fa:localizedProfileSchema,availability:z.enum(['','available','limited','not_available']),portraitId:z.uuid().nullable(),brandId:z.uuid().nullable().default(null)}).strict();
export type ProfileDraft=z.infer<typeof profileDraftSchema>;
export const requiredFields=['displayName','professionalTitle','heroIntroduction','aboutSummary'] as const;
export function blankProfile():ProfileDraft {
 const blank=Object.fromEntries(textFields.map(k=>[k,''])) as Record<ProfileField,string>;
 return {en:{...blank},fa:{...blank},availability:'',portraitId:null,brandId:null};
}
export function validationIssues(content:ProfileDraft):Record<string,string>{
 const issues:Record<string,string>={};
 for(const locale of locales){
  const data=content[locale];
  for(const field of requiredFields)if(!data[field].trim())issues[locale+'.'+field]='Required before publication.';
  if(content.portraitId&&!data.portraitAlt.trim())issues[locale+'.portraitAlt']='Describe the selected portrait before publishing.';
 }
 for(const k of ['longerNarrative','location','strengths','availabilityLabel','availabilityDescription'] as const) {
  if(Boolean(content.en[k])!==Boolean(content.fa[k]))issues[(content.en[k]?'fa':'en')+'.'+k]='Provide the matching language or leave both blank.';
 }
 if(!content.availability&&(content.en.availabilityLabel||content.fa.availabilityLabel||content.en.availabilityDescription||content.fa.availabilityDescription))issues.availability='Select an availability status or clear both descriptions.';
 return issues;
}
export type Revision={id:string;sequence:number;content:ProfileDraft;hash:string;createdAt:string;restoredFrom:string|null;events?:string[]};
export type EditorialState={id:string|null;version:number;state:'draft'|'published'|'archived';draft:Revision|null;published:Revision|null};
export type AssetKind='portrait'|'brand'|'project';
export const assetClassifications=['portrait_photo','concept_illustration','reviewed_still','project_screenshot','project_diagram','project_cover'] as const;
export type AssetDetails={id:string;label:string;labelFa:string;classification:typeof assetClassifications[number];altEn:string;altFa:string;captionEn:string;captionFa:string;references?:Array<{recordId:string;revisionId:string;sequence:number;published:boolean;draft:boolean;sectionKind?:SectionKind;projectReference?:boolean}>;kind:AssetKind;rights:string;state:'validated'|'staging'|'blocked'|'retired';version:number;size:number|null;width:number|null;height:number|null;createdAt:string;referenceCount:number;previewPath:string|null};
export type AssetPage={items:AssetDetails[];total:number;page:number;pageSize:number};
export type Suggestion={id:string;field:ProfileField;from:'en'|'fa';sourceHash:string;proposedText:string;engine:string};
export const sourcePacketSchema=z.object({field:z.enum(textFields as [ProfileField,...ProfileField[]]),from:z.enum(locales),version:z.number().int().positive(),sourceHash:z.string().regex(/^[0-9a-f]{64}$/),text:z.string().max(8000),engine:z.string().trim().min(1).max(80)}).strict();
export const importSuggestionSchema=sourcePacketSchema.omit({text:true}).extend({proposedText:z.string().trim().min(1).max(8000)}).strict();

export type AcceptedTranslation={version:number;field:ProfileField;target:'en'|'fa';value:string};
