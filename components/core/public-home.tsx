'use client';
import Link from 'next/link';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels,localePath} from '@/lib/shared/i18n';
import {usePublicSnapshot} from './public-data';
import {DataSkeleton,ErrorState,Status,Panel} from './ui';
import {Icon} from './icons';
import {AboutDetails,ServicesSection,ContactSection} from '@/components/phase2/public-sections';
import {WorkSection} from '@/components/phase3/public-work';
import {EvidenceHero} from '@/components/phase3/public-hero';
import {PublicEmpty,PublicSectionHeading} from '@/components/phase3/public-section-ui';

export function IdentityOrbit(){
 return <div className="hero-orbits" aria-hidden="true">
  <span className="orbit-grid"/><span className="orbit-ring"/><span className="orbit-ring orbit-ring-inner"/>
  <span className="orbit orbit-a"/><span className="orbit orbit-b"/><span className="orbit orbit-c"/><span className="orbit-satellite orbit-satellite-first"/><span className="orbit-satellite orbit-satellite-second"/><span className="hero-core">AS</span>
 </div>;
}
export function PublicHome({locale}:{locale:Locale}){
 const t=publicLabels[locale],fa=locale==='fa';const state=usePublicSnapshot();const profile=state.snapshot?.profile;
 const notReady=!state.snapshot;const dynamicUnavailable=(label:string,id:string,index:string)=><section className="section stack-lg public-editorial-section" id={id}><PublicSectionHeading locale={locale} index={index} title={label}/><Panel>{state.unavailable?<ErrorState title={t.generalError} retry={t.retry} onRetry={()=>void state.refresh()}/>:<DataSkeleton label={t.updating}/>}</Panel></section>;
 const availabilityLabels=fa?{available:'در دسترس',limited:'دسترسی محدود',not_available:'در دسترس نیست'}:{available:'Available',limited:'Limited availability',not_available:'Not available'};
 const responsivePath=(size:number)=>profile?.portrait?.path.replace(/\/(480|960|1600)$/,'/'+size);
 const loadError=state.unavailable&&!state.snapshot;
 return <div className="public-home stack-lg">
 {(state.offline||state.stale)&&state.snapshot&&<Status tone="warning">{state.offline?t.offline:t.stale}</Status>}
 <section className="hero-panel public-hero" aria-label={t.intro}><div className="hero-copy">
 {!state.snapshot&&!loadError?<DataSkeleton shape="panel" label={t.updating}/>:loadError?<ErrorState title={t.profileUnavailable} retry={t.retry} onRetry={()=>void state.refresh()}/>:<>
 <div className="hero-kicker"><span className="hero-kicker-line" aria-hidden="true"/><span>{fa?'نمونه‌کارهای شخصی':'Personal portfolio'}</span>{profile?.professionalTitle&&<span className="hero-kicker-role">{profile.professionalTitle}</span>}</div>
 <h1 className="hero-title">{profile?.displayName??'Alisina Sarwari'}</h1>
 {profile?<p className="hero-introduction">{profile.heroIntroduction}</p>:<p className="hero-introduction" role="status">{t.profileEmpty}</p>}
 <div className="row hero-actions"><Link className="button primary hero-primary" href="#work">{fa?'مشاهده نمونه‌کارها':'Explore work'} <Icon name="arrow-right" className="directional-icon"/></Link><Link className="button hero-secondary" href={profile?'#about':localePath(locale,'/book')}><Icon name={profile?'profile':'calendar'}/>{profile?t.about:fa?'برنامه‌ریزی مشاوره':'Plan a consultation'}</Link></div>
 {profile&&profile.availability&&<span className="hero-availability"><span className={'hero-availability-dot '+profile.availability.status} aria-hidden="true"/>{profile.availability.label||availabilityLabels[profile.availability.status]}</span>}
 </>}
 </div><div className="hero-visual"><EvidenceHero locale={locale}>
 {profile?.portrait?<div className="hero-portrait-frame"><img className="hero-portrait" src={profile.portrait.path} srcSet={profile.portrait.path.endsWith('/960')?[480,960,1600].map(size=>responsivePath(size)+' '+size+'w').join(', '):undefined} sizes="(max-width: 600px) 280px, 320px" alt={profile.portrait.alt} width="320" height="320"/></div>:<IdentityOrbit/>}
 </EvidenceHero></div></section>
 <WorkSection locale={locale}/>
 <section className="section stack-lg public-editorial-section" id="about" aria-labelledby="about-title"><PublicSectionHeading locale={locale} index="02" title={t.about} titleId="about-title" description={fa?'پیشینه، مهارت‌ها و شواهد حرفه‌ای منتشرشده.':'Background, technical skills and published professional evidence.'}/>
 {!state.snapshot&&!loadError?<div className="panel"><DataSkeleton label={t.updating}/></div>:loadError?<div className="panel"><ErrorState title={t.profileUnavailable} retry={t.retry} onRetry={()=>void state.refresh()}/></div>:profile?<div className="about-grid"><article className="panel stack public-biography"><h3>{profile.displayName}</h3><p>{profile.aboutSummary}</p>{profile.longerNarrative&&<p>{profile.longerNarrative}</p>}</article>{(profile.location||profile.availability||profile.strengths)&&<article className="panel stack public-profile-facts">{profile.location&&<p className="muted">{profile.location}</p>}{profile.availability&&<p>{profile.availability.label||availabilityLabels[profile.availability.status]}</p>}{profile.availability?.description&&<p>{profile.availability.description}</p>}{profile.strengths&&<p>{profile.strengths}</p>}</article>}</div>:<PublicEmpty title={t.aboutEmpty} kind="profile" compact/>}
 {!notReady&&<AboutDetails locale={locale} sections={state.snapshot?.sections}/>}
 </section>{notReady?<>{dynamicUnavailable(fa?'خدمات':'Services','services','03')}{dynamicUnavailable(fa?'تماس':'Contact','contact','04')}</>:<><ServicesSection locale={locale} sections={state.snapshot?.sections}/><ContactSection locale={locale} sections={state.snapshot?.sections}/></>}</div>;
}
