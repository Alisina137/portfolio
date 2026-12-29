'use client';
import Link from 'next/link';
import {useState,useEffect,useRef,useId} from 'react';
import type {Locale,Theme} from '@/lib/shared/i18n';
import {publicLabels,localePath} from '@/lib/shared/i18n';
import {DocumentPreferences,ThemeControl,LanguageSwitch} from './preferences';
import {useOptionalPublicSnapshot} from './public-data';
import {websiteAppearance} from '@/lib/shared/phase2/c';
import {WebsiteFooterLinks} from '@/components/phase2/public-policies';


export function MenuIcon({open=false}:{open?:boolean}){return <svg className="nav-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{open?<path d="m6 6 12 12M18 6 6 18"/>:<path d="M4 6h16M4 12h16M4 18h16"/>}</svg>}
export function Brand({href,admin=false,mark}:{href:string;admin?:boolean;mark?:string|null}){
 return <Link className="brand" href={href} aria-label={admin?'Portfolio Admin':'Alisina Sarwari'}><span className={"brandmark"+(mark&&!admin?" brandmark-image":"")} aria-hidden="true">{mark&&!admin?<img src={mark} alt="" width={36} height={36}/>: "AS"}</span><span className="brandname">{admin?'Portfolio Admin':'Alisina Sarwari'}</span></Link>;
}
export function PublicShell({locale,initialTheme,preferredTheme=false,children}:{locale:Locale;initialTheme:Theme;preferredTheme?:boolean;children:React.ReactNode}){
 const t=publicLabels[locale],menuId=useId(),view=useOptionalPublicSnapshot();const [theme,setTheme]=useState(initialTheme),[userTheme,setUserTheme]=useState(preferredTheme),[menu,setMenu]=useState(false);const buttonRef=useRef<HTMLButtonElement>(null);
 const appearance=websiteAppearance(view?.snapshot?.sections.appearance),nav=[{anchor:'work',name:locale==='fa'?'نمونه‌کارها':'Work'},{anchor:'about',name:t.about},{anchor:'services',name:locale==='fa'?'خدمات':'Services'},{anchor:'contact',name:locale==='fa'?'تماس':'Contact'}];
 useEffect(()=>{setMenu(false);},[locale]);
 useEffect(()=>{if(!userTheme&&view?.snapshot)setTheme(appearance.defaultTheme);},[userTheme,view?.snapshot,appearance.defaultTheme]);
 return <div className="public-chrome"><DocumentPreferences locale={locale} panel="public" theme={theme}/>
 <a className="skip-link" href="#content">{t.skip}</a>
 <div className="public-before-footer">
 <header className="site-header"><div className="wrap site-header-inner"><Brand href={localePath(locale)} mark={appearance.monogramPath}/>
 <nav className="site-nav" aria-label={t.menu}>{nav.map(n=><Link key={n.anchor} href={localePath(locale,'#'+n.anchor)}>{n.name}</Link>)}</nav>
 <div className="site-actions"><LanguageSwitch locale={locale}/><ThemeControl locale={locale} panel="public" theme={theme} onChange={v=>{setUserTheme(true);setTheme(v)}}/>
 <button ref={buttonRef} type="button" className="button compact mobile-menu-button" aria-expanded={menu} aria-controls={menuId} aria-label={menu?t.close:t.menu} title={menu?t.close:t.menu} onClick={()=>setMenu(v=>!v)}><MenuIcon open={menu}/></button></div></div>
 {menu&&<nav id={menuId} className="wrap mobile-public-nav" aria-label={t.menu} onKeyDown={e=>{if(e.key==='Escape'){setMenu(false);buttonRef.current?.focus();}}}>{nav.map(n=><Link key={n.anchor} href={localePath(locale,'#'+n.anchor)} onClick={()=>setMenu(false)}>{n.name}</Link>)}</nav>}</header>
 <main className="wrap public-main" id="content">{children}</main></div>
 <footer className="public-footer"><div className="wrap footer-inner"><Brand href={localePath(locale)} mark={appearance.monogramPath}/><WebsiteFooterLinks locale={locale}/><span className="muted small">{t.footer}</span></div></footer></div>;
}
