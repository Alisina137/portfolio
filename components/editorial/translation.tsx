'use client';
import {useEffect,useRef,useState} from 'react';
import {Button,Dialog,Field,TextAreaField,SelectField,Status} from '@/components/core';
import {textFields,type Suggestion,type ProfileField,type EditorialState,type AcceptedTranslation} from '@/lib/shared/editorial';
import {api,friendly} from './api';
type Packet={field:ProfileField;from:'en'|'fa';version:number;sourceHash:string;text:string;engine:string};
export function TranslationDialog({open,state,onClose,onApply}:{open:boolean;state:EditorialState;onClose:()=>void;onApply:(accepted:AcceptedTranslation)=>void}){
 const hasEdits=useRef(false);return <Dialog open={open} title="Review translation suggestion" onClose={()=>{if(!hasEdits.current||confirm('Discard the edited translation suggestion?'))onClose()}}>{open&&<TranslationBody state={state} onClose={onClose} onApply={onApply} hasEdits={hasEdits}/>}</Dialog>
}
function TranslationBody({state,onClose,onApply,hasEdits}:{state:EditorialState;onClose:()=>void;onApply:(accepted:AcceptedTranslation)=>void;hasEdits:React.MutableRefObject<boolean>}){
 const [candidate,setCandidate]=useState('');
 const [field,setField]=useState<ProfileField>('aboutSummary'),[from,setFrom]=useState<'en'|'fa'>('en'),[packet,setPacket]=useState<Packet|null>(null),[manual,setManual]=useState(''),[paste,setPaste]=useState(''),[suggestion,setSuggestion]=useState<Suggestion|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const selection={field,from,version:state.version};
 useEffect(()=>{if(suggestion)setCandidate(suggestion.proposedText)},[suggestion]);
 useEffect(()=>{hasEdits.current=!!suggestion&&candidate!==suggestion.proposedText;return()=>{hasEdits.current=false}},[suggestion,candidate,hasEdits]);
 async function task(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn()}catch(e){setError(friendly(e))}finally{setBusy(false)}}
 const clear=()=>{setPacket(null);setSuggestion(null);setManual('');setPaste('')};
 function download(){
  if(!packet)return;
  const blob=new Blob([JSON.stringify({field:packet.field,from:packet.from,version:packet.version,sourceHash:packet.sourceHash,engine:'manual',sourceText:packet.text,proposedText:''},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='portfolio-translation.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function stageManual(){
  if(!packet)return;
  const input={field:packet.field,from:packet.from,version:packet.version,sourceHash:packet.sourceHash,engine:'manual',proposedText:manual};
  setSuggestion(await api<Suggestion>('/api/admin/translations/import','POST',input));
 }
 async function importJson(){
  const raw=JSON.parse(paste);
  // Export contains sourceText for translation; the server verifies the hash of the saved source, not arbitrary imported text.
  const {field,from,version,sourceHash,engine,proposedText}=raw;
  setSuggestion(await api<Suggestion>('/api/admin/translations/import','POST',{field,from,version,sourceHash,engine,proposedText}));
 }
 async function decide(apply:boolean){
  if(!suggestion)return;
  const result=await api<AcceptedTranslation>('/api/admin/translations/'+suggestion.id+'/'+(apply?'apply':'discard'),'POST',{version:state.version,...(apply?{editedText:candidate}:{})});
  if(apply){onApply(result);onClose()}else setSuggestion(null);
 }
 return <div className="stack"><p className="muted">Suggestions are optional. Your saved source text is verified by its hash. Only an explicit review adds the translation to a new draft; it never publishes.</p>{error&&<Status tone="error">{error}</Status>}
 {!suggestion?<><div className="form-grid"><SelectField label="Field" value={field} onChange={e=>{setField(e.target.value as ProfileField);clear()}} disabled={busy}>{textFields.map(f=><option key={f} value={f}>{f.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())}</option>)}</SelectField><SelectField label="Source language" value={from} onChange={e=>{setFrom(e.target.value as 'en'|'fa');clear()}} disabled={busy}><option value="en">English → Dari</option><option value="fa">Dari → English</option></SelectField></div>
 <div lang={from} dir={from==='fa'?'rtl':'ltr'} className="panel panel-tight"><p>{state.draft?.content[from][field]||'No source text.'}</p></div>
 <div className="row"><Button variant="primary" disabled={busy||!state.draft?.content[from][field]} onClick={()=>void task(async()=>setPacket(await api<Packet>('/api/admin/translations/export','POST',selection)))}>Prepare manual translation</Button><Button disabled={busy||!state.draft?.content[from][field]} onClick={()=>void task(async()=>setSuggestion(await api<Suggestion>('/api/admin/translations/local','POST',selection)))}>Suggest with local Ollama</Button></div>
 {packet&&<div className="stack"><Field label="Current source hash" value={packet.sourceHash} readOnly/><Button className="compact" onClick={download}>Download translation packet</Button><TextAreaField label="Enter proposed translation" lang={from==='en'?'fa':'en'} dir={from==='en'?'rtl':'ltr'} value={manual} onChange={e=>setManual(e.target.value)} maxLength={8000}/><div className="row"><Button disabled={busy||!manual.trim()} onClick={()=>void task(stageManual)}>Review manually entered suggestion</Button></div></div>}
 <details><summary>Import a completed translation packet</summary><div className="stack"><TextAreaField label="Paste completed JSON packet" value={paste} onChange={e=>setPaste(e.target.value)} maxLength={60000}/><Button disabled={!paste.trim()||busy} onClick={()=>void task(importJson)}>Import for review</Button></div></details></>:
 <div className="stack"><Status>Review the proposed value and source before applying.</Status><h3>Source</h3><p lang={suggestion.from} dir={suggestion.from==='fa'?'rtl':'ltr'}>{state.draft?.content[suggestion.from][suggestion.field]}</p><h3>Current target text</h3><p lang={suggestion.from==='en'?'fa':'en'} dir={suggestion.from==='en'?'rtl':'ltr'}>{state.draft?.content[suggestion.from==='en'?'fa':'en'][suggestion.field]||'Empty'}</p><TextAreaField label="Proposed translation (editable)" value={candidate} onChange={e=>setCandidate(e.target.value)} lang={suggestion.from==='en'?'fa':'en'} dir={suggestion.from==='en'?'rtl':'ltr'} maxLength={8000}/><p className="small muted">Source: {suggestion.engine}. Accepting changes only the unsaved target in your working editor. Save the draft separately.</p><div className="row"><Button disabled={busy} onClick={()=>void task(()=>decide(false))}>Discard suggestion</Button><Button disabled={busy||!candidate.trim()} variant="primary" onClick={()=>void task(()=>decide(true))}>Accept into draft</Button></div></div>}
 <div className="row"><Button onClick={()=>{onClose();setTimeout(()=>document.getElementById((from==='en'?'fa':'en')+'-'+field)?.focus(),30)}}>Continue manually</Button><Button onClick={()=>{if(!suggestion||candidate===suggestion.proposedText||confirm('Discard the edited translation suggestion?'))onClose()}}>Close</Button></div></div>
}
