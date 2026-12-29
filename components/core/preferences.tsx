'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useLayoutEffect,useState,useEffect} from 'react';
import type {Locale,Panel,Theme} from '@/lib/shared/i18n';
import {publicLabels,localeDir,localePath} from '@/lib/shared/i18n';
import {Icon} from './icons';
import {hydratedControl} from './hydration-control';

export function DocumentPreferences({locale,panel,theme}:{locale:Locale;panel:Panel;theme:Theme}){
 useLayoutEffect(()=>{document.documentElement.lang=locale;document.documentElement.dir=localeDir(locale);document.documentElement.dataset.panel=panel;document.documentElement.dataset.theme=theme;},[locale,panel,theme]);
 return null;
}
export function ThemeControl({locale='en',panel,theme,onChange}:{locale?:Locale;panel:Panel;theme:Theme;onChange:(v:Theme)=>void}){
 const t=publicLabels[locale];
 function select(v:Theme){onChange(v);document.documentElement.dataset.theme=v;document.cookie='portfolio-'+panel+'-theme='+v+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');}
 return <label className="theme-control"><Icon name={theme==='dark'?'moon':theme==='light'?'sun':'monitor'} className="theme-current-icon"/><span className="sr-only">{t.theme}</span><select className="theme-select" data-portfolio-hydration-control="true" ref={hydratedControl} aria-label={t.theme} value={theme} onChange={e=>select(e.currentTarget.value as Theme)}>{(['light','dark','system'] as Theme[]).map(v=><option key={v} value={v}>{t[v]}</option>)}</select><Icon name="chevron-down" className="theme-chevron"/></label>;
}
const publicSuffix=(path:string)=>{const suffix=path.replace(/^\/(?:en|fa)(?=\/|$)/,'');return ['/privacy','/terms','/cv','/book','/book/link','/privacy/request'].includes(suffix)||/^\/projects\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(suffix)&&suffix.length<=190?suffix:'';};
const safeAnchor=(hash:string)=>/^#(?:work|about|services|contact|skills|experience|cv|walkthrough|policy-section-\d{1,3}|skill-[0-9a-f-]{36}|service-[0-9a-f-]{36}|case-(?:overview|problem|role|features|architecture|challenges|outcomes))$/.test(hash)?hash:'';
export function LanguageSwitch({locale}:{locale:Locale}){
 const next=locale==='en'?'fa':'en',path=usePathname(),router=useRouter();
 const [hash,setHash]=useState('');
 useEffect(()=>{const update=()=>setHash(safeAnchor(location.hash));update();window.addEventListener('hashchange',update);window.addEventListener('popstate',update);return()=>{window.removeEventListener('hashchange',update);window.removeEventListener('popstate',update);};},[path]);
 const suffix=publicSuffix(path),dest=localePath(next,suffix)+hash;
 return <Link href={dest} onClick={event=>{document.cookie='portfolio-public-locale='+next+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');const current=localePath(next,publicSuffix(location.pathname))+safeAnchor(location.hash);if(current!==dest&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&event.button===0){event.preventDefault();router.push(current);}}} className="button compact ghost" aria-label={next==='fa'?'Dari — دری':'English'} lang={next}>{next==='fa'?'دری':'EN'}</Link>;
}
