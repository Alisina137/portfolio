'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Icon,type IconName,Badge,Button,DataSkeleton,ErrorState,Field,Panel,PageHeading,SelectField,Status,TextAreaField,useOwnerResource} from '@/components/core';
import {MediaPicker} from '@/components/editorial/media-picker';
import {PrivateMediaImage} from '@/components/editorial/private-image';
import type {EditorialState} from '@/lib/shared/editorial';
import type {Locale,Theme} from '@/lib/shared/i18n';
import type {SectionFieldProps,SectionPreviewProps,PublicSectionMap} from '@/lib/shared/phase2/sections';
import {blankLayout,blankAppearance,blankSeo,blankPolicies,validateLayout,validateSeo,validatePolicies,moveOptionalSection,toggleOptionalSection,OPTIONAL_WEBSITE_SECTION_IDS,POLICY_IDS,hasPolicyText,type LayoutDraft,type AppearanceDraft,type SeoDraft,type PoliciesDraft,type WebsiteSectionId,type OptionalWebsiteSectionId,type PolicyId} from '@/lib/shared/phase2/c';
import {SectionEditor} from './section-editor';
import '@/styles/editorial.css';
import '@/styles/website.css';

const tabs=[{path:'layout',label:'Homepage layout',icon:'layout' as IconName},{path:'appearance',label:'Appearance & language',icon:'appearance' as IconName},{path:'seo',label:'SEO & social',icon:'seo' as IconName},{path:'analytics',label:'Analytics',icon:'analytics' as IconName},{path:'policies',label:'Privacy & terms',icon:'privacy' as IconName}];
export function WebsiteTabs({children}:{children:React.ReactNode}){
 const pathname=usePathname();
 return <div className="stack"><PageHeading title="Website" description="Manage the approved presentation, branding, search metadata and policies."/><nav aria-label="Website sections" className="row">{tabs.map(t=><Link key={t.path} href={'/admin/website/'+t.path} aria-current={pathname==='/admin/website/'+t.path?'page':undefined} className={'button '+(pathname==='/admin/website/'+t.path?'primary':'ghost')}><Icon name={t.icon}/>{t.label}</Link>)}</nav>{children}</div>;
}

