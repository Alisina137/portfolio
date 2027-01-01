'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect,useId,useRef,useState} from 'react';
import type {Theme} from '@/lib/shared/i18n';
import {Brand,MenuIcon} from './public-shell';
import {DocumentPreferences,ThemeControl} from './preferences';
import {Button} from './ui';
import {Icon as Glyph, type IconName} from './icons';
import {hydratedControl} from './hydration-control';
import {SignOutDialog} from '../auth/signout-dialog';
import '@/styles/admin-polish.css';
type NavName='dashboard'|'content'|'projects'|'consultations'|'messages'|'website'|'operations'|'settings'|'site'|'logout';
const links:Array<{href:string;label:string;icon:NavName}>=[
 {href:'/admin',label:'Dashboard',icon:'dashboard'},
 {href:'/admin/content',label:'Content',icon:'content'},
 {href:'/admin/projects',label:'Projects',icon:'projects'},
 {href:'/admin/consultations',label:'Consultations',icon:'consultations'},
 {href:'/admin/messages',label:'Messages',icon:'messages'},
 {href:'/admin/website',label:'Website',icon:'website'},
 {href:'/admin/operations',label:'Operations',icon:'operations'},
 {href:'/admin/settings',label:'Settings',icon:'settings'}
];
const navigationGroups=[{label:'Overview',items:['dashboard']},{label:'Portfolio',items:['content','projects']},{label:'Client workspace',items:['consultations','messages']},{label:'Administration',items:['website','operations','settings']}] as const;
const crumbNames:Record<string,string>={profile:'Profile',skills:'Skills',experience:'Experience & education',services:'Services',cv:'CV',contact:'Contact details',drafts:'Drafts & revisions',new:'New project',import:'Import metadata',featured:'Featured projects',media:'Media library',requests:'Requests',availability:'Availability',health:'System health',alerts:'Alerts',activity:'Activity history',delivery:'Delivery & jobs',analytics:'Analytics',exports:'Data exports',backups:'Backup & recovery',privacy:'Privacy & retention',security:'Security',sessions:'Active sessions',recovery:'Recovery'};
const navIcons:Record<NavName,IconName>={dashboard:'dashboard',content:'content',projects:'projects',consultations:'consultations',messages:'messages',website:'website',operations:'operations',settings:'settings',site:'globe',logout:'logout'};
function Chevron(){return <Glyph name="chevron-down" size={14}/>}
function ShieldMark(){return <Glyph name="privacy"/>}
function NavIcon({type}:{type:NavName}){return <Glyph name={navIcons[type]}/>}
export function AdminShell({initialTheme,ownerName,ownerAvatarPath,children}:{initialTheme:Theme;ownerName?:string;ownerAvatarPath?:string|null;children:React.ReactNode}){
 const path=usePathname(),[theme,setTheme]=useState(initialTheme),[drawer,setDrawer]=useState(false),[account,setAccount]=useState(false),[signout,setSignout]=useState(false),ref=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),accountButton=useRef<HTMLButtonElement>(null),accountMenu=useRef<HTMLDivElement>(null),title=useId(),accountId=useId();
 function active(href:string){return href==='/admin'?path===href:path===href||path.startsWith(href+'/');}
 function nav(close=false){return <nav className="admin-navigation admin-nav-groups" aria-label="Admin navigation">{navigationGroups.map(group=><div className="admin-nav-group" key={group.label}><span className="admin-nav-label">{group.label}</span>{links.filter(i=>(group.items as readonly string[]).includes(i.icon)).map(i=><Link key={i.href} href={i.href} aria-current={active(i.href)?'page':undefined} onClick={close?()=>setDrawer(false):undefined}><NavIcon type={i.icon}/><span>{i.label}</span></Link>)}</div>)}</nav>;}
 function sidebar(close=false){return <aside className="admin-sidebar"><div className="admin-sidebar-brand"><Brand href="/admin" admin/><span>Owner workspace</span></div>{nav(close)}<div className="sidebar-bottom admin-navigation"><Link href="/en" onClick={close?()=>setDrawer(false):undefined}><NavIcon type="site"/>View public site</Link><button type="button" className="sidebar-signout" onClick={()=>{setDrawer(false);setSignout(true);}}><NavIcon type="logout"/>Sign out</button><div className="admin-private-mark"><ShieldMark/> Private workspace</div></div></aside>;}
 useEffect(()=>{setDrawer(false);setAccount(false);},[path]);
 useEffect(()=>{if(!account)return;const outside=(e:PointerEvent)=>{if(!accountMenu.current?.contains(e.target as Node))setAccount(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[account]);
 useEffect(()=>{const d=ref.current;if(!d)return;if(drawer&&!d.open)d.showModal();else if(!drawer&&d.open){d.close();trigger.current?.focus();}},[drawer]);
 const current=links.find(i=>active(i.href));const sub=path.split('/')[3];const crumb=sub?(crumbNames[sub]??'Details'):null;
 const name=ownerName||'Owner',initials=ownerName?.trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join('')||'O';
 return <div className="admin-workspace"><DocumentPreferences locale="en" panel="admin" theme={theme}/><a className="skip-link" href="#admin-content">Skip to content</a>{sidebar()}
 <dialog ref={ref} className="admin-drawer" aria-labelledby={title} onCancel={e=>{e.preventDefault();setDrawer(false);}}><div className="dialog-head"><h2 id={title}>Navigation</h2><Button variant="ghost" onClick={()=>setDrawer(false)} aria-label="Close navigation"><Glyph name="close"/></Button></div>{sidebar(true)}</dialog>
 <div className="admin-content-wrap"><header className="admin-header"><div className="row"><button ref={node=>{trigger.current=node;hydratedControl(node);}} data-portfolio-hydration-control="true" type="button" className="button compact admin-toggle" aria-expanded={drawer} aria-label={drawer?"Close menu":"Menu"} title={drawer?"Close menu":"Menu"} onClick={()=>setDrawer(v=>!v)}><MenuIcon open={drawer}/></button><div className="admin-breadcrumb"><span className="admin-breadcrumb-root">Workspace</span><span className="admin-breadcrumb-separator" aria-hidden="true">/</span><strong>{current?.label??'Portfolio Admin'}</strong>{crumb&&<><span className="admin-breadcrumb-separator" aria-hidden="true">/</span><span className="admin-breadcrumb-sub">{crumb}</span></>}</div></div><div className="row"><ThemeControl panel="admin" theme={theme} onChange={setTheme}/><div className="menu-control" ref={accountMenu} onKeyDown={e=>{if(e.key==='Escape'&&account){e.preventDefault();setAccount(false);accountButton.current?.focus();}}}><button ref={node=>{accountButton.current=node;hydratedControl(node);}} data-portfolio-hydration-control="true" type="button" className="button compact ghost admin-account-trigger" aria-expanded={account} aria-controls={accountId} aria-label={name+' account menu'} onClick={()=>setAccount(v=>!v)}><span className="admin-account-avatar" aria-hidden="true">{ownerAvatarPath?<img src={ownerAvatarPath} alt="" width={32} height={32}/>:initials}</span><span className="admin-account-name">{name}<small>Portfolio owner</small></span><Chevron/></button>{account&&<div className="menu-panel" id={accountId}><Link className="button ghost" href="/en"><Glyph name="globe"/>View public site</Link><Link className="button ghost" href="/admin/settings"><Glyph name="settings"/>Settings</Link><button type="button" className="button ghost" onClick={()=>{setAccount(false);setSignout(true);}}><Glyph name="logout"/>Sign out</button></div>}</div></div></header>
 <main className="admin-content" id="admin-content" tabIndex={-1}>{children}</main></div>{signout&&<SignOutDialog onClose={()=>setSignout(false)}/>}</div>;
}
export function AdminEntryShell({initialTheme,children}:{initialTheme:Theme;children:React.ReactNode}){
 const [theme,setTheme]=useState(initialTheme);
 return <div className="admin-entry"><DocumentPreferences locale="en" panel="admin" theme={theme}/><header className="admin-entry-header"><div className="wrap row between"><Brand href="/en" admin/><ThemeControl panel="admin" theme={theme} onChange={setTheme}/></div></header><main className="admin-entry-main"><div className="admin-entry-composition"><div className="admin-entry-identity" aria-hidden="true"><div className="admin-entry-overline"><ShieldMark/> OWNER WORKSPACE</div><div className="admin-entry-motif"><span className="admin-entry-motif-orbit"/><span className="admin-entry-motif-orbit second"/><span className="admin-entry-motif-core">AS</span><span className="admin-entry-motif-node first"/><span className="admin-entry-motif-node second"/><span className="admin-entry-motif-node third"/></div><div className="admin-entry-story"><p>Build your<br/>public presence.</p><span>A private place to shape your work, manage content and connect with the people who matter.</span></div><div className="admin-entry-note"><i/> Private owner access <span>·</span> Alisina Sarwari</div></div><div className="panel admin-entry-card">{children}</div></div></main></div>;
}
