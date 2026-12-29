'use client';
import {useRef,useState} from 'react';
import {Button,Field,Panel,Dialog,SelectField,Status,DataSkeleton,ErrorState,EmptyState,Badge,useOwnerResource,useOwnerScope,invalidateOwnerResource} from '@/components/core';
import {api,EditorialError,friendly} from '@/components/editorial/api';
import {blankCv,cvIssues,type CvDraft,type CvFile} from '@/lib/shared/phase2/b';
import type {SectionFieldProps,SectionPreviewProps} from '@/lib/shared/phase2/sections';
import type {Locale} from '@/lib/shared/i18n';
import {SectionEditor} from '../section-editor';
import {ReviewedSuggestion} from './translation';
const localeLabel=(locale:string)=>locale==='fa'?'Dari / دری':'English';
const fileSize=(bytes:number)=>bytes<1024*1024?Math.ceil(bytes/1024)+' KB':(bytes/(1024*1024)).toFixed(1)+' MB';
function errorLabel(e:unknown){const key=e instanceof EditorialError?e.code:'';
 return key==='cv.invalidPdf'?'Choose a readable, non-interactive PDF under 15 MB. Encrypted, active, malformed or unsupported compressed-object PDFs are not accepted. Export an ordinary PDF without links, forms or attachments and try again.':key==='cv.tooLarge'?'PDF files must be 15 MB or less.':key==='cv.fileLimit'?'The private CV library is full. Retain published files and request a reviewed cleanup.':key==='cv.storageUnavailable'||key==='media.storageUnavailable'?'Private file storage is temporarily unavailable. Your previous published CV is unchanged.':key==='cv.notFound'?'This private document is unavailable. Refresh and try again.':friendly(e);
}
function FileActions({id,language}:{id:string;language:Locale}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function open(download=false){setBusy(true);setError('');
  // Open synchronously from the user's click to avoid a blocked asynchronous popup.
  const tab=download?null:window.open('about:blank','_blank');
  if(tab)tab.opener=null;
  try{const paths=await api<{previewPath:string;downloadPath:string}>('/api/admin/cv/'+id+'/ticket');
   const url=(download?paths.downloadPath:paths.previewPath)+'&language='+language;
   if(tab)tab.location.replace(url);else if(download){const a=document.createElement('a');a.href=url;a.download='alisina-sarwari-cv-'+language+'.pdf';a.click()}else setError('The PDF viewer was blocked. Allow popups or use Download private PDF. Your draft has not changed.');
  }catch(e){tab?.close();setError(errorLabel(e))}finally{setBusy(false)}
 }
 return <div className="stack"><div className="row"><Button className="compact" disabled={busy} onClick={()=>void open()}>Open private PDF</Button><Button className="compact" disabled={busy} onClick={()=>void open(true)}>Download private PDF</Button></div>{error&&<Status tone="error">{error}</Status>}</div>;
}
function FileCard({id,language,files}:{id:string|null;language:Locale;files:CvFile[]|undefined}){
 if(!id)return <p className="muted small">No PDF selected.</p>;
 if(!files)return <DataSkeleton shape="panel"/>;
 const file=files.find(f=>f.id===id);if(!file)return <Status tone="warning">Selected file metadata is unavailable; choose a validated PDF.</Status>;
 return <div className="stack"><div className="row between"><strong style={{overflowWrap:'anywhere'}}>{file.filename}</strong><Badge tone="ok">Validated PDF</Badge></div><p className="small muted">{fileSize(file.size)} · {file.pages} {file.pages===1?'page':'pages'} · {localeLabel(language)} · {new Date(file.createdAt).toLocaleDateString('en-GB',{timeZone:'Asia/Kabul'})}</p><FileActions id={id} language={language}/></div>;
}
function PdfPicker({open,onClose,onSelect}:{open:boolean;onClose:()=>void;onSelect:(file:CvFile)=>void}){
 const query=useOwnerResource<CvFile[]>('/api/admin/cv/list'),{scope}=useOwnerScope(),[selected,setSelected]=useState<CvFile|null>(null),[file,setFile]=useState<File|null>(null),[uploading,setUploading]=useState(false),[progress,setProgress]=useState<number|null>(null),[error,setError]=useState(''),request=useRef<XMLHttpRequest|null>(null);
 function close(){request.current?.abort();setSelected(null);setFile(null);setProgress(null);setError('');setUploading(false);onClose()}
 function upload(){if(!file||uploading)return;setError('');
  if(!file.name.toLowerCase().endsWith('.pdf')||file.type!=='application/pdf'||file.size>15*1024*1024){setError('Select a PDF file no larger than 15 MB.');return}
  setUploading(true);setProgress(0);const xhr=new XMLHttpRequest();request.current=xhr;xhr.open('POST','/api/admin/cv/upload');xhr.setRequestHeader('Content-Type','application/pdf');xhr.setRequestHeader('x-file-name',encodeURIComponent(file.name));xhr.responseType='json';
  xhr.upload.onprogress=e=>{if(e.lengthComputable)setProgress(Math.round(e.loaded/e.total*100));};
  xhr.onload=()=>{setUploading(false);request.current=null;if(xhr.status>=200&&xhr.status<300&&xhr.response?.data){setSelected(xhr.response.data);invalidateOwnerResource(scope,'/api/admin/cv/list');void query.refresh();setFile(null);}else setError(errorLabel(new EditorialError(xhr.response?.messageKey??'UNAVAILABLE')))};
  xhr.onerror=()=>{setUploading(false);request.current=null;setError('Upload failed. Your draft and current public file have not changed.')};xhr.onabort=()=>{setUploading(false);request.current=null;setProgress(null);setError('Upload cancelled; no draft pointer was changed.')};xhr.send(file);
 }
 return <Dialog open={open} title="Choose or upload approved CV PDF" onClose={close}><div className="stack"><p className="small muted">PDF only, maximum 15 MB. Validated, non-interactive files stay private until you review and publish a revision.</p>
 <label className="field">Upload new PDF<input type="file" accept="application/pdf,.pdf" disabled={uploading} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);setError('')}}/></label>
 <div className="row"><Button disabled={!file||uploading} onClick={upload}>{uploading?'Uploading…':'Upload & validate'}</Button>{uploading&&<Button variant="danger" onClick={()=>request.current?.abort()}>Cancel upload</Button>}</div>
 {uploading&&<><progress aria-label="PDF upload progress" value={progress??undefined} max={100}/><p className="small muted">{progress===100?'Validating document…':'Uploading document…'}</p></>}
 {error&&<Status tone="error">{error}</Status>}{query.loading&&!query.data?<DataSkeleton shape="list"/>:query.error&&!query.data?<ErrorState title="Unable to load private PDF list" onRetry={()=>void query.refresh()}/>:!query.data?.length&&!selected?<EmptyState title="No validated PDFs yet" description="Upload an approved PDF to select it."/>:<div className="stack">{[...(selected&&!query.data?.some(x=>x.id===selected.id)?[selected]:[]),...(query.data??[])].map(f=><label className="row" key={f.id}><input type="radio" name="cv-selected" checked={selected?.id===f.id} onChange={()=>setSelected(f)}/><span style={{overflowWrap:'anywhere'}}>{f.filename} <span className="muted small">({fileSize(f.size)}, {f.pages} pages)</span></span></label>)}</div>}
 <div className="row"><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!selected||uploading} onClick={()=>{if(selected){onSelect(selected);close()}}}>Use selected PDF</Button></div></div></Dialog>;
}
function CvFields({draft,update,issues,disabled,base}:SectionFieldProps<CvDraft>){
 const files=useOwnerResource<CvFile[]>('/api/admin/cv/list'),[picker,setPicker]=useState<'primaryId'|'secondaryId'|null>(null);
 const primary=draft.primaryLanguage==='fa'?'fa':'en',secondary=primary==='en'?'fa':'en';
 const published=base.published?.content;
 return <><Panel className="stack"><div className="row between"><h3>Current published CV</h3>{published&&<Badge tone="ok">Published revision {base.published?.sequence}</Badge>}</div>{!published?<EmptyState title="No public CV" description="Upload and review an approved PDF before publishing."/>:<div className="form-grid"><div className="stack"><strong>Primary document</strong><FileCard id={published.primaryId} language={published.primaryLanguage==='fa'?'fa':'en'} files={files.data}/></div>{published.secondaryId&&<div className="stack"><strong>Second locale</strong><FileCard id={published.secondaryId} language={published.primaryLanguage==='en'?'fa':'en'} files={files.data}/></div>}</div>}</Panel>
 <Panel className="stack"><h3>Working CV draft</h3><p className="small muted">Replacing or removing associations changes the draft only. No previously published file is deleted.</p>
 <SelectField id="primaryLanguage" label="CV language *" value={draft.primaryLanguage} error={issues.primaryLanguage} disabled={disabled} onChange={e=>update(d=>({...d,primaryLanguage:e.target.value as CvDraft['primaryLanguage'],rightsReviewed:false}))}><option value="">Select actual language</option><option value="en">English</option><option value="fa">Dari / دری</option></SelectField>
 <div className="form-grid">{(['en','fa'] as const).map(l=><div className="stack" key={l}><Field id={'label-'+l} label={localeLabel(l)+' public download label'} lang={l} dir={l==='fa'?'rtl':'ltr'} maxLength={100} value={draft.label[l]} error={issues['label.'+l]} disabled={disabled} onChange={e=>update(d=>({...d,label:{...d.label,[l]:e.target.value}}))}/><ReviewedSuggestion field="cv.label" label="CV label" source={draft.label[l]} target={draft.label[l==='en'?'fa':'en']} from={l} max={100} disabled={disabled} onApply={value=>update(d=>({...d,label:{...d.label,[l==='en'?'fa':'en']:value}}))}/></div>)}</div>
 {(['primaryId','secondaryId'] as const).map((k)=><div className="panel panel-tight stack" key={k}><h3>{k==='primaryId'?'Primary PDF *':'Optional second locale PDF'}</h3>{k==='secondaryId'&&<p className="muted small">Only add a genuine distinct file for the other language. When absent, the public label states the actual primary file language.</p>}<FileCard id={draft[k]} language={k==='primaryId'?primary:secondary} files={files.data}/>{issues[k]&&<Status tone="error">{issues[k]}</Status>}<div className="row"><Button id={k} disabled={disabled} onClick={()=>setPicker(k)}>{draft[k]?'Replace '+(k==='primaryId'?'primary PDF':'second locale PDF'):k==='primaryId'?'Choose / upload PDF':'Add second locale PDF'}</Button>{draft[k]&&<Button variant="danger" disabled={disabled} onClick={()=>{if(window.confirm('Remove this draft association? The published file and stored PDF are retained.'))update(d=>({...d,[k]:null,rightsReviewed:false}))}}>Remove draft PDF</Button>}</div></div>)}
 <label className="row"><input id="rightsReviewed" type="checkbox" checked={draft.rightsReviewed} disabled={disabled} onChange={e=>update(d=>({...d,rightsReviewed:e.target.checked}))}/> I have reviewed these exact files and confirm their rights, actual languages and suitability for public access.</label>{issues.rightsReviewed&&<Status tone="error">{issues.rightsReviewed}</Status>}</Panel>
 <PdfPicker open={!!picker} onClose={()=>setPicker(null)} onSelect={file=>{if(picker)update(d=>({...d,[picker]:file.id,rightsReviewed:false}))}}/></>;
}
function CvPreview({draft,locale}:SectionPreviewProps<CvDraft>){const files=useOwnerResource<CvFile[]>('/api/admin/cv/list');const secondary=locale!==draft.primaryLanguage&&Boolean(draft.secondaryId),id=secondary?draft.secondaryId:draft.primaryId,actual=secondary?(draft.primaryLanguage==='en'?'fa':'en'):draft.primaryLanguage;
 return <div className="stack"><h3>{draft.label[locale]||(locale==='fa'?'رزومه':'CV')}</h3>{!id||!actual?<p className="muted">{locale==='fa'?'رزومه موجود نیست.':'No CV selected.'}</p>:<><p className="small muted">{localeLabel(actual)}</p><FileCard id={id} language={actual} files={files.data}/></>}</div>;
}
export function CvEditor(){return <SectionEditor kind="cv" title="CV" description="Manage approved private PDF files and the current reviewed publication." blank={blankCv} validate={cvIssues} fields={props=><CvFields {...props}/>} preview={props=><CvPreview {...props}/>}/>}
