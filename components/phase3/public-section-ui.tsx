import type {ReactNode} from 'react';
import type {Locale} from '@/lib/shared/i18n';

type HeadingProps={locale:Locale;index?:string;title:string;titleId?:string;description?:string;action?:ReactNode;level?:'h2'|'h3'};
/** Shared portfolio editorial heading: section identity, hierarchy and actions have a stable layout. */
export function PublicSectionHeading({locale,index,title,titleId,description,action,level='h2'}:HeadingProps){
 const Tag=level;
 return <div className="public-section-heading" lang={locale}><div className="public-section-label">
  {index&&<span className="public-section-index" aria-hidden="true"><span dir="ltr">{index}</span><span className="public-index-line"/></span>}
  <div className="public-section-text"><Tag id={titleId}>{title}</Tag>{description&&<p className="muted">{description}</p>}</div>
 </div>{action&&<div className="public-section-action">{action}</div>}</div>;
}
type EmptyProps={title:string;description?:string;kind?:'work'|'profile'|'skills'|'experience'|'cv'|'services'|'contact'|'search';action?:ReactNode;compact?:boolean};
function EmptyGlyph({kind='work'}:{kind?:EmptyProps['kind']}){
 return <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
 {kind==='profile'?<><circle cx="12" cy="7" r="3"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></>:kind==='contact'?<><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></>:kind==='skills'?<><path d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-13-4 16"/></>:kind==='cv'?<><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/></>:kind==='experience'?<><path d="M5 5h14M5 12h14M5 19h14"/><circle cx="3" cy="5" r=".7"/><circle cx="3" cy="12" r=".7"/><circle cx="3" cy="19" r=".7"/></>:kind==='services'?<><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></>:kind==='search'?<><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></>:<><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M7 13h5m-5 3h9"/></>}
 </svg>;
}
/** Honest missing-content state, without manufacturing projects, claims or evidence. */
export function PublicEmpty({title,description,kind,action,compact=false}:EmptyProps){
 return <div className={'public-quiet-empty'+(compact?' public-quiet-empty-compact':'')} role="status"><span className="public-quiet-icon"><EmptyGlyph kind={kind}/></span><div className="public-quiet-copy"><h3>{title}</h3>{description&&<p className="muted">{description}</p>}</div>{action&&<div className="public-quiet-action">{action}</div>}</div>;
}
