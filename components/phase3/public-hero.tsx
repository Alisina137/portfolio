'use client';
import Link from 'next/link';
import {useState,useMemo} from 'react';
import type {Locale} from '@/lib/shared/i18n';
import {skillsPublicSchema} from '@/lib/shared/phase2/a';
import {usePublicSnapshot} from '@/components/core/public-data';
import {orderedProjects} from '@/lib/shared/phase3/discovery';
import {projectCopy,projectHref} from './public-copy';
import '@/styles/phase3-public.css';
type Node={id:string;label:string;kind:'skill'|'project';description?:string;href:string};
export function EvidenceHero({locale,children}:{locale:Locale;children:React.ReactNode}){
 const {snapshot}=usePublicSnapshot(),t=projectCopy[locale];
 const nodes=useMemo(()=>{
  const skills=skillsPublicSchema.safeParse(snapshot?.sections.skills);
  const skillNodes:Node[]=skills.success?skills.data.categories.flatMap(c=>c.skills.map(s=>({id:'skill-'+s.id,label:s.name,kind:'skill' as const,description:s.description,href:'#skill-'+s.id}))).slice(0,2):[];
  const projects=orderedProjects(snapshot?.projects??[],snapshot?.curation??{flagshipId:null,featuredIds:[],orderedIds:[]});
  const projectNodes:Node[]=projects.all.slice(0,2).map(p=>({id:'project-'+p.id,label:p.title,kind:'project',description:p.summary,href:projectHref(locale,p.slug)}));
  return [...skillNodes,...projectNodes];
 },[snapshot,locale]);
 const [selected,setSelected]=useState<string|null>(null);
 const active=nodes.find(n=>n.id===selected);
 return <div className={'evidence-hero'+(nodes.length?' has-evidence':'')}>
  <div className="evidence-core">{children}</div>
  {!!nodes.length&&<div className="evidence-controls stack">
   <h2 className="eyebrow"><span className="evidence-label-line" aria-hidden="true"/>{t.exploreEvidence}</h2>
   <div className="evidence-nodes" aria-label={t.exploreEvidence}>{nodes.map(n=><button type="button" key={n.id} className="evidence-node" aria-pressed={active?.id===n.id} onClick={()=>setSelected(v=>v===n.id?null:n.id)}><span className="evidence-node-dot" aria-hidden="true"/><span className="stack"><span className="evidence-kind">{t[n.kind]}</span><strong>{n.label}</strong></span></button>)}</div>
   <div className="evidence-description" aria-live="polite">{active?<><span className="small muted">{active.description||active.label}</span> <Link href={active.href} className="evidence-action">{t.openEvidence} <span aria-hidden="true">{locale==='fa'?'←':'→'}</span></Link></>:<p className="small muted">{t.selectEvidence}</p>}</div>
  </div>}
 </div>;
}
