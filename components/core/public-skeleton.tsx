'use client';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels} from '@/lib/shared/i18n';
import {DataSkeleton} from './ui';
export function PublicHomeSkeleton({locale}:{locale:Locale}){
 const t=publicLabels[locale];
 return <div className="stack-lg"><section className="hero-panel" aria-label={t.intro}><div className="hero-copy"><DataSkeleton label={t.updating}/></div><div className="hero-visual"><div className="skeleton skeleton-image" style={{inlineSize:'min(100%,300px)',aspectRatio:'1'}}/></div></section><section className="section stack-lg" id="about"><h2>{t.about}</h2><div className="panel"><DataSkeleton label={t.updating}/></div></section></div>;
}