const sectionLabels:Record<Locale,Record<WebsiteSectionId,string>>={
 en:{hero:'Hero / identity',work:'Work / projects',about:'About',skills:'Skills',experience:'Experience & education',cv:'CV',services:'Services',contact:'Contact'},
 fa:{hero:'نمایه و هویت',work:'نمونه‌کارها',about:'درباره من',skills:'مهارت‌ها',experience:'تجربه و تحصیلات',cv:'رزومه',services:'خدمات',contact:'تماس'}
};
function isOptional(id:WebsiteSectionId):id is OptionalWebsiteSectionId{return OPTIONAL_WEBSITE_SECTION_IDS.includes(id as OptionalWebsiteSectionId);}
function LayoutFields({draft,update,disabled,issues}:SectionFieldProps<LayoutDraft>){
 const [selected,setSelected]=useState<OptionalWebsiteSectionId>('skills');
 const index=draft.order.indexOf(selected),hidden=draft.hidden.includes(selected);
 return <Panel><div className="stack"><h3>Homepage structure</h3><p className="muted small">Identity and mandatory entry paths stay fixed. Work is reserved until the project catalogue is available. Optional About subsections can move or be hidden; a section is shown publicly only when it has eligible published content.</p>
 <div className="stack website-ordered-list" id="order" aria-invalid={issues.order?true:undefined} tabIndex={issues.order?0:undefined}>
 {draft.order.map(id=><div className="row between website-order-row" key={id}><div className="row grow">
 {isOptional(id)?<label className="row"><input type="radio" name="website-selected-section" checked={selected===id} disabled={disabled} onChange={()=>setSelected(id)}/><strong>{sectionLabels.en[id]}</strong></label>:<strong>{sectionLabels.en[id]}</strong>}
 <Badge tone={draft.hidden.includes(id as OptionalWebsiteSectionId)?'warning':'info'}>{isOptional(id)?draft.hidden.includes(id)?'Hidden':'Show when eligible':'Required / locked'}</Badge></div></div>)}
 </div>{issues.order&&<Status tone="error">{issues.order}</Status>}{issues.hidden&&<Status tone="error">{issues.hidden}</Status>}
 <div className="row"><Button onClick={()=>update(value=>moveOptionalSection(value,selected,-1))} disabled={disabled||index<=3} aria-label={'Move '+sectionLabels.en[selected]+' up'}>Move up</Button><Button onClick={()=>update(value=>moveOptionalSection(value,selected,1))} disabled={disabled||index>=5} aria-label={'Move '+sectionLabels.en[selected]+' down'}>Move down</Button><Button onClick={()=>update(value=>toggleOptionalSection(value,selected))} disabled={disabled} aria-label={(hidden?'Show ':'Hide ')+sectionLabels.en[selected]}>{hidden?'Show':'Hide'} optional section</Button></div>
 <p className="small muted" role="status">Selected: {sectionLabels.en[selected]} · position {index+1} · {hidden?'Hidden':'Show when eligible'}. Use the controls with keyboard or touch.</p></div></Panel>;
}
type PublicEligibility={profile:unknown;sections?:PublicSectionMap;projects?:unknown[]};
function usePublicEligibility(locale:Locale){
 const [snapshot,setSnapshot]=useState<PublicEligibility|null>(null),[state,setState]=useState<'loading'|'ready'|'failed'>('loading'),[attempt,setAttempt]=useState(0);
 useEffect(()=>{const abort=new AbortController();setState('loading');setSnapshot(null);void(async()=>{try{const r=await fetch('/api/public/home?locale='+locale,{cache:'no-store',signal:abort.signal});if(!r.ok)throw new Error();const response=await r.json() as {data?:PublicEligibility};if(!response.data)throw new Error();if(!abort.signal.aborted){setSnapshot(response.data);setState('ready')}}catch{if(!abort.signal.aborted)setState('failed')}})();return()=>abort.abort();},[locale,attempt]);
 return {snapshot,state,retry:()=>setAttempt(n=>n+1)};
}
function LayoutPreview({draft,locale}:SectionPreviewProps<LayoutDraft>){
 const {snapshot,state,retry}=usePublicEligibility(locale);const fa=locale==='fa';
 return <div className="stack" lang={locale} dir={fa?'rtl':'ltr'}><h3>{fa?'چیدمان پیشنهادی':'Proposed homepage order'}</h3>
 {state==='loading'?<DataSkeleton shape="list"/>:state==='failed'?<ErrorState title={fa?'اطلاعات منتشرشده در دسترس نیست.':'Published content is temporarily unavailable.'} onRetry={retry}/>:<ol className="website-layout-preview stack">{draft.order.map(id=>{
  const optional=isOptional(id),hidden=optional&&draft.hidden.includes(id);
  const eligible=id==='hero'||id==='about'||id==='contact'||id==='services'?true:id==='work'?!!snapshot?.projects?.length:!!snapshot?.sections?.[id];
  return <li key={id} className="panel panel-tight row between"><strong>{sectionLabels[locale][id]}</strong><Badge tone={hidden||!eligible?'warning':'ok'}>{hidden?(fa?'پنهان':'Hidden'):!eligible?(fa?'هنوز قابل نمایش نیست':'Not yet eligible'):optional?(fa?'در صورت وجود محتوای معتبر':'Eligible published section'):(fa?'مسیر ضروری':'Required entry')}</Badge></li>;
 })}</ol>}<p className="small muted">{fa?'فقط ترتیب پیشنهادی است؛ محتوای منتشرنشده نمایش داده نمی‌شود.':'This is a private layout outline. No sample or draft content is made public.'}</p></div>;
}
export function HomepageLayoutEditor(){return <SectionEditor<LayoutDraft> kind="layout" title="Homepage layout" description="Reorder and show or hide only predefined optional sections." blank={blankLayout} validate={validateLayout} fields={props=><LayoutFields {...props}/>} preview={props=><LayoutPreview {...props}/>}/>;}

