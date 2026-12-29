'use client';
import Link from 'next/link';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {DataSkeleton,ErrorState,Panel} from '@/components/core/ui';
import {Icon} from '@/components/core/icons';
import {hydratedControl} from '@/components/core/hydration-control';
import {usePublicSnapshot} from '@/components/core/public-data';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels} from '@/lib/shared/i18n';
import type {PublicProjectCard} from '@/lib/shared/public-profile';
import {orderedProjects,projectPage,PROJECT_PAGE_SIZE} from '@/lib/shared/phase3/discovery';
import {classificationLabel,projectCopy,projectHref,safeProjectImage} from './public-copy';
import {PublicEmpty,PublicSectionHeading} from './public-section-ui';
import '@/styles/phase3-public.css';

const PAGE_SIZE=PROJECT_PAGE_SIZE;
type WorkState={expanded:boolean;query:string;platform:string;status:string;limit:number};
const defaultState=():WorkState=>({expanded:false,query:'',platform:'',status:'',limit:PAGE_SIZE});
type ReturnState={filters:WorkState;scroll:number;rail:number;focus:string};
const returnStates=new Map<Locale,ReturnState>();
// Only local, non-sensitive view state. Published records live in the persistent parent cache.
export function ProjectImage({image,locale,large=false}:{image:PublicProjectCard['cover'];locale:Locale;large?:boolean}){
 const t=projectCopy[locale],url=image?.url??'', [failed,setFailed]=useState(false),classification=classificationLabel(locale,image?.classification);
 useEffect(()=>setFailed(false),[url]);
 return <div className={'project-cover'+(large?' project-cover-large':'')}>
  {image&&safeProjectImage(image.url)&&!failed?<><img src={image.url} alt={image.alt} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>{classification&&<span className="project-media-label">{classification}</span>}</>:<span className="project-cover-empty muted"><Icon name="image" size={30}/>{image?t.unavailableImage:t.noCover}</span>}
 </div>;
}
function ProjectCard({project,locale,flagship=false,onOpen,instance}:{project:PublicProjectCard;locale:Locale;flagship?:boolean;onOpen?:(id:string)=>void;instance:string}){
 const t=projectCopy[locale],key=instance+'-'+project.id;
 return <article className={'project-card panel'+(flagship?' project-card-flagship':'')} data-project-card={project.id}>
  <div className="project-art"><ProjectImage image={project.cover} locale={locale} large={flagship}/></div>
  <div className="project-card-copy stack">
   <div className="row project-meta">{flagship&&<span className="eyebrow">{t.flagship}</span>}<span className={'badge '+(project.status==='completed'?'ok':'info')}>{t[project.status]}</span>{!!project.platforms.length&&<span className="project-platforms">{project.platforms.join(' · ')}</span>}</div>
   <h3><Link href={projectHref(locale,project.slug)} id={key} className="project-card-link" onClick={()=>onOpen?.(key)}>{project.title}</Link></h3>
   <p className="project-summary muted">{project.summary}</p>
   {project.technologies.length>0&&<ul className="project-tech-list" aria-label={t.technologies}>{project.technologies.slice(0,4).map((v,i)=><li key={i}>{v}</li>)}</ul>}
   <Link href={projectHref(locale,project.slug)} className="project-read-link" aria-label={t.caseStudy+' — '+project.title} onClick={()=>onOpen?.(key)}>{t.caseStudy}<Icon name="arrow-right" className="directional-icon"/></Link>
  </div>
 </article>;
}
export function WorkSection({locale}:{locale:Locale}){
 const t=projectCopy[locale],view=usePublicSnapshot(),snapshot=view.snapshot;
 const [filters,setFilters]=useState<WorkState>(defaultState),filtersRef=useRef(filters),[restored,setRestored]=useState(false);
 const rail=useRef<HTMLDivElement>(null);
 // Restore selection/filters and actual scroll only after return from the case route;
 // don't use a persistent browser store or render a different initial SSR state.
 useLayoutEffect(()=>{
  const prior=returnStates.get(locale);
  if(prior){setFilters(prior.filters);filtersRef.current=prior.filters;returnStates.delete(locale);
   // Focus/scroll after the filtered cards render.
   window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{const target=document.getElementById(prior.focus);target?.focus({preventScroll:true});if(rail.current)rail.current.scrollLeft=prior.rail;window.scrollTo({top:prior.scroll,behavior:'instant'});}));
  }
  setRestored(true);
 },[locale]);
 const modify=(changes:Partial<WorkState>)=>setFilters(prev=>{const next={...prev,...changes};filtersRef.current=next;return next;});
 const curation=snapshot?.curation??{flagshipId:null,featuredIds:[],orderedIds:[]};
 const listing=useMemo(()=>orderedProjects(snapshot?.projects??[],curation),[snapshot?.projects,curation]);
 const platforms=useMemo(()=>[...new Set(listing.all.flatMap(p=>p.platforms))].sort((a,b)=>a.localeCompare(b)),[listing]);
 // When a category disappears in a background refresh, don't trap the visitor in a dead filter.
 const platform=platforms.includes(filters.platform)?filters.platform:'';
 useEffect(()=>{if(snapshot&&filters.platform&&!platform)modify({platform:'',limit:PAGE_SIZE});},[snapshot,platform,filters.platform]);
 const page=projectPage(listing.all,{...filters,platform},filters.limit);
 const effectiveFilters={...filters,platform};
 const more=page.next!==null;
 const saveReturn=(focus:string)=>{returnStates.set(locale,{filters:{...filtersRef.current},focus,rail:rail.current?.scrollLeft??0,scroll:window.scrollY});};
 const clear=()=>modify({query:'',platform:'',status:'',limit:PAGE_SIZE});
 const uncuratedPreview=!listing.flagship&&!listing.featured.length?listing.remaining.slice(0,3):[];
 const showResults=filters.expanded&&restored;
 return <section className="section stack-lg work-section public-editorial-section" id="work" aria-labelledby="work-heading"><PublicSectionHeading locale={locale} index="01" title={t.work} titleId="work-heading" description={t.workIntro} action={!!listing.all.length&&<button className="button work-list-toggle" type="button" aria-expanded={filters.expanded} aria-controls="all-projects" onClick={()=>modify({expanded:!filters.expanded})}>{filters.expanded?t.hideAll:t.viewAll}<Icon name={filters.expanded?'minus':'plus'} className="work-toggle-icon"/></button>}/>
  {!snapshot?<Panel>{view.unavailable?<ErrorState title={publicLabels[locale].generalError} retry={publicLabels[locale].retry} onRetry={()=>void view.refresh()}/>:<DataSkeleton shape="list" label={publicLabels[locale].updating}/>}</Panel>:!listing.all.length?<PublicEmpty title={t.none} description={t.noneDescription} kind="work"/>:<>
   {listing.flagship&&<ProjectCard project={listing.flagship} locale={locale} flagship onOpen={saveReturn} instance="flagship"/>}
   {!!(listing.featured.length||uncuratedPreview.length)&&<div className="stack public-featured"><h3 className="public-subheading">{listing.featured.length?t.featured:t.browse}</h3><div className="project-featured-rail" ref={rail} data-featured-rail>{(listing.featured.length?listing.featured:uncuratedPreview).map(p=><ProjectCard key={p.id} project={p} locale={locale} onOpen={saveReturn} instance="featured"/>)}</div></div>}
   <div id="all-projects" hidden={!showResults} className="stack-lg">
    <h3 className="public-subheading">{t.all}</h3>
    <div className="project-filters panel">
     <label className="field"><span className="label">{t.search}</span><input className="input" data-portfolio-hydration-control="true" ref={hydratedControl} type="search" value={filters.query} maxLength={180} placeholder={t.searchHint} onChange={e=>modify({query:e.currentTarget.value,limit:PAGE_SIZE})}/></label>
     <label className="field"><span className="label">{t.platform}</span><select className="select" data-portfolio-hydration-control="true" ref={hydratedControl} value={platform} onChange={e=>modify({platform:e.currentTarget.value,limit:PAGE_SIZE})}><option value="">{t.allPlatforms}</option>{platforms.map(p=><option key={p} value={p}>{p}</option>)}</select></label>
     <label className="field"><span className="label">{t.status}</span><select className="select" data-portfolio-hydration-control="true" ref={hydratedControl} value={filters.status} onChange={e=>modify({status:e.currentTarget.value,limit:PAGE_SIZE})}><option value="">{t.allStatuses}</option><option value="completed">{t.completed}</option><option value="in-development">{t['in-development']}</option></select></label>
     <button className="button" type="button" disabled={!effectiveFilters.query&&!platform&&!filters.status} onClick={clear}>{t.clear}</button>
    </div>
    <p className="small muted" role="status" aria-live="polite">{t.results(page.items.length,page.total)}</p>
    {page.items.length?<div className="project-list">{page.items.map(p=><ProjectCard key={p.id} project={p} locale={locale} onOpen={saveReturn} instance="list"/>)}</div>:<PublicEmpty title={t.noResults} kind="search" action={<button className="button" type="button" onClick={clear}>{t.clear}</button>}/>}
    {more&&<div className="row"><button className="button" type="button" onClick={()=>modify({limit:page.next??filters.limit})}>{t.more}</button></div>}
   </div>
  </>}
 </section>;
}
