'use client';
import {useEffect,useId,useRef,useState,type ButtonHTMLAttributes,type InputHTMLAttributes,type TextareaHTMLAttributes,type SelectHTMLAttributes,type ReactNode} from 'react';

export type ButtonVariant='primary'|'secondary'|'ghost'|'danger';
export function Button({variant='secondary',className='',type='button',...rest}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:ButtonVariant}){
 return <button type={type} className={'button '+variant+' '+className} {...rest}/>;
}
export function Panel({children,className=''}:{children:ReactNode;className?:string}){return <section className={'panel '+className}>{children}</section>;}
export function Badge({children,tone='info'}:{children:ReactNode;tone?:'ok'|'warning'|'error'|'info'}){return <span className={'badge '+tone}>{children}</span>;}
export function Status({children,tone='info'}:{children:ReactNode;tone?:'ok'|'warning'|'error'|'info'}){return <div className={'status '+tone} role={tone==='error'?'alert':'status'}>{children}</div>;}
export function PageHeading({title,description,action}:{title:string;description?:string;action?:ReactNode}){return <div className="page-heading"><div className="stack"><h1>{title}</h1>{description&&<p className="muted">{description}</p>}</div>{action}</div>;}
export function EmptyState({title,description,action}:{title:string;description?:string;action?:ReactNode}){return <div className="state-panel" role="status"><h2>{title}</h2>{description&&<p className="muted">{description}</p>}{action}</div>;}
export function ErrorState({title,description,retry,onRetry}:{title:string;description?:string;retry?:string;onRetry?:()=>void}){return <div className="state-panel" role="alert"><h2>{title}</h2>{description&&<p className="muted">{description}</p>}{onRetry&&<Button onClick={onRetry}>{retry??'Try again'}</Button>}</div>;}
export function DataSkeleton({shape='panel',label='Loading'}:{shape?:'panel'|'list'|'form'|'hero';label?:string}){
 return <div className={'skeleton-layout skeleton-'+shape} role="status" aria-label={label} aria-busy="true"><span className="sr-only">{label}</span>{shape==='hero'?<><div className="skeleton skeleton-heading"/><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line medium"/><div className="skeleton skeleton-image"/></>:shape==='list'?Array.from({length:4},(_,i)=><div className="skeleton skeleton-row" key={i}/>):shape==='form'?Array.from({length:3},(_,i)=><div className="skeleton-layout" key={i}><div className="skeleton skeleton-line short"/><div className="skeleton skeleton-row"/></div>):<><div className="skeleton skeleton-heading"/><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line medium"/><div className="skeleton skeleton-line short"/></>}</div>;
}
type FieldBase={label:string;description?:string;error?:string;required?:boolean;className?:string};
type FieldProps=FieldBase&InputHTMLAttributes<HTMLInputElement>;
export function Field({label,description,error,required,id:inputId,className='',...props}:FieldProps){
 const generated=useId(),id=inputId??generated;const ids=[description?id+'-hint':'',error?id+'-error':''].filter(Boolean).join(' ');
 return <div className={'field '+className}><label htmlFor={id}>{label}{required&&<span aria-hidden="true"> *</span>}</label><input {...props} className="input" id={id} required={required} aria-invalid={error?true:undefined} aria-describedby={ids||undefined}/>{description&&<small className="field-description" id={id+'-hint'}>{description}</small>}{error&&<small className="field-error" id={id+'-error'} role="alert">{error}</small>}</div>;
}
export function TextAreaField({label,description,error,required,id:inputId,className='',...props}:FieldBase&TextareaHTMLAttributes<HTMLTextAreaElement>){
 const generated=useId(),id=inputId??generated;const ids=[description?id+'-hint':'',error?id+'-error':''].filter(Boolean).join(' ');
 return <div className={'field '+className}><label htmlFor={id}>{label}{required&&<span aria-hidden="true"> *</span>}</label><textarea {...props} className="textarea" id={id} required={required} aria-invalid={error?true:undefined} aria-describedby={ids||undefined}/>{description&&<small className="field-description" id={id+'-hint'}>{description}</small>}{error&&<small className="field-error" id={id+'-error'} role="alert">{error}</small>}</div>;
}
export function SelectField({label,description,error,required,id:inputId,children,className='',...props}:FieldBase&SelectHTMLAttributes<HTMLSelectElement>){
 const generated=useId(),id=inputId??generated;const ids=[description?id+'-hint':'',error?id+'-error':''].filter(Boolean).join(' ');
 return <div className={'field '+className}><label htmlFor={id}>{label}{required&&<span aria-hidden="true"> *</span>}</label><select {...props} className="select" id={id} required={required} aria-invalid={error?true:undefined} aria-describedby={ids||undefined}>{children}</select>{description&&<small className="field-description" id={id+'-hint'}>{description}</small>}{error&&<small className="field-error" id={id+'-error'} role="alert">{error}</small>}</div>;
}
export function Dialog({open,title,onClose,children,closeLabel='Close',className=''}:{open:boolean;title:string;onClose:()=>void;children:ReactNode;closeLabel?:string;className?:string}){
 const ref=useRef<HTMLDialogElement>(null);const origin=useRef<HTMLElement|null>(null);const heading=useId();
 useEffect(()=>{const d=ref.current;if(!d)return;if(open&&!d.open){origin.current=document.activeElement instanceof HTMLElement?document.activeElement:null;d.showModal();}else if(!open&&d.open){d.close();origin.current?.focus();}},[open]);
 return <dialog ref={ref} className={'core-dialog '+className} aria-labelledby={heading} onCancel={e=>{e.preventDefault();onClose();}} onClose={()=>origin.current?.focus()}><div className="dialog-head"><h2 id={heading}>{title}</h2><Button variant="ghost" className="compact" aria-label={closeLabel} onClick={onClose}>×</Button></div>{children}</dialog>;
}
export function Toast({message,tone='ok',dismissLabel='Dismiss',onDismiss}:{message:string;tone?:'ok'|'error';dismissLabel?:string;onDismiss:()=>void}){
 const [paused,setPaused]=useState(false);
 useEffect(()=>{if(tone==='error'||paused)return;const timer=setTimeout(onDismiss,5000);return()=>clearTimeout(timer);},[onDismiss,paused,tone,message]);
 return <div className="toast-host"><div className={'toast '+tone} role={tone==='error'?'alert':'status'} onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)}><span>{message}</span><Button variant="ghost" className="compact" aria-label={dismissLabel} onClick={onDismiss}>×</Button></div></div>;
}
export function focusInvalidField(container:HTMLElement|Document=document){
 const target=container.querySelector<HTMLElement>('[aria-invalid=true]');target?.focus({preventScroll:false});
}
