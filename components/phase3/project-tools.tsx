'use client';
import {useEffect,useMemo,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {Icon,type IconName,Badge,Button,DataSkeleton,Dialog,EmptyState,ErrorState,Field,PageHeading,Panel,SelectField,Status,useOwnerResource,useOwnerScope,invalidateOwnerResource} from '@/components/core';
import {api,friendly} from '@/components/editorial/api';
import {MediaPicker} from '@/components/editorial/media-picker';
import {PrivateMediaImage} from '@/components/editorial/private-image';
import {ReauthDialog} from '@/components/auth/reauth';
import {assetClassifications,type AssetDetails,type AssetKind,type AssetPage} from '@/lib/shared/editorial';
import {assignCuration,moveCuration,curationScope,type CurationState,type CurationReview,type CurationCandidate,type PublicCuration} from '@/lib/shared/phase3/curation';
import {importFields,repositoryIdentity,type ImportField,type ImportReview} from '@/lib/shared/phase3/github-import';

const root='/api/admin/project-tools';
const curationPath=root+'/curation';
const importPath=root+'/import';
const mediaPath='/api/admin/media/list';
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const classificationLabel=(s:string)=>s.replaceAll('_',' ');
export function ProjectToolsNav(){
 const path=usePathname(),tabs=[{path:'/admin/projects',label:'All projects',icon:'projects' as IconName},{path:'/admin/projects/new',label:'New project',icon:'plus' as IconName},{path:'/admin/projects/import',label:'Import GitHub metadata',icon:'import' as IconName},{path:'/admin/projects/curation',label:'Featured projects',icon:'featured' as IconName},{path:'/admin/projects/media',label:'Media library',icon:'image' as IconName}];
 const active=tabs.slice(1).find(t=>path===t.path||path.startsWith(t.path+'/'))?.path??'/admin/projects';
 return <nav className="row" aria-label="Project management">{tabs.map(t=><Link key={t.path} className={'button '+(active===t.path?'primary':'ghost')} href={t.path} aria-current={active===t.path?'page':undefined}><Icon name={t.icon}/>{t.label}</Link>)}</nav>
}


function CurationOrder({value,projects}:{value:PublicCuration;projects:CurationCandidate[]}){
 const byId=new Map(projects.map(p=>[p.id,p]));
 const card=(id:string,large=false)=>{const item=byId.get(id);return item?<article key={id} className={'panel stack '+(large?'':'panel-tight')}><div className="row"><Badge>{item.status==='completed'?'Completed':'In development'}</Badge>{large&&<Badge tone="ok">Flagship</Badge>}</div>{item.cover?<img src={item.cover.url} alt={item.cover.alt} loading="lazy" className={large?'editorial-detail-image':'editorial-thumbnail'}/>:<p className="small muted">No approved cover image.</p>}<strong>{item.label}</strong>{large&&<p>{item.summary}</p>}</article>:null};
 return <div className="stack"><div className="stack"><h3>Flagship</h3>{value.flagshipId?card(value.flagshipId,true):<p className="muted">No flagship selected.</p>}</div><div className="stack"><h3>Featured projects</h3>{value.featuredIds.length?<div className="card-grid editorial-media-grid">{value.featuredIds.map(id=>card(id))}</div>:<p className="muted">No supporting featured projects.</p>}</div><div className="stack"><h3>Remaining project order</h3>{value.orderedIds.length?<ol>{value.orderedIds.map(id=>{const p=byId.get(id);return p?<li key={id}>{p.label} <Badge>{p.status==='completed'?'Completed':'In development'}</Badge></li>:null})}</ol>:<p className="muted">No additional projects.</p>}</div></div>
}

export function ProjectCuration(){
 const resource=useOwnerResource<CurationState>(curationPath),{scope}=useOwnerScope();
 const [base,setBase]=useState<CurationState|null>(null),[draft,setDraft]=useState<PublicCuration|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState(''),[review,setReview]=useState<CurationReview|null>(null),[reauth,setReauth]=useState<CurationReview|null>(null),[confirmed,setConfirmed]=useState(false);
 const dirty=base&&draft&&!equal(base.draft,draft);
 const stale=!!base&&!!resource.data&&resource.data.version>base.version;
 const accept=(v:CurationState)=>{setBase(v);setDraft(v.draft);setReview(null);setReauth(null);setConfirmed(false)};
 useEffect(()=>{if(resource.data&&(!base||!dirty)&&!review&&!reauth&&!busy&&resource.data.version>=(base?.version??-1)){setBase(resource.data);setDraft(resource.data.draft)}},[resource.data,base?.version,dirty,busy,review,reauth]);
 async function save(){
  if(!base||!draft)return;setBusy(true);setError('');setStatus('');
  try{accept(await api<CurationState>(curationPath,'PATCH',{version:base.version,curation:draft}));setStatus('Curation draft saved privately. Public order has not changed.');invalidateOwnerResource(scope,curationPath);void resource.refresh()}catch(e){setError(friendly(e))}finally{setBusy(false)}
 }
 async function preview(){
  if(!base||dirty||stale)return;setBusy(true);setError('');setStatus('');
  try{setReview(await api<CurationReview>(curationPath+'/review','POST',{version:base.version}));setConfirmed(false)}catch(e){setError(friendly(e))}finally{setBusy(false)}
 }
 async function publish(proof:string){
  if(!reauth)return;const r=reauth;setReauth(null);setBusy(true);setError('');setStatus('');
  try{const result=await api<{state:CurationState;generation:string}>(curationPath+'/publish','POST',{version:r.version,receipt:r.receipt,proof,confirmed:true});accept(result.state);setStatus('Reviewed project order published successfully.');invalidateOwnerResource(scope);void resource.refresh()}catch(e){setError(friendly(e))}finally{setBusy(false)}
 }
 const candidates=base?.eligible??[],byId=new Map(candidates.map(p=>[p.id,p]));
 function placement(id:string,to:'flagship'|'featured'|'ordered'){if(draft){setDraft(assignCuration(draft,id,to));setStatus('')}}
 function renderList(group:'featuredIds'|'orderedIds',heading:string){
  const list=draft?.[group]??[];
  return <Panel><div className="stack"><h2>{heading}</h2>{!list.length?<p className="muted">No projects in this placement.</p>:list.map((id,index)=>{const item=byId.get(id);return item?<div className="row between" key={id}><div className="stack"><Link href={'/admin/projects/'+id}>{item.label}</Link><Badge>{item.status==='completed'?'Completed':'In development'}</Badge></div><div className="row"><Button aria-label={'Move '+item.label+' up'} disabled={busy||index===0} onClick={()=>draft&&setDraft(moveCuration(draft,group,id,-1))}>↑</Button><Button aria-label={'Move '+item.label+' down'} disabled={busy||index===list.length-1} onClick={()=>draft&&setDraft(moveCuration(draft,group,id,1))}>↓</Button><Button onClick={()=>placement(id,'flagship')} disabled={busy}>Make flagship</Button><Button onClick={()=>placement(id,group==='featuredIds'?'ordered':'featured')} disabled={busy}>{group==='featuredIds'?'Move to remaining':'Feature'}</Button></div></div>:null})}</div></Panel>
 }
 return <div className="stack"><PageHeading title="Featured projects" description="Choose one flagship, compact featured cards and the remaining project order. Only current published projects are eligible."/>{status&&<Status tone="ok">{status}</Status>}{error&&<Status tone="error">{error}</Status>}{resource.loading&&!base?<Panel><DataSkeleton shape="list"/></Panel>:resource.error&&!base?<ErrorState title="Project order unavailable" onRetry={()=>void resource.refresh()}/>:base&&draft&&<>
 {stale&&<Status tone="warning">Project eligibility or order changed in another tab. Reload the latest version before saving. <Button onClick={()=>{if(resource.data)accept(resource.data)}}>Load latest</Button></Status>}
 {!candidates.length?<Panel><EmptyState title="No published projects yet" description="Complete and publish an actual project before curating the homepage." action={<Link className="button primary" href="/admin/projects/new">Create a project</Link>}/></Panel>:<><Panel><div className="stack"><h2>Flagship project</h2>{draft.flagshipId&&byId.get(draft.flagshipId)?<div className="row between"><strong>{byId.get(draft.flagshipId)!.label}</strong><Button disabled={busy} onClick={()=>placement(draft.flagshipId!,'ordered')}>Remove flagship placement</Button></div>:<p className="muted">Choose a flagship from the eligible lists below.</p>}</div></Panel>{renderList('featuredIds','Featured projects')}{renderList('orderedIds','Remaining project order')}</>}
 <Panel><div className="stack"><h2>Publication</h2><p className="muted small">Saving a draft does not alter the public site. Review the exact arrangement and confirm identity before publishing. Newly published projects remain in the remaining list; archiving withdraws their placement.</p><div className="row"><Badge tone={dirty?'warning':'ok'}>{dirty?'Unsaved placement changes':'Draft saved'}</Badge>{base.publishedAt&&<Badge>Published order exists</Badge>}</div><div className="row"><Button onClick={()=>{if(base)accept(base)}} disabled={busy||!dirty}>Discard unsaved changes</Button><Button variant="primary" onClick={()=>void save()} disabled={busy||!dirty||stale}>Save draft order</Button><Button onClick={()=>void preview()} disabled={busy||!!dirty||stale||equal(base.draft,base.published)}>Review & publish order</Button></div></div></Panel>
 <details className="panel"><summary>Current published order</summary><CurationOrder value={base.published} projects={candidates}/></details>
 </>}
 <Dialog open={!!review} title="Review exact project order" onClose={()=>{setReview(null);setConfirmed(false)}}>{review&&<div className="stack"><CurationOrder value={review.draft} projects={review.eligible}/><label className="row"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed the exact flagship, featured and remaining placements.</label><div className="row"><Button onClick={()=>setReview(null)}>Cancel</Button><Button variant="primary" disabled={!confirmed} onClick={()=>{setReauth(review);setReview(null)}}>Confirm publication</Button></div></div>}</Dialog>{reauth&&<ReauthDialog scope={curationScope(reauth.version,reauth.receipt)} onClose={()=>setReauth(null)} onProof={p=>void publish(p)}/>}</div>
}

const fieldsLabels:Record<ImportField,string>={title:'Repository name → English project title',summary:'Repository description → English summary',language:'Primary language → Technology',repositoryLink:'Public GitHub repository link'};
export function GitHubMetadataImport(){
 const [repository,setRepository]=useState(''),[review,setReview]=useState<ImportReview|null>(null),[selected,setSelected]=useState<ImportField[]>([]),[reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const {scope}=useOwnerScope(),router=useRouter();
 const valid=!!repositoryIdentity(repository);
 async function lookup(e:FormEvent){
  e.preventDefault();if(!valid)return;setBusy(true);setError('');
  try{const next=await api<ImportReview>(importPath+'/lookup','POST',{repository});setReview(next);setSelected([]);setReviewed(false)}catch(e){setError(friendly(e))}finally{setBusy(false)}
 }
 async function create(){
  if(!review||!reviewed||!selected.length)return;setBusy(true);setError('');
  try{const project=await api<{id:string}>(importPath+'/create','POST',{receipt:review.receipt,fields:selected,confirmed:true});invalidateOwnerResource(scope);router.push('/admin/projects/'+project.id)}catch(e){setError(friendly(e));setBusy(false)}
 }
 const value=(f:ImportField)=>f==='title'?review?.metadata.title:f==='summary'?review?.metadata.summary:f==='language'?review?.metadata.language:review?.metadata.repositoryUrl;
 const m=review?.metadata;
 return <div className="stack"><PageHeading title="Import public GitHub metadata" description="Optional metadata import into a new private draft. No GitHub credentials, repository write access or source code is requested."/><Panel><form className="stack" onSubmit={e=>void lookup(e)}><Field label="Public repository" value={repository} onChange={e=>setRepository(e.target.value)} placeholder="owner/repository or https://github.com/owner/repository" maxLength={220} required description="Only the exact public GitHub repository metadata API is used. Private, redirected or invalid addresses are not imported."/><div className="row"><Button variant="primary" type="submit" disabled={!valid||busy}>{busy?'Working…':'Look up public metadata'}</Button><Link className="button secondary" href="/admin/projects/new">Continue manually</Link></div>{repository&&!valid&&<Status tone="warning">Use a GitHub owner/repository identifier or its exact HTTPS URL.</Status>}{error&&<Status tone="error">{error}</Status>}</form></Panel>
 {m&&review&&<Panel><div className="stack"><h2>Review retrieved metadata: {m.repository}</h2><p className="muted small">Choose exactly the fields to copy. No Dari text, project status, outcomes, media or unsupported claims are inferred. Complete and review the draft before any publication.</p>{importFields.map(f=><label className="panel panel-tight stack" key={f}><span className="row"><input type="checkbox" checked={selected.includes(f)} disabled={busy||!value(f)} onChange={e=>{setSelected(v=>e.target.checked?[...v,f]:v.filter(x=>x!==f));setReviewed(false)}}/><strong>{fieldsLabels[f]}</strong></span><span className="small">{value(f)||'Not provided by GitHub'}</span></label>)}<label className="row"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={busy}/>I reviewed these selected public fields for accuracy. Create a private draft only.</label><div className="row"><Button variant="primary" onClick={()=>void create()} disabled={busy||!reviewed||!selected.length}>Create selected draft</Button><Button onClick={()=>{setReview(null);setSelected([]);setReviewed(false)}} disabled={busy}>Cancel review</Button></div></div></Panel>}
 </div>
}

type Filter={kind:'all'|AssetKind;state:'active'|'all'|'validated'|'staging'|'blocked'|'retired';classification:string;q:string};
const noFilter:Filter={kind:'all',state:'active',classification:'all',q:''};
export function ProjectMediaLibrary(){
 const [input,setInput]=useState<Filter>(noFilter),[filter,setFilter]=useState<Filter>(noFilter),[page,setPage]=useState(0),[picker,setPicker]=useState(false),[kind,setKind]=useState<AssetKind>('project');
 const router=useRouter();const url=useMemo(()=>mediaPath+'?'+new URLSearchParams({...filter,page:String(page)}).toString(),[filter,page]);
 const data=useOwnerResource<AssetPage>(url);const items=data.data?.items??[];
 function apply(e:FormEvent){e.preventDefault();setFilter({...input});setPage(0)}
 function clear(){setInput({...noFilter});setFilter({...noFilter});setPage(0)}
 return <div className="stack"><PageHeading title="Media library" description="Private, validated images for projects and other approved portfolio sections. Public access exists only through current published references."/><Panel><form className="stack" onSubmit={apply}><div className="form-grid"><Field label="Search media" type="search" value={input.q} maxLength={120} onChange={e=>setInput({...input,q:e.target.value})}/><SelectField label="Asset context" value={input.kind} onChange={e=>setInput({...input,kind:e.target.value as Filter['kind']})}><option value="all">All contexts</option><option value="project">Project</option><option value="portrait">Portrait</option><option value="brand">Brand / supporting content</option></SelectField><SelectField label="Asset classification" value={input.classification} onChange={e=>setInput({...input,classification:e.target.value})}><option value="all">All classifications</option>{assetClassifications.map(c=><option key={c} value={c}>{classificationLabel(c)}</option>)}</SelectField><SelectField label="Asset status" value={input.state} onChange={e=>setInput({...input,state:e.target.value as Filter['state']})}><option value="active">Active / not archived</option><option value="all">All states</option><option value="validated">Validated</option><option value="staging">Pending upload</option><option value="blocked">Blocked</option><option value="retired">Archived</option></SelectField></div><div className="row"><Button variant="primary" type="submit">Apply filters</Button><Button icon="close" onClick={clear}>Clear filters</Button><Button onClick={()=>void data.refresh()}>Refresh</Button></div></form></Panel>
 <Panel><div className="row"><SelectField label="Upload context" value={kind} onChange={e=>setKind(e.target.value as AssetKind)}><option value="project">Project</option><option value="portrait">Portrait</option><option value="brand">Brand / supporting image</option></SelectField><Button variant="primary" onClick={()=>setPicker(true)}>Upload private image</Button></div></Panel>
 {data.loading?<Panel><DataSkeleton shape="list"/></Panel>:data.error&&!data.data?<ErrorState title="Media library unavailable" onRetry={()=>void data.refresh()}/>:!items.length?<Panel><EmptyState title={filter.state==='retired'?'No archived images match':'No media matches this view'} description="Choose another filter or upload a reviewed image. No sample media is generated."/></Panel>:<><div className="card-grid editorial-media-grid">{items.map(a=><Panel className="panel-tight" key={a.id}><div className="stack">{a.previewPath&&<PrivateMediaImage assetId={a.id} alt={a.altEn||a.label} className="editorial-thumbnail"/>}<h3>{a.label}</h3><div className="row"><Badge tone={a.state==='validated'?'ok':a.state==='blocked'?'error':'warning'}>{a.state==='retired'?'Archived':a.state}</Badge><Badge>{classificationLabel(a.classification)}</Badge></div><p className="small muted">{a.kind} · {a.width&&a.height?a.width+' × '+a.height:'No validated dimensions'} · {a.referenceCount} revision reference{a.referenceCount!==1?'s':''}</p><Link className="button secondary" href={'/admin/projects/media/'+a.id}>Review details</Link></div></Panel>)}</div><div className="row"><Button disabled={!data.data||data.data.page===0} onClick={()=>setPage(Math.max(0,(data.data?.page??0)-1))}>Previous</Button><span>Page {(data.data?.page??0)+1} of {Math.max(1,Math.ceil((data.data?.total??0)/(data.data?.pageSize??12)))}</span><Button disabled={!data.data||(data.data.page+1)*data.data.pageSize>=data.data.total} onClick={()=>setPage((data.data?.page??0)+1)}>Next</Button></div></>}
 <MediaPicker open={picker} kind={kind} initialMode="upload" onClose={()=>{setPicker(false);void data.refresh()}} onSelect={(asset:AssetDetails)=>{setPicker(false);router.push('/admin/projects/media/'+asset.id)}}/></div>
}
