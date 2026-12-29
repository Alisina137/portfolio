import type {ReactNode} from 'react';
import type {Locale} from '@/lib/shared/i18n';
import {Icon,type IconName} from '@/components/core/icons';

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
const emptyIcons:Record<NonNullable<EmptyProps['kind']>,IconName>={work:'projects',profile:'profile',skills:'skills',experience:'experience',cv:'cv',services:'services',contact:'contact',search:'search'};
function EmptyGlyph({kind='work'}:{kind?:EmptyProps['kind']}){return <Icon name={emptyIcons[kind]} size={24}/>}
/** Honest missing-content state, without manufacturing projects, claims or evidence. */
export function PublicEmpty({title,description,kind,action,compact=false}:EmptyProps){
 return <div className={'public-quiet-empty'+(compact?' public-quiet-empty-compact':'')} role="status"><span className="public-quiet-icon"><EmptyGlyph kind={kind}/></span><div className="public-quiet-copy"><h3>{title}</h3>{description&&<p className="muted">{description}</p>}</div>{action&&<div className="public-quiet-action">{action}</div>}</div>;
}