function BrandField({label,id,value,disabled,onChange,error}:{label:string;id:string;value:string|null;disabled:boolean;onChange:(value:string|null)=>void;error?:string}){
 const [open,setOpen]=useState(false);
 return <div className="stack" id={id} aria-invalid={error?true:undefined} tabIndex={error?0:undefined}><h3>{label}</h3>
 {value?<PrivateMediaImage className="website-brand-preview" assetId={value} alt={'Selected private '+label.toLowerCase()+' asset'}/>:<div className="row"><span className="brandmark" aria-hidden="true">AS</span><span className="small muted">Use the approved built-in AS fallback.</span></div>}
 <div className="row"><Button onClick={()=>setOpen(true)} disabled={disabled}>Choose / upload {label.toLowerCase()}</Button>{value&&<Button disabled={disabled} onClick={()=>onChange(null)}>Use approved fallback</Button>}{value&&<Link href={'/admin/projects/media/'+value} target="_blank" rel="noopener noreferrer">Asset details (new tab)</Link>}</div>
 {error&&<Status tone="error">{error}</Status>}
 <MediaPicker kind="brand" open={open} onClose={()=>setOpen(false)} onSelect={asset=>onChange(asset.id)}/>
 </div>;
}
function ThemeSample({draft,locale,theme}:{draft:AppearanceDraft;locale:Locale;theme:Theme}){
 const fa=locale==='fa';
 return <div className="editorial-preview stack website-theme-preview" data-preview-theme={theme} lang={locale} dir={fa?'rtl':'ltr'}><div className="row">{draft.monogramId?<PrivateMediaImage assetId={draft.monogramId} alt={fa?'نشان منتخب':'Selected monogram'} className="website-brand-mini"/>:<span className="brandmark">AS</span>}<span className="brandname">{fa?'علی سینا سروری':'Alisina Sarwari'}</span></div><div className="panel stack"><h3>{fa?'پیش‌نمایش پوسته':'Appearance preview'}</h3><p className="muted">{fa?'نمایش خصوصی؛ تنظیمات دستگاه شما تغییر نمی‌کند.':'Private preview; this does not change your own preference.'}</p><div className="row"><span className="badge">{theme}</span><span className="button primary">{fa?'نمونه دکمه':'Button preview'}</span></div>{draft.faviconId&&<div className="row"><PrivateMediaImage assetId={draft.faviconId} alt={fa?'نشان مرورگر':'Selected favicon'} className="website-brand-mini"/><small>{fa?'نشان مرورگر':'Favicon preview'}</small></div>}</div></div>;
}
function AppearancePreview({draft,locale}:SectionPreviewProps<AppearanceDraft>){
 const [theme,setTheme]=useState<Theme>(draft.defaultTheme);
 useEffect(()=>setTheme(draft.defaultTheme),[draft.defaultTheme]);
 return <div className="stack"><div className="row" aria-label="Preview theme">{(['light','dark','system'] as const).map(t=><Button className="compact" key={t} aria-pressed={theme===t} variant={theme===t?'primary':'secondary'} onClick={()=>setTheme(t)}>{t[0]!.toUpperCase()+t.slice(1)} preview</Button>)}</div><ThemeSample draft={draft} theme={theme} locale={locale}/></div>;
}
function AppearanceFields({draft,update,disabled,issues}:SectionFieldProps<AppearanceDraft>){
 return <div className="stack"><Panel><div className="stack"><h3>Approved identity</h3><p className="small muted">Azure Precision, blue palette and AS identity only. Uploaded assets require the validated private brand workflow.</p><div className="form-grid"><BrandField label="Monogram" id="monogramId" value={draft.monogramId} disabled={disabled} error={issues.monogramId} onChange={monogramId=>update(previous=>({...previous,monogramId}))}/><BrandField label="Favicon" id="faviconId" value={draft.faviconId} disabled={disabled} error={issues.faviconId} onChange={faviconId=>update(previous=>({...previous,faviconId}))}/></div></div></Panel><Panel><div className="stack"><h3>Theme and language</h3><SelectField label="Default public theme" value={draft.defaultTheme} disabled={disabled} onChange={e=>update(previous=>({...previous,defaultTheme:e.target.value as Theme}))}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></SelectField><p className="small muted">Visitor overrides stay independent of your admin preference. English is the fixed default; Dari uses RTL. No arbitrary palette or additional language.</p><div className="row"><Badge>English default · Dari RTL</Badge><Badge>Admin: English</Badge><Badge>Reduced-motion fallback</Badge></div><AppearancePreview draft={draft} locale="en"/></div></Panel></div>;
}
export function AppearanceEditor(){return <SectionEditor<AppearanceDraft> kind="appearance" title="Appearance and language" description="Publish approved branding and the default public theme." blank={blankAppearance} fields={props=><AppearanceFields {...props}/>} preview={props=><AppearancePreview {...props}/>}/>;}

