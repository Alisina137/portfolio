'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useState,useEffect,useRef,useId} from 'react';
import type {Locale,Theme} from '@/lib/shared/i18n';
import {publicLabels,localePath} from '@/lib/shared/i18n';
import {DocumentPreferences,ThemeControl,LanguageSwitch} from './preferences';
import {Icon,type IconName} from './icons';
import {hydratedControl} from './hydration-control';
import {useOptionalPublicSnapshot} from './public-data';
import {websiteAppearance} from '@/lib/shared/phase2/c';
import {WebsiteFooterLinks} from '@/components/phase2/public-policies';
import '@/styles/public-polish.css';


export function MenuIcon({open=false}:{open?:boolean}){return <Icon className="nav-menu-icon" name={open?'close':'menu'} size={24}/>}
export function Brand({href,admin=false,mark}:{href:string;admin?:boolean;mark?:string|null}){
 return <Link className="brand" href={href} aria-label={admin?'Portfolio Admin':'Alisina Sarwari'}><span className={"brandmark"+(mark&&!admin?" brandmark-image":"")} aria-hidden="true">{mark&&!admin?<img src={mark} alt="" width={36} height={36}/>: "AS"}</span><span className="brandname">{admin?'Portfolio Admin':'Alisina Sarwari'}</span></Link>;
}
export function PublicShell({locale,initialTheme,preferredTheme=false,children}:{locale:Locale;initialTheme:Theme;preferredTheme?:boolean;children:React.ReactNode}){
 const t=publicLabels[locale],menuId=useId(),view=useOptionalPublicSnapshot(),pathname=usePathname();const [theme,setTheme]=useState(initialTheme),[userTheme,setUserTheme]=useState(preferredTheme),[menu,setMenu]=useState(false),[activeSection,setActiveSection]=useState('');const buttonRef=useRef<HTMLButtonElement>(null);
 const bookLabel=locale==='fa'?'رزرو مشاوره':'Book a consultation';
 const appearance=websiteAppearance(view?.snapshot?.sections.appearance);const nav:Array<{anchor:string;name:string;icon:IconName}>=[{anchor:'work',icon:'projects',name:locale==='fa'?'نمونه‌کارها':'Work'},{anchor:'about',icon:'profile',name:t.about},{anchor:'services',icon:'services',name:locale==='fa'?'خدمات':'Services'},{anchor:'contact',icon:'contact',name:locale==='fa'?'تماس':'Contact'}];
 useEffect(()=>{setMenu(false);},[locale,pathname]);
 useEffect(()=>{
  if(pathname!==localePath(locale)){setActiveSection('');return;}
  const sections=['work','about','services','contact'];
  let frame=0;
  function update(){
   const header=document.querySelector('.site-header')?.getBoundingClientRect().height??72;
   let selected='';
   for(const id of sections){const node=document.getElementById(id);if(node&&node.getBoundingClientRect().top<=header+80)selected=id;}
   setActiveSection(selected);
  }
  function scroll(){cancelAnimationFrame(frame);frame=requestAnimationFrame(update);}
  scroll();window.addEventListener('scroll',scroll,{passive:true});window.addEventListener('resize',scroll);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',scroll);window.removeEventListener('resize',scroll);};
 },[locale,pathname,view?.snapshot]);
 useEffect(()=>{if(!userTheme&&view?.snapshot)setTheme(appearance.defaultTheme);},[userTheme,view?.snapshot,appearance.defaultTheme]);
 return <div className="public-chrome"><DocumentPreferences locale={locale} panel="public" theme={theme}/>
 <a className="skip-link" href="#content">{t.skip}</a>
 <div className="public-before-footer">
 <header className="site-header"><div className="wrap site-header-inner"><Brand href={localePath(locale)} mark={appearance.monogramPath}/>
 <nav className="site-nav" aria-label={t.menu}>{nav.map(n=><Link key={n.anchor} href={localePath(locale,'#'+n.anchor)} aria-current={activeSection===n.anchor?'location':undefined} className="public-nav-link"><Icon name={n.icon}/><span>{n.name}</span></Link>)}<Link className="button primary booking-header-cta" href={localePath(locale,'/book')} aria-current={pathname===localePath(locale,'/book')?'page':undefined}><Icon name="calendar"/>{bookLabel}</Link></nav>
 <div className="site-actions"><LanguageSwitch locale={locale}/><ThemeControl locale={locale} panel="public" theme={theme} onChange={v=>{setUserTheme(true);setTheme(v)}}/>
 <button ref={node=>{buttonRef.current=node;hydratedControl(node);}} data-portfolio-hydration-control="true" type="button" className="button compact mobile-menu-button" aria-expanded={menu} aria-controls={menuId} aria-label={menu?t.close:t.menu} title={menu?t.close:t.menu} onClick={()=>setMenu(v=>!v)}><MenuIcon open={menu}/></button></div></div>
 {menu&&<nav id={menuId} className="wrap mobile-public-nav" aria-label={t.menu} onKeyDown={e=>{if(e.key==='Escape'){setMenu(false);buttonRef.current?.focus();}}}>{nav.map(n=><Link key={n.anchor} href={localePath(locale,'#'+n.anchor)} aria-current={activeSection===n.anchor?'location':undefined} onClick={()=>setMenu(false)} className="public-nav-link"><Icon name={n.icon}/><span>{n.name}</span></Link>)}<Link className="button primary booking-header-cta" href={localePath(locale,'/book')} aria-current={pathname===localePath(locale,'/book')?'page':undefined} onClick={()=>setMenu(false)}><Icon name="calendar"/>{bookLabel}</Link></nav>}</header>
 <main className="wrap public-main" id="content" tabIndex={-1}>{children}</main></div>
 <footer className="public-footer"><div className="wrap footer-inner"><div className="public-footer-identity"><Brand href={localePath(locale)} mark={appearance.monogramPath}/><span className="muted small">{t.footer}</span></div><WebsiteFooterLinks locale={locale}/><Link className="public-footer-top" href={localePath(locale)}>{locale==='fa'?'صفحه اصلی نمونه‌کارها':'Portfolio home'} <Icon name="arrow-up"/></Link></div></footer></div>;
}
