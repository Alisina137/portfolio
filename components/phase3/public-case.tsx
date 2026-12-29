'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useId,useRef,useState} from 'react';
import type {Locale} from '@/lib/shared/i18n';
import {skillsPublicSchema,servicesPublicSchema} from '@/lib/shared/phase2/a';
import type {PublicProject} from '@/lib/shared/phase3/projects';
import {usePublicSnapshot} from '@/components/core/public-data';
import {EmptyState,Panel} from '@/components/core/ui';
import {classificationLabel,projectCopy,projectHref,safeProjectImage,safeProjectUrl} from './public-copy';
import {PublicSectionHeading} from './public-section-ui';
import '@/styles/phase3-public.css';

type Picture={id:string;url:string;alt:string;heading?:string;description?:string;classification?:string};
function fullImage(url:string){return url.replace(/\/(480|960)$/,'/1600');}
function ActualImage({image,locale,large=false,retryable=false}:{image:Picture;locale:Locale;large?:boolean;retryable?:boolean}){
 const t=projectCopy[locale],source=large?fullImage(image.url):image.url;
 const [failure,setFailure]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{setFailure(false);setAttempt(0)},[source]);
 const url=attempt?source+'?retry='+attempt:source;
 if(!safeProjectImage(source)||failure)return <div className="case-image-status muted" role="status"><span>{t.unavailableImage}</span>{retryable&&safeProjectImage(source)&&<button type="button" className="button compact" onClick={()=>{setAttempt(v=>v+1);setFailure(false)}}>{t.retryImage}</button>}</div>;
 return <img className="case-image" key={url} src={url} alt={image.alt} decoding="async" loading={large?'eager':'lazy'} onError={()=>setFailure(true)}/>;
}
function Gallery({pictures,active,setActive,locale,origin}:{pictures:Picture[];active:number|null;setActive:(n:number|null)=>void;locale:Locale;origin:React.RefObject<HTMLElement|null>}){
 const t=projectCopy[locale],ref=useRef<HTMLDialogElement>(null),heading=useId(),caption=useId(),[zoom,setZoom]=useState(false),zoomViewport=useRef<HTMLDivElement>(null);
 const open=active!==null,picture=active===null?null:pictures[active];
 function restore(){const target=origin.current;origin.current=null;target?.focus({preventScroll:true});}
 useEffect(()=>{const d=ref.current;if(!d)return;if(open&&!d.open)d.showModal();else if(!open&&d.open){d.close();restore()}},[open]);
 useEffect(()=>{setZoom(false);zoomViewport.current?.scrollTo({left:0,top:0,behavior:'instant'})},[active]);
 const step=(delta:number)=>{if(active===null)return;const n=active+delta;if(n>=0&&n<pictures.length){setZoom(false);setActive(n)}};
 return <dialog className="core-dialog project-gallery-dialog" ref={ref} aria-labelledby={heading} aria-describedby={caption} onCancel={e=>{e.preventDefault();setActive(null)}} onClose={restore} onKeyDown={e=>{
  if(zoom&&e.target===zoomViewport.current)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step((e.key==='ArrowRight'?1:-1)*(locale==='fa'?-1:1))}
 }}>
  <div className="dialog-head"><h2 id={heading}>{t.gallery}</h2><button type="button" className="button compact ghost" autoFocus onClick={()=>setActive(null)} aria-label={t.closeGallery}>×</button></div>
  {picture&&active!==null&&<div className="stack"><p className="small muted" role="status">{t.imagePosition(active+1,pictures.length)}</p>
   <div ref={zoomViewport} className={'gallery-viewport'+(zoom?' zoomed':'')} tabIndex={zoom?0:undefined} role={zoom?'region':undefined} aria-label={zoom?t.zoomOut:undefined}><ActualImage key={picture.id} image={picture} locale={locale} large={zoom} retryable/></div>
   <div className="stack" id={caption}><strong>{picture.heading||picture.alt}</strong>{classificationLabel(locale,picture.classification)&&<span className="small muted">{classificationLabel(locale,picture.classification)}</span>}{picture.description&&<p className="case-text">{picture.description}</p>}</div>
   {pictures.length>1&&<div className="row" role="group" aria-label={locale==='fa'?'تصویر را انتخاب کنید':'Choose image thumbnail'}>{pictures.map((p,i)=><button key={p.id} className="button compact" type="button" aria-label={t.imagePosition(i+1,pictures.length)+' — '+p.alt} aria-pressed={active===i} onClick={()=>{setZoom(false);setActive(i)}}><img src={p.url} alt="" width={48} height={36} style={{objectFit:'cover',maxWidth:'100%',height:'auto'}} loading="lazy"/></button>)}</div>}
   <div className="row between"><button className="button compact" type="button" disabled={active===0} onClick={()=>step(-1)}>{t.previous}</button><button className="button compact" type="button" aria-pressed={zoom} onClick={()=>setZoom(v=>!v)}>{zoom?t.zoomOut:t.zoomIn}</button>{zoom&&<button className="button compact" type="button" onClick={()=>{setZoom(false);zoomViewport.current?.scrollTo({left:0,top:0,behavior:'instant'})}}>{locale==='fa'?'تنظیم مجدد بزرگنمایی':'Reset zoom'}</button>}<button className="button compact" type="button" disabled={active===pictures.length-1} onClick={()=>step(1)}>{t.next}</button></div>
  </div>}
 </dialog>;
}
export function PublicCaseStudy({initial,locale}:{initial:PublicProject;locale:Locale}){
 const t=projectCopy[locale],view=usePublicSnapshot(),router=useRouter(),firstGeneration=useRef(view.snapshot?.generation),lastRefreshedGeneration=useRef(view.snapshot?.generation),[selection,setSelection]=useState<number|null>(null),origin=useRef<HTMLElement|null>(null);
 // A direct route has already read the current approved revision on the server.
 // Only a successfully refreshed later generation may replace/withdraw it.
 const snapshot=view.snapshot,changed=!!snapshot&&!!firstGeneration.current&&snapshot.generation!==firstGeneration.current;
 const eligible=!!snapshot?.projects.some(p=>p.id===initial.id);
 const project=changed&&!eligible?null:initial;
 useEffect(()=>{
  if(!snapshot)return;
  if(!firstGeneration.current)firstGeneration.current=snapshot.generation;
  if(!lastRefreshedGeneration.current){lastRefreshedGeneration.current=snapshot.generation;return;}
  if(lastRefreshedGeneration.current!==snapshot.generation&&eligible){lastRefreshedGeneration.current=snapshot.generation;router.refresh();}
 },[snapshot,eligible,router]);
 const pictures:Picture[]=project?[...(project.cover?[{id:'cover',...project.cover}]:[]),...project.walkthrough,...project.gallery]:[];
 const openPicture=(id:string,e:React.MouseEvent<HTMLButtonElement>)=>{const i=pictures.findIndex(p=>p.id===id);if(i<0)return;origin.current=e.currentTarget;setSelection(i)};
 const skillResult=skillsPublicSchema.safeParse(snapshot?.sections.skills),serviceResult=servicesPublicSchema.safeParse(snapshot?.sections.services);
 const skills=skillResult.success?skillResult.data.categories.flatMap(c=>c.skills):[];
 const services=serviceResult.success?serviceResult.data.items:[];
 const eligibleProjects=snapshot?.projects??[];
 const back=<Link className="case-back button ghost" href={'/'+locale+'#work'}>{locale==='fa'?'→':'←'} {t.back}</Link>;
 if(!project)return <div className="stack-lg">{back}<Panel><EmptyState title={t.caseUnavailable}/></Panel></div>;
 const details=(['overview','problem','role','features','architecture','challenges','outcomes'] as const).filter(k=>!!project[k]?.trim());
 const relatedSkills=skills.filter(s=>project.related.skills.includes(s.id)),relatedServices=services.filter(s=>project.related.services.includes(s.id));
 const relatedProjects=eligibleProjects.filter(p=>project.related.projects.includes(p.id)&&p.id!==project.id);
 const links=project.links.filter(l=>safeProjectUrl(l.url));
 return <article className="case-study stack-lg" data-case-study={project.id}>
  <div className="row">{back}</div>
  <header className={'case-title panel stack-lg'+(project.cover?' case-title-has-cover':'')}><div className="case-title-copy stack-lg"><span className="eyebrow case-kicker">{locale==='fa'?'جزئیات پروژه':'Project case study'}</span>
   <div className="row"><span className={'badge '+(project.status==='completed'?'ok':'info')}>{t[project.status]}</span>{project.platforms.map(v=><span className="badge" key={v}>{v}</span>)}</div>
   <h1>{project.title}</h1><p className="case-intro">{project.summary}</p>
   {project.technologies.length>0&&<div className="stack"><span className="small muted">{t.technologies}</span><ul className="project-tech-list" aria-label={t.technologies}>{project.technologies.map((v,i)=><li key={i}>{v}</li>)}</ul></div>}
   </div>{project.cover&&<div className="stack case-title-art"><button type="button" className="case-image-button case-cover-button" aria-label={t.viewImage+' — '+project.cover.alt} onClick={e=>openPicture('cover',e)}><ActualImage image={{id:'cover',...project.cover}} locale={locale}/><span className="image-action-label" aria-hidden="true">{t.viewImage}</span></button>{classificationLabel(locale,project.cover.classification)&&<span className="small muted">{classificationLabel(locale,project.cover.classification)}</span>}</div>}
  </header>
  {(details.length>0||project.walkthrough.length>0)&&<nav className="case-reading-nav" aria-label={locale==='fa'?'راهنمای مطالعه':'Case study sections'}>{details.map(k=><a key={k} href={'#case-'+k}>{t[k]}</a>)}{!!project.walkthrough.length&&<a href="#walkthrough">{t.walkthrough}</a>}</nav>}
  {!!details.length&&<div className="case-story">{details.map(k=><section key={k} id={'case-'+k} className="panel stack case-story-section"><h2>{t[k]}</h2><p className="case-text">{project[k]}</p></section>)}</div>}
  {!!project.walkthrough.length&&<section className="stack-lg section" id="walkthrough" aria-labelledby="walkthrough-title"><PublicSectionHeading locale={locale} title={t.walkthrough} titleId="walkthrough-title" description={locale==='fa'?'مدارک تصویری منتشرشده، گام به گام.':'Explore the published visual evidence, step by step.'}/><ol className="case-walkthrough">{project.walkthrough.map((block,index)=><li className={'panel walkthrough-row'+(index%2===1?' walkthrough-reverse':'')} key={block.id} data-walkthrough-row={index}>
   <button type="button" className="case-image-button walkthrough-image" aria-label={t.viewImage+' — '+block.alt} onClick={e=>openPicture(block.id,e)}><ActualImage image={block} locale={locale}/><span className="image-action-label" aria-hidden="true">{t.viewImage}</span></button>
   <div className="walkthrough-description stack"><span className="eyebrow" aria-hidden="true">{String(index+1).padStart(2,'0')}</span>{block.heading&&<h3>{block.heading}</h3>}{classificationLabel(locale,block.classification)&&<span className="small muted">{classificationLabel(locale,block.classification)}</span>}<p className="case-text">{block.description}</p></div>
  </li>)}</ol></section>}
  {!!project.gallery.length&&<section className="section stack-lg" aria-labelledby="case-gallery-title"><PublicSectionHeading locale={locale} title={t.gallery} titleId="case-gallery-title"/><div className="case-gallery-grid">{project.gallery.map(image=><figure className="panel panel-tight stack" key={image.id}><button type="button" className="case-image-button" aria-label={t.viewImage+' — '+image.alt} onClick={e=>openPicture(image.id,e)}><ActualImage image={image} locale={locale}/></button>{(image.heading||image.description||image.classification)&&<figcaption className="stack">{classificationLabel(locale,image.classification)&&<span className="small muted">{classificationLabel(locale,image.classification)}</span>}{image.heading&&<strong>{image.heading}</strong>}{image.description&&<p className="small case-text">{image.description}</p>}</figcaption>}</figure>)}</div></section>}
  {links.length>0&&<section className="panel stack" aria-labelledby="case-links-heading"><h2 id="case-links-heading">{t.links}</h2><div className="row">{links.map((link,i)=><a className="button" key={i} href={link.url} target="_blank" rel="noopener noreferrer">{link.label} <span aria-hidden="true">↗</span></a>)}</div></section>}
  {!!relatedSkills.length&&<section className="panel stack"><h2>{t.relatedSkills}</h2><div className="row">{relatedSkills.map(s=><Link className="badge" key={s.id} href={'/'+locale+'#skill-'+s.id}>{s.name}</Link>)}</div></section>}
  {!!relatedServices.length&&<section className="panel stack"><h2>{t.relatedServices}</h2><div className="row">{relatedServices.map(s=><Link className="badge" key={s.id} href={'/'+locale+'#service-'+s.id}>{s.title}</Link>)}</div></section>}
  {!!relatedProjects.length&&<section className="panel stack"><h2>{t.relatedProjects}</h2><div className="related-projects">{relatedProjects.map(p=><Link className="button" key={p.id} href={projectHref(locale,p.slug)}>{p.title} <span aria-hidden="true">{locale==='fa'?'←':'→'}</span></Link>)}</div></section>}
  <section className="panel stack case-inquiry-card" aria-labelledby="case-inquiry"><h2 id="case-inquiry">{locale==='fa'?'گفتگو درباره این پروژه':'Discuss this project'}</h2><p className="muted">{locale==='fa'?'برای پرسش درباره کار مشابه، پیام بفرستید یا درخواست مشاوره کنید.':'Ask about similar work or request a free consultation.'}</p><div className="row"><Link className="button primary" href={'/'+locale+'?contactProject='+encodeURIComponent(project.id)+'#contact'}>{locale==='fa'?'ارسال پیام':'Send a message'}</Link><Link className="button" href={'/'+locale+'/book?project='+encodeURIComponent(project.id)}>{locale==='fa'?'رزرو مشاوره':'Book a consultation'}</Link></div></section>
  <Gallery pictures={pictures} active={selection!==null&&selection<pictures.length?selection:null} setActive={setSelection} locale={locale} origin={origin}/>
 </article>;
}
