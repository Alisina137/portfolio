import {z} from 'zod';

export const publicCurationSchema=z.object({flagshipId:z.uuid().nullable(),featuredIds:z.array(z.uuid()).max(100),orderedIds:z.array(z.uuid()).max(1000)}).strict();
export const curationSchema=publicCurationSchema.refine(value=>{
 const ids=[...(value.flagshipId?[value.flagshipId]:[]),...value.featuredIds,...value.orderedIds];
 return new Set(ids).size===ids.length;
},{message:'Each project must appear in exactly one position.'});
export type PublicCuration=z.infer<typeof publicCurationSchema>;
export type CurationCandidate={id:string;label:string;slug:string;summary:string;cover:{url:string;alt:string}|null;status:'completed'|'in-development'};
export type CurationState={version:number;draft:PublicCuration;published:PublicCuration;eligible:CurationCandidate[];publishedAt:string|null};
export type CurationReview={version:number;draft:PublicCuration;eligible:CurationCandidate[];receipt:string};
export const blankCuration=():PublicCuration=>({flagshipId:null,featuredIds:[],orderedIds:[]});
export function sanitizePublicCuration(raw:unknown,eligibleIds:readonly string[]):PublicCuration{
 const candidate=publicCurationSchema.safeParse(raw),v=candidate.success?candidate.data:blankCuration(),remaining=new Set(eligibleIds);
 const use=(id:string)=>remaining.delete(id);
 const flagshipId=v.flagshipId&&use(v.flagshipId)?v.flagshipId:null;
 const featuredIds=v.featuredIds.filter(use);
 const orderedIds=v.orderedIds.filter(use);
 // Newly eligible/previously unlisted projects never become flagship automatically.
 return {flagshipId,featuredIds,orderedIds:[...orderedIds,...remaining]};
}
export function curationScope(version:number,receipt:string){return 'projects.curation.publish:'+version+':'+receipt}
export function assignCuration(value:PublicCuration,id:string,to:'flagship'|'featured'|'ordered'):PublicCuration{
 const next={flagshipId:value.flagshipId===id?null:value.flagshipId,featuredIds:value.featuredIds.filter(x=>x!==id),orderedIds:value.orderedIds.filter(x=>x!==id)};
 if(to==='flagship'){if(next.flagshipId)next.orderedIds.unshift(next.flagshipId);next.flagshipId=id;}
 else if(to==='featured')next.featuredIds.push(id);
 else next.orderedIds.push(id);
 return next;
}
export function moveCuration(value:PublicCuration,group:'featuredIds'|'orderedIds',id:string,by:-1|1):PublicCuration{
 const list=[...value[group]],index=list.indexOf(id),target=index+by;
 if(index<0||target<0||target>=list.length)return value;
 [list[index],list[target]]=[list[target],list[index]];
 return {...value,[group]:list};
}
