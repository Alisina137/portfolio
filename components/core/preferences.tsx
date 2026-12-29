'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useLayoutEffect,useState,useEffect,useRef,useId} from 'react';
import type {Locale,Panel,Theme} from '@/lib/shared/i18n';
import {publicLabels,localeDir,localePath} from '@/lib/shared/i18n';
import {Button} from './ui';

export function DocumentPreferences({locale,panel,theme}:{locale:Locale;panel:Panel;theme:Theme}){
 useLayoutEffect(()=>{document.documentElement.lang=locale;document.documentElement.dir=localeDir(locale);document.documentElement.dataset.panel=panel;document.documentElement.dataset.theme=theme;},[locale,panel,theme]);
 return null;
}
export function ThemeControl({locale='en',panel,theme,onChange}:{locale?:Locale;panel:Panel;theme:Theme;onChange:(v:Theme)=>void}){
 const [open,setOpen]=useState(false);const ref=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);const id=useId();const t=publicLabels[locale];
 useEffect(()=>{if(!open)return;const close=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[open]);
 function select(v:Theme){onChange(v);document.documentElement.dataset.theme=v;document.cookie='portfolio-'+panel+'-theme='+v+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');setOpen(false);trigger.current?.focus();}
 return <div className="menu-control" ref={ref} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();setOpen(false);trigger.current?.focus();}}}>
 <button className="button compact ghost" type="button" ref={trigger} aria-expanded={open} aria-controls={id} aria-label={t.theme} onClick={()=>setOpen(v=>!v)}>{t.theme}</button>
 {open&&<div id={id} className="menu-panel" role="group" aria-label={t.themeHelp}>{(['light','dark','system'] as Theme[]).map(v=><button key={v} type="button" aria-pressed={v===theme} onClick={()=>select(v)}>{v===theme?'✓ ':''}{t[v]}</button>)}</div>}
 </div>;
}
export function LanguageSwitch({locale}:{locale:Locale}){
 const next=locale==='en'?'fa':'en',path=usePathname(),router=useRouter();
 const [hash,setHash]=useState('');
 useEffect(()=>{const update=()=>setHash(location.hash==='#about'?'#about':'');update();window.addEventListener('hashchange',update);window.addEventListener('popstate',update);return()=>{window.removeEventListener('hashchange',update);window.removeEventListener('popstate',update);};},[path]);
 const dest=localePath(next)+hash;
 return <Link href={dest} onClick={event=>{document.cookie='portfolio-public-locale='+next+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');const current=localePath(next)+(location.hash==='#about'?'#about':'');if(current!==dest&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&event.button===0){event.preventDefault();router.push(current);}}} className="button compact ghost" aria-label={next==='fa'?'Dari — دری':'English'} lang={next}>{next==='fa'?'دری':'EN'}</Link>;
}
