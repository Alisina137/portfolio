'use client';
import {useState} from 'react';
import Link from 'next/link';
import type {Locale} from '@/lib/shared/i18n';
import {localePath,publicLabels} from '@/lib/shared/i18n';
import {websitePolicies} from '@/lib/shared/phase2/c';
import type {PublicSectionMap} from '@/lib/shared/phase2/sections';
import {Button,Dialog,DataSkeleton,EmptyState,ErrorState,Panel,Status} from '@/components/core/ui';
import {usePublicSnapshot} from '@/components/core/public-data';
import '@/styles/website.css';

export function PrivacyPreferencesButton({locale}:{locale:Locale}){
 const [open,setOpen]=useState(false),fa=locale==='fa';
 const title=fa?'ترجیحات حریم خصوصی':'Privacy preferences';
 return <><Button variant="ghost" className="compact" onClick={()=>setOpen(true)}>{title}</Button>
 <Dialog open={open} title={title} onClose={()=>setOpen(false)} closeLabel={fa?'بستن':'Close'}><div className="stack" lang={locale} dir={fa?'rtl':'ltr'}>
 <Panel className="panel-tight stack"><h3>{fa?'تنظیمات ضروری':'Necessary settings'}</h3><p>{fa?'ترجیحات زبان و پوسته برای نمایش سایت استفاده می‌شود. تنظیمات ضروری ردیابی اختیاری نیستند.':'Language and theme preferences support the website interface. Necessary settings are not optional tracking.'}</p></Panel>
 <Panel className="panel-tight stack"><h3>{fa?'تحلیل آماری اختیاری':'Optional aggregate analytics'}</h3><p>{fa?'در صورت فعال‌سازی آینده، تحلیل اختیاری فقط با رضایت صریح شما آغاز می‌شود.':'If this is enabled in a future release, optional aggregate analytics would require your explicit consent first.'}</p><Status>{fa?'توسط مالک فعال نشده است؛ تحلیل اختیاری غیرفعال است.':'Not enabled by the owner. Optional analytics is off.'}</Status><label className="row"><input type="checkbox" checked={false} disabled readOnly/>{fa?'اجازه تحلیل اختیاری (غیرفعال)':'Allow optional analytics (disabled)'}</label></Panel>
 <Link href={localePath(locale,'/privacy')} onClick={()=>setOpen(false)}>{fa?'خواندن سیاست حریم خصوصی':'Read the privacy policy'}</Link><Link href={localePath(locale,'/privacy/request')} onClick={()=>setOpen(false)}>{fa?'درخواست مربوط به معلومات شخصی':'Request access or deletion of personal data'}</Link>
 <div className="row"><Button variant="primary" onClick={()=>setOpen(false)}>{fa?'بستن':'Done'}</Button></div>
 </div></Dialog></>;
}
export function WebsiteFooterLinks({locale}:{locale:Locale}){
 const fa=locale==='fa';return <nav className="website-policy-footer" aria-label={fa?'پیوندهای قانونی':'Legal and privacy'}><Link href={localePath(locale,'/privacy')}>{fa?'حریم خصوصی':'Privacy'}</Link><Link href={localePath(locale,'/terms')}>{fa?'شرایط استفاده':'Terms'}</Link><PrivacyPreferencesButton locale={locale}/></nav>;
}
type BodyBlock={heading?:string;content:string};
function policyBody(body:string):BodyBlock[]{
 const blocks:BodyBlock[]=[];let heading:string|undefined;let paragraphs:string[]=[];
 const flush=()=>{if(heading||paragraphs.length)blocks.push({heading,content:paragraphs.join('\n').trim()});heading=undefined;paragraphs=[];};
 for(const line of body.split(/\r?\n/)){
  const m=line.match(/^#{1,3}\s+(.{1,140})$/);
  if(m){flush();heading=m[1]!.trim();}else paragraphs.push(line);
 }
 flush();return blocks;
}
export function PublishedPolicyPage({locale,kind}:{locale:Locale;kind:'privacy'|'terms'}){
 const fa=locale==='fa',t=publicLabels[locale],state=usePublicSnapshot();
 const sections=(state.snapshot as (typeof state.snapshot & {sections?:PublicSectionMap})|null)?.sections;
 const publication=websitePolicies(sections?.policies);
 const policy=publication?.[kind],genericTitle=kind==='privacy'?(fa?'سیاست حریم خصوصی':'Privacy policy'):(fa?'شرایط استفاده':'Terms of use');
 const body=policy?policyBody(policy.body):[];
 const hasSections=body.filter(x=>x.heading).length>=2;
 return <article className="website-policy-article stack-lg" lang={locale} dir={fa?'rtl':'ltr'}>
 <div className="row"><Link href={localePath(locale)}>{fa?'← بازگشت به صفحه نخست':'← Back to home'}</Link></div>
 {(state.offline||state.stale)&&state.snapshot&&<Status tone="warning">{state.offline?t.offline:t.stale}</Status>}
 {state.loading&&!state.snapshot?<Panel><DataSkeleton shape="panel" label={t.updating}/></Panel>:state.unavailable&&!state.snapshot?<Panel><ErrorState title={fa?'این محتوا موقتاً در دسترس نیست.':'This content is temporarily unavailable.'} retry={t.retry} onRetry={()=>void state.refresh()}/></Panel>:policy&&publication?<Panel className="stack">
 <h1>{policy.title}</h1><div className="row muted small"><span>{fa?'نسخه منتشرشده':'Published version'} {publication.version}</span><span>· {new Date(publication.effectiveAt).toLocaleDateString(fa?'fa-AF':'en-GB',{timeZone:'Asia/Kabul',year:'numeric',month:'long',day:'numeric'})}</span></div>{policy.summary&&<p className="muted">{policy.summary}</p>}
 {hasSections&&<nav aria-label={fa?'در این صفحه':'On this page'} className="stack"><strong>{fa?'در این صفحه':'On this page'}</strong>{body.map((b,i)=>b.heading?<a key={i} href={'#policy-section-'+i}>{b.heading}</a>:null)}</nav>}
 <div className="stack website-policy-body">{body.map((block,index)=><section key={index} id={block.heading?'policy-section-'+index:undefined}>{block.heading&&<h2>{block.heading}</h2>}{block.content&&<p>{block.content}</p>}</section>)}</div>
 </Panel>:<Panel className="stack"><h1>{genericTitle}</h1><EmptyState title={fa?'هنوز متن تأییدشده منتشر نشده است.':'Reviewed text has not yet been published.'} description={fa?'هنگامی که متن معتبر در دسترس باشد، در این صفحه نمایش داده می‌شود.':'This page will show the actual reviewed text when it is available.'}/></Panel>}
 <Panel className="row between"><div className="row"><Link href={localePath(locale,'#contact')}>{fa?'تماس برای پرسش‌ها':'Contact for questions'}</Link>{kind==='terms'&&<Link href={localePath(locale,'/privacy')}>{fa?'سیاست حریم خصوصی':'Privacy policy'}</Link>}{kind==='privacy'&&<><Link href={localePath(locale,'/terms')}>{fa?'شرایط استفاده':'Terms of use'}</Link><Link href={localePath(locale,'/privacy/request')}>{fa?'درخواست مربوط به معلومات شخصی':'Request access or deletion of personal data'}</Link></>}</div><PrivacyPreferencesButton locale={locale}/></Panel>
 </article>;
}
