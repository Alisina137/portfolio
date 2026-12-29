'use client';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels} from '@/lib/shared/i18n';
import {DataSkeleton} from './ui';
export function PublicHomeSkeleton({locale}:{locale:Locale}){
 const t=publicLabels[locale];
 return <div className="stack-lg"><section className="hero-panel" aria-label={t.intro}><div className="hero-copy"><DataSkeleton label={t.updating}/></div><div className="hero-visual"><div className="skeleton skeleton-image" style={{inlineSize:'min(100%,245px)',aspectRatio:'1'}}/></div></section><section className="section stack-lg" id="work"><h2>{locale==='fa'?'نمونه‌کارها':'Work'}</h2><div className="panel"><DataSkeleton shape="list" label={t.updating}/></div></section><section className="section stack-lg" id="about"><h2>{t.about}</h2><div className="panel"><DataSkeleton label={t.updating}/></div></section>{[{id:"services",label:locale==="fa"?"خدمات":"Services"},{id:"contact",label:locale==="fa"?"تماس":"Contact"}].map(x=><section className="section stack-lg" id={x.id} key={x.id}><h2>{x.label}</h2><div className="panel"><DataSkeleton label={t.updating}/></div></section>)}</div>;
}
