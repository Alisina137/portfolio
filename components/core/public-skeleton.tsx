'use client';
import type {Locale} from '@/lib/shared/i18n';
import {publicLabels} from '@/lib/shared/i18n';
import {DataSkeleton} from './ui';
import {PublicSectionHeading} from '@/components/phase3/public-section-ui';
export function PublicHomeSkeleton({locale}:{locale:Locale}){
 const t=publicLabels[locale],fa=locale==='fa';
 return <div className="public-home stack-lg"><section className="hero-panel public-hero" aria-label={t.intro}><div className="hero-copy"><DataSkeleton label={t.updating}/></div><div className="hero-visual"><div className="skeleton skeleton-image hero-skeleton-disc"/></div></section>
 {[{id:'work',index:'01',title:fa?'نمونه‌کارها':'Work'},{id:'about',index:'02',title:t.about},{id:'services',index:'03',title:fa?'خدمات':'Services'},{id:'contact',index:'04',title:fa?'تماس':'Contact'}].map(s=><section className="section stack-lg public-editorial-section" id={s.id} key={s.id}><PublicSectionHeading locale={locale} index={s.index} title={s.title}/><div className="panel"><DataSkeleton shape={s.id==='work'?'list':'panel'} label={t.updating}/></div></section>)}</div>;
}
