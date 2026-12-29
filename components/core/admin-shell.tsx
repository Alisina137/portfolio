'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect,useId,useRef,useState} from 'react';
import type {Theme} from '@/lib/shared/i18n';
import {Brand,MenuIcon} from './public-shell';
import {DocumentPreferences,ThemeControl} from './preferences';
import {Button} from './ui';
type Icon='dashboard'|'content'|'projects'|'website'|'operations'|'settings'|'site'|'logout';
const links:Array<{href:string;label:string;icon:Icon}>=[
 {href:'/admin',label:'Dashboard',icon:'dashboard'},
 {href:'/admin/content',label:'Content',icon:'content'},
 {href:'/admin/projects',label:'Projects',icon:'projects'},
 {href:'/admin/website',label:'Website',icon:'website'},
 {href:'/admin/operations',label:'Operations',icon:'operations'},
 {href:'/admin/settings',label:'Settings',icon:'settings'}
];
function NavIcon({type}:{type:Icon}){
 let shape:React.ReactNode;
 switch(type){case 'dashboard':shape=<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>;break;case 'content':shape=<><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v5h4M9 12h7M9 16h7"/></>;break;case 'projects':shape=<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M9 5V3h6v2M8 15h8M12 13v4"/></>;break;case 'website':shape=<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.1M10 6.5h.1M7 13h10M7 16h6"/></>;break;case 'operations':shape=<><path d="M3 12h4l3-6 4 12 3-6h4"/><rect x="2" y="3" width="20" height="18" rx="3"/></>;break;case 'settings':shape=<><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l3 3m8 8 3 3M19 5l-3 3m-8 8-3 3"/></>;break;case 'site':shape=<><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 5 3 13 0 18M12 3c-3 5-3 13 0 18"/></>;break;default:shape=<><path d="M10 3H4v18h6M10 12h11m-4-4 4 4-4 4"/></>;}
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shape}</svg>;
}
export function AdminShell({initialTheme,ownerName,ownerAvatarPath,children}:{initialTheme:Theme;ownerName?:string;ownerAvatarPath?:string|null;children:React.ReactNode}){
 const path=usePathname(),[theme,setTheme]=useState(initialTheme),[drawer,setDrawer]=useState(false),[account,setAccount]=useState(false),ref=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),accountButton=useRef<HTMLButtonElement>(null),accountMenu=useRef<HTMLDivElement>(null),title=useId(),accountId=useId();
 function active(href:string){return href==='/admin'?path===href:path===href||path.startsWith(href+'/');}
 function nav(close=false){return <nav className="admin-navigation" aria-label="Admin navigation">{links.map(i=><Link key={i.href} href={i.href} aria-current={active(i.href)?'page':undefined} onClick={close?()=>setDrawer(false):undefined}><NavIcon type={i.icon}/>{i.label}</Link>)}</nav>;}
 function sidebar(close=false){return <aside className="admin-sidebar"><Brand href="/admin" admin/>{nav(close)}<div className="sidebar-bottom admin-navigation"><Link href="/en" onClick={close?()=>setDrawer(false):undefined}><NavIcon type="site"/>View public site</Link><Link href="/admin/sign-out" onClick={close?()=>setDrawer(false):undefined}><NavIcon type="logout"/>Sign out</Link></div></aside>;}
 useEffect(()=>{setDrawer(false);setAccount(false);},[path]);
 useEffect(()=>{if(!account)return;const outside=(e:PointerEvent)=>{if(!accountMenu.current?.contains(e.target as Node))setAccount(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[account]);
 useEffect(()=>{const d=ref.current;if(!d)return;if(drawer&&!d.open)d.showModal();else if(!drawer&&d.open){d.close();trigger.current?.focus();}},[drawer]);
 return <div className="admin-workspace"><DocumentPreferences locale="en" panel="admin" theme={theme}/><a className="skip-link" href="#admin-content">Skip to content</a>{sidebar()}
 <dialog ref={ref} className="admin-drawer" aria-labelledby={title} onCancel={e=>{e.preventDefault();setDrawer(false);}}><div className="dialog-head"><h2 id={title}>Navigation</h2><Button variant="ghost" onClick={()=>setDrawer(false)} aria-label="Close navigation">×</Button></div>{sidebar(true)}</dialog>
 <div className="admin-content-wrap"><header className="admin-header"><div className="row"><button ref={trigger} type="button" className="button compact admin-toggle" aria-expanded={drawer} aria-label={drawer?"Close menu":"Menu"} title={drawer?"Close menu":"Menu"} onClick={()=>setDrawer(v=>!v)}><MenuIcon open={drawer}/></button><strong>{links.find(i=>active(i.href))?.label??'Portfolio Admin'}</strong></div><div className="row"><ThemeControl panel="admin" theme={theme} onChange={setTheme}/><div className="menu-control" ref={accountMenu} onKeyDown={e=>{if(e.key==='Escape'&&account){e.preventDefault();setAccount(false);accountButton.current?.focus();}}}><button ref={accountButton} type="button" className="button compact ghost" aria-expanded={account} aria-controls={accountId} onClick={()=>setAccount(v=>!v)}>{ownerAvatarPath&&<img src={ownerAvatarPath} alt="" width={24} height={24} style={{borderRadius:'50%',objectFit:'cover',verticalAlign:'middle',marginInlineEnd:6}}/>}{ownerName||'Owner'} ▾</button>{account&&<div className="menu-panel" id={accountId}><Link className="button ghost" href="/en">View public site</Link><Link className="button ghost" href="/admin/settings">Settings</Link><Link className="button ghost" href="/admin/sign-out">Sign out</Link></div>}</div></div></header>
 <main className="admin-content" id="admin-content">{children}</main></div></div>;
}
export function AdminEntryShell({initialTheme,children}:{initialTheme:Theme;children:React.ReactNode}){
 const [theme,setTheme]=useState(initialTheme);
 return <div className="admin-entry"><DocumentPreferences locale="en" panel="admin" theme={theme}/><header className="admin-entry-header"><div className="wrap row between"><Brand href="/en" admin/><ThemeControl panel="admin" theme={theme} onChange={setTheme}/></div></header><main className="admin-entry-main"><div className="panel admin-entry-card">{children}</div></main></div>;
}
