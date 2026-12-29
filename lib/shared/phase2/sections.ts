import type {Locale} from '../i18n';
export const sectionKinds=['skills','experience','services','cv','contact','layout','appearance','seo','policies'] as const;
export type SectionKind=typeof sectionKinds[number];
export interface SectionRevision<T extends object>{id:string;sequence:number;content:T;hash:string;createdAt:string;restoredFrom:string|null}
export interface SectionState<T extends object>{kind:SectionKind;id:string|null;version:number;state:'draft'|'published'|'archived';draft:SectionRevision<T>|null;published:SectionRevision<T>|null}
export interface SectionReview<T extends object>{version:number;revision:SectionRevision<T>;receipt:string;issues:Record<string,string>}
export type PublicSectionMap=Partial<Record<SectionKind,unknown>>;
export const sectionActionScope=(kind:SectionKind,action:'publish'|'archive'|'restore',revisionId:string,version:number)=>'section.'+kind+'.'+action+':'+revisionId+':'+version;
export const sectionEndpoint=(kind:SectionKind)=>'/api/admin/sections/'+kind;
export type SectionFieldProps<T extends object>={draft:T;update:(updater:(previous:T)=>T)=>void;disabled:boolean;save?:(draft:T)=>Promise<boolean>;issues:Record<string,string>;base:SectionState<T>;dirty:boolean};
export type SectionPreviewProps<T extends object>={draft:T;locale:Locale};

export interface SectionSummary{kind:SectionKind;id:string;version:number;state:'draft'|'published'|'archived';draftId:string|null;publishedId:string|null;updatedAt:string}
export const sectionLabels:Record<SectionKind,string>={skills:'Skills',experience:'Experience & Education',services:'Services',cv:'CV',contact:'Contact details',layout:'Homepage layout',appearance:'Appearance & language',seo:'SEO & social',policies:'Privacy & terms'};
export function sectionOwnerPath(kind:SectionKind){return '/admin/'+(['layout','appearance','seo','policies'].includes(kind)?'website/':'content/')+kind;}
