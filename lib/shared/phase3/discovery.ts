import {normalizeSearch} from '../i18n';
import type {PublicProjectCard} from '../public-profile';

export type CurationView={flagshipId:string|null;featuredIds:string[];orderedIds:string[]};
export type ProjectFilters={query:string;platform:string;status:string};
export const PROJECT_PAGE_SIZE=12;

export function orderedProjects(projects:PublicProjectCard[],curation:CurationView){
 const byId=new Map(projects.map(p=>[p.id,p]));
 const seen=new Set<string>();
 function collect(ids:string[]){return ids.flatMap(id=>{const p=byId.get(id);if(!p||seen.has(id))return [];seen.add(id);return [p]});}
 const flagship=collect(curation.flagshipId?[curation.flagshipId]:[])[0];
 const featured=collect(curation.featuredIds);
 const remaining=collect([...curation.orderedIds,...projects.map(p=>p.id)]);
 return {flagship,featured,remaining,all:[...(flagship?[flagship]:[]),...featured,...remaining]};
}
export function matchesProject(p:PublicProjectCard,{query,platform,status}:ProjectFilters){
 const needle=normalizeSearch(query);
 return (!platform||p.platforms.includes(platform))&&(!status||p.status===status)&&(!needle||normalizeSearch([p.title,p.summary,...p.technologies,...p.platforms].join(' ')).includes(needle));
}
export function projectPage(projects:PublicProjectCard[],filters:ProjectFilters,limit:number){
 const filtered=projects.filter(p=>matchesProject(p,filters));
 const end=Math.max(PROJECT_PAGE_SIZE,Math.floor(limit));
 return {items:filtered.slice(0,end),total:filtered.length,next:filtered.length>end?end+PROJECT_PAGE_SIZE:null};
}
