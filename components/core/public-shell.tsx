'use client';
import Link from 'next/link';
import {useState,useEffect,useRef,useId} from 'react';
import type {Locale,Theme} from '@/lib/shared/i18n';
import {publicLabels,localePath} from '@/lib/shared/i18n';
import {DocumentPreferences,ThemeControl,LanguageSwitch} from './preferences';


export function MenuIcon({open=false}:{open?:boolean}){return <svg className="nav-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{open?<path d="m6 6 12 12M18 6 6 18"/>:<path d="M4 6h16M4 12h16M4 18h16"/>}</svg>}
export function Brand({href,admin=false}:{href:string;admin?:boolean}){
 return <Link className="brand" href={href} aria-label={admin?'Portfolio Admin':'Alisina Sarwari'}><span className="brandmark" aria-hidden="true">AS</span><span className="brandname">{admin?'Portfolio Admin':'Alisina Sarwari'}</span></Link>;
}
export function PublicShell({locale,initialTheme,children}:{locale:Locale;initialTheme:Theme;children:React.ReactNode}){
 const t=publicLabels[locale],menuId=useId();const [theme,setTheme]=useState(initialTheme),[menu,setMenu]=useState(false);const buttonRef=useRef<HTMLButtonElement>(null);
 // Locale layout replaces only when locale changes; independent public theme remains in cookie.
 useEffect(()=>{setMenu(false);},[locale]);
 return <div className="public-chrome"><DocumentPreferences locale={locale} panel="public" theme={theme}/>
 <a className="skip-link" href="#content">{t.skip}</a>
 <div className="public-before-footer">
 <header className="site-header"><div className="wrap site-header-inner"><Brand href={localePath(locale)}/>
 <nav className="site-nav" aria-label={t.menu}><Link href={localePath(locale,'#about')}>{t.about}</Link></nav>
 <div className="site-actions"><LanguageSwitch locale={locale}/><ThemeControl locale={locale} panel="public" theme={theme} onChange={setTheme}/>
 <button ref={buttonRef} type="button" className="button compact mobile-menu-button" aria-expanded={menu} aria-controls={menuId} aria-label={menu?t.close:t.menu} title={menu?t.close:t.menu} onClick={()=>setMenu(v=>!v)}><MenuIcon open={menu}/></button></div></div>
 {menu&&<nav id={menuId} className="wrap mobile-public-nav" aria-label={t.menu} onKeyDown={e=>{if(e.key==='Escape'){setMenu(false);buttonRef.current?.focus();}}}><Link href={localePath(locale,'#about')} onClick={()=>setMenu(false)}>{t.about}</Link></nav>}</header>
 <main className="wrap public-main" id="content">{children}</main></div>
 <footer className="public-footer"><div className="wrap footer-inner"><Brand href={localePath(locale)}/><span className="muted small">{t.footer}</span></div></footer></div>;
}
