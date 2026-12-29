'use client';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels} from '@/lib/shared/i18n';
import {usePublicSnapshot} from './public-data';
import {DataSkeleton,EmptyState,ErrorState,Status,Panel} from './ui';
import {AboutDetails,ServicesSection,ContactSection} from '@/components/phase2/public-sections';
import {WorkSection} from '@/components/phase3/public-work';
import {EvidenceHero} from '@/components/phase3/public-hero';
export function PublicHome({locale}:{locale:Locale}){
 const t=publicLabels[locale];const state=usePublicSnapshot();const profile=state.snapshot?.profile;
 const notReady=!state.snapshot;const dynamicUnavailable=(label:string,id:string)=><section className="section stack-lg" id={id}><h2>{label}</h2><Panel>{state.unavailable?<ErrorState title={t.generalError} retry={t.retry} onRetry={()=>void state.refresh()}/>:<DataSkeleton label={t.updating}/>}</Panel></section>;
 const availabilityLabels=locale==='en'?{available:'Available',limited:'Limited availability',not_available:'Not available'}:{available:'در دسترس',limited:'دسترسی محدود',not_available:'در دسترس نیست'};
 const responsivePath=(size:number)=>profile?.portrait?.path.replace(/\/(480|960|1600)$/,'/'+size);
 return <div className="stack-lg">
 {(state.offline||state.stale)&&state.snapshot&&<Status tone="warning">{state.offline?t.offline:t.stale}</Status>}
 <section className="hero-panel" aria-label={t.intro}><div className="hero-copy">
 {state.loading&&!state.snapshot?<DataSkeleton shape="panel" label={t.updating}/>:state.unavailable&&!state.snapshot?<ErrorState title={t.profileUnavailable} retry={t.retry} onRetry={()=>void state.refresh()}/>:profile?<><span className="eyebrow">{profile.professionalTitle}</span><h1 className="hero-title">{profile.displayName}</h1><p>{profile.heroIntroduction}</p><a className="button primary" style={{justifySelf:'start'}} href="#about">{t.about}</a></>:<><span className="eyebrow">{t.intro}</span><h1 className="hero-title">Alisina Sarwari</h1><p className="muted" role="status">{t.profileEmpty}</p></>}
 </div><div className="hero-visual"><EvidenceHero locale={locale}>
 {profile?.portrait?<img className="hero-portrait" src={profile.portrait.path} srcSet={profile.portrait.path.endsWith('/960')?[480,960,1600].map(size=>responsivePath(size)+' '+size+'w').join(', '):undefined} sizes="(max-width: 600px) 280px, 320px" alt={profile.portrait.alt} width="320" height="320"/>:<div className="hero-orbits" aria-hidden="true"><span className="orbit"/><span className="orbit"/><span className="orbit"/><span className="hero-core">AS</span></div>}
 </EvidenceHero></div></section>
 <WorkSection locale={locale}/>
 <section className="section stack-lg" id="about" aria-labelledby="about-title"><h2 id="about-title">{t.about}</h2>
 {state.loading&&!state.snapshot?<div className="panel"><DataSkeleton label={t.updating}/></div>:state.unavailable&&!state.snapshot?<div className="panel"><ErrorState title={t.profileUnavailable} retry={t.retry} onRetry={()=>void state.refresh()}/></div>:profile?<div className="about-grid"><article className="panel stack"><h3>{profile.displayName}</h3><p>{profile.aboutSummary}</p>{profile.longerNarrative&&<p>{profile.longerNarrative}</p>}</article>{(profile.location||profile.availability||profile.strengths)&&<article className="panel stack">{profile.location&&<p className="muted">{profile.location}</p>}{profile.availability&&<p>{profile.availability.label||availabilityLabels[profile.availability.status]}</p>}{profile.availability?.description&&<p>{profile.availability.description}</p>}{profile.strengths&&<p>{profile.strengths}</p>}</article>}</div>:<div className="panel"><EmptyState title={t.aboutEmpty}/></div>}
 {!notReady&&<AboutDetails locale={locale} sections={state.snapshot?.sections}/>}
 </section>{notReady?<>{dynamicUnavailable(locale==='fa'?'خدمات':'Services','services')}{dynamicUnavailable(locale==='fa'?'تماس':'Contact','contact')}</>:<><ServicesSection locale={locale} sections={state.snapshot?.sections}/><ContactSection locale={locale} sections={state.snapshot?.sections}/></>}</div>;
}