const seoLabels={title:'Title',description:'Description',socialTitle:'Social title',socialDescription:'Social description',socialImageAlt:'Social image alternative text'} as const;
const seoLimits={title:120,description:300,socialTitle:120,socialDescription:300,socialImageAlt:300} as const;
function SeoPreview({draft,locale}:SectionPreviewProps<SeoDraft>){
 const value=draft[locale],fa=locale==='fa';
 return <div className="stack" lang={locale} dir={fa?'rtl':'ltr'}><h3>{fa?'پیش‌نمایش نتیجه جستجو':'Search result preview'}</h3><Panel><div className="stack"><p className="small muted">/{locale} · {fa?'مسیر پیشنهادی':'Preview route'}</p><strong className="website-search-title">{value.title|| (fa?'عنوان وارد نشده است':'Title is not entered')}</strong><p className="muted">{value.description|| (fa?'توضیح وارد نشده است':'Description is not entered')}</p></div></Panel><h3>{fa?'پیش‌نمایش شبکه‌های اجتماعی':'Social sharing preview'}</h3><Panel><div className="stack">{draft.socialImageId?<PrivateMediaImage assetId={draft.socialImageId} alt={value.socialImageAlt||'Private social image preview'} className="website-social-image"/>:<span className="small muted">{fa?'تصویر اختصاصی انتخاب نشده است.':'No custom social image selected.'}</span>}<strong>{value.socialTitle||value.title||'—'}</strong><p className="muted">{value.socialDescription||value.description||'—'}</p></div></Panel></div>;
}
function SeoFields({draft,update,disabled,issues}:SectionFieldProps<SeoDraft>){
 const ownerProfile=useOwnerResource<EditorialState>('/api/admin/content/profile');
 const ready=ownerProfile.data?.state==='published'&&!!ownerProfile.data.published;
 return <div className="stack"><Panel><div className="stack"><SelectField label="Published target" id="target" disabled value={ready?'homepage':'unavailable'} error={issues.target}><option value="homepage">Homepage</option><option value="unavailable">Homepage not yet published</option></SelectField>
 {ownerProfile.loading?<DataSkeleton/>:ownerProfile.error&&!ownerProfile.data?<ErrorState title="Publication eligibility unavailable" onRetry={()=>void ownerProfile.refresh()}/>:!ready?<Status tone="warning">Publish your real English and Dari profile before publishing metadata. You may save a draft in the meantime.</Status>:<p className="small muted">Homepage is the only eligible target in Phase 2. Project targets are delivered in Phase 3.</p>}</div></Panel>
 <Panel><div className="form-grid editorial-language-grid">{(['en','fa'] as const).map(locale=><div key={locale} className="stack"><h3>{locale==='en'?'English':'Dari / دری'}</h3>{(Object.keys(seoLabels) as (keyof typeof seoLabels)[]).map(field=>{
 const props={label:seoLabels[field]+(field==='title'||field==='description'?' *':''),id:locale+'-'+field,value:draft[locale][field],lang:locale,dir:locale==='fa'?'rtl' as const:'ltr' as const,maxLength:seoLimits[field],disabled,error:issues[locale+'.'+field],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>update(value=>({...value,[locale]:{...value[locale],[field]:e.target.value}}))};
 return field.endsWith('escription')?<TextAreaField key={field} {...props}/>:<Field key={field} {...props}/>;
 })}</div>)}</div></Panel>
 <Panel><div className="stack"><BrandField label="Social image" id="socialImageId" value={draft.socialImageId} disabled={disabled} onChange={socialImageId=>update(value=>({...value,socialImageId}))} error={issues.socialImageId}/><Button className="compact" disabled={disabled} onClick={()=>update(v=>({...v,socialImageId:null,en:{...v.en,socialTitle:'',socialDescription:'',socialImageAlt:''},fa:{...v.fa,socialTitle:'',socialDescription:'',socialImageAlt:''}}))}>Remove social overrides</Button><p className="small muted">Empty social overrides use the corresponding reviewed title and description. No image is implied when no approved custom image exists.</p></div></Panel>
 <Panel><div className="stack"><h3>Canonical and sitemap readiness</h3><p className="small muted">Expected reciprocal public paths: /en and /fa. Canonical origins are derived from explicitly verified deployment settings only. Development, preview and admin remain noindex; sitemap activation requires Code 7, verified origin and separate owner indexing approval.</p><Badge>Indexing disabled</Badge></div></Panel></div>;
}
export function SeoEditor(){return <SectionEditor<SeoDraft> kind="seo" title="SEO and social previews" description="Review localized metadata for the published homepage." blank={blankSeo} validate={validateSeo} fields={props=><SeoFields {...props}/>} preview={props=><SeoPreview {...props}/>}/>;}

const policyNames:Record<PolicyId,string>={privacy:'Privacy policy',terms:'Terms of use',consent:'Consent notice'};
function PolicyPreview({draft,locale}:SectionPreviewProps<PoliciesDraft>){
 const [policy,setPolicy]=useState<PolicyId>('privacy'),fa=locale==='fa';const v=draft[policy][locale];
 return <div className="stack"><SelectField label="Policy preview" value={policy} onChange={e=>setPolicy(e.target.value as PolicyId)}>{POLICY_IDS.map(id=><option key={id} value={id}>{policyNames[id]}</option>)}</SelectField><article className="panel stack" lang={locale} dir={fa?'rtl':'ltr'}><h2>{v.title||(fa?'عنوان وارد نشده است':'Title is not entered')}</h2>{v.summary&&<p className="muted">{v.summary}</p>}{v.body?<div className="website-policy-body">{v.body}</div>:<p className="muted">{fa?'متن هنوز وارد نشده است.':'No policy text has been entered.'}</p>}</article><Status tone="warning">Private unapproved preview. Policy publishing never activates analytics and invalidates any prior activation.</Status></div>;
}
function PoliciesFields({draft,update,disabled,issues}:SectionFieldProps<PoliciesDraft>){
 const [policy,setPolicy]=useState<PolicyId>('privacy');
 const issueIds=POLICY_IDS.filter(id=>Object.keys(issues).some(k=>k===id||k.startsWith(id+'.')));
 return <div className="stack"><Panel><div className="stack"><SelectField label="Policy type" value={policy} disabled={disabled} onChange={e=>setPolicy(e.target.value as PolicyId)}>{POLICY_IDS.map(id=><option key={id} value={id}>{policyNames[id]}</option>)}</SelectField><div className="row">{POLICY_IDS.map(id=><Badge key={id} tone={issueIds.includes(id)?'warning':'info'}>{policyNames[id]}: {issueIds.includes(id)?'Check fields':hasPolicyText(draft[id])?'Has draft':'Not entered'}</Badge>)}</div><p className="muted small">Enter actual owner-reviewed text. No compliance certification, guessed privacy processing, unsupported payment or booking promises. Cover the actual public website, consultation and contact handling, data retention, essential preferences and optional aggregate analytics. No claims about features or providers that are unavailable.</p></div></Panel>
 <Panel><div className="stack"><h3>{policyNames[policy]} · bilingual text</h3>{issues[policy]&&<Status tone="error">{issues[policy]}</Status>}<div className="form-grid editorial-language-grid">{(['en','fa'] as const).map(locale=><div key={locale} className="stack"><h3>{locale==='en'?'English':'Dari / دری'}</h3>{(['title','summary','body'] as const).map(field=>{
 const props={label:field==='title'?'Title *':field==='summary'?'Summary':'Policy body *',id:policy+'-'+locale+'-'+field,value:draft[policy][locale][field],maxLength:field==='title'?140:field==='summary'?1000:12000,disabled,lang:locale,dir:locale==='fa'?'rtl' as const:'ltr' as const,error:issues[policy+'.'+locale+'.'+field],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>update(previous=>({...previous,reviewedAccuracy:false,[policy]:{...previous[policy],[locale]:{...previous[policy][locale],[field]:e.target.value}}}))};
 return field==='title'?<Field key={field} {...props}/>:<TextAreaField key={field} {...props} rows={field==='body'?10:3}/>;
 })}</div>)}</div>
 {issueIds.some(id=>id!==policy)&&<div className="row">{issueIds.filter(id=>id!==policy).map(id=><Button key={id} onClick={()=>setPolicy(id)}>Review {policyNames[id]}</Button>)}</div>}</div></Panel>
 <Panel><div className="stack"><h3>Review checklist</h3><ul className="website-review-list small muted"><li>Both languages communicate the same actual practices and current provider categories.</li><li>Confirm the actual purpose, contact channels, functional preferences and data handling; no private login address is implied.</li><li>Consent notice explains optional aggregate analytics, affirmative opt-in, refusal, withdrawal and 12-month aggregate retention. Publishing does not enable it.</li><li>Before public release, review the exact privacy and terms text with the appropriate expertise.</li></ul><label className="row" htmlFor="reviewedAccuracy"><input id="reviewedAccuracy" type="checkbox" checked={draft.reviewedAccuracy} disabled={disabled} aria-invalid={issues.reviewedAccuracy?true:undefined} onChange={e=>update(v=>({...v,reviewedAccuracy:e.target.checked}))}/>I reviewed the accuracy of this bilingual policy draft.</label>{issues.reviewedAccuracy&&<Status tone="error">{issues.reviewedAccuracy}</Status>}<Badge tone="warning">New policy publication revokes prior analytics activation</Badge></div></Panel></div>;
}
export function PoliciesEditor(){return <SectionEditor<PoliciesDraft> kind="policies" title="Privacy and terms" description="Only exact reviewed bilingual owner-entered policy text may be published." blank={blankPolicies} validate={validatePolicies} fields={props=><PoliciesFields {...props}/>} preview={props=><PolicyPreview {...props}/>}/>;}
