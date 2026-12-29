'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {PageHeading} from '@/components/core';
export function ContentTabs({children}:{children:React.ReactNode}){
 const pathname=usePathname();
 return <div className="stack"><PageHeading title="Content" description="Manage the bilingual profile, structured content and publication history."/><nav className="tabs" aria-label="Content sections">{[{href:'/admin/content/profile',label:'Profile & About'},{href:'/admin/content/skills',label:'Skills'},{href:'/admin/content/experience',label:'Experience & Education'},{href:'/admin/content/services',label:'Services'},{href:'/admin/content/cv',label:'CV'},{href:'/admin/content/contact',label:'Contact details'},{href:'/admin/content/drafts',label:'Drafts & revisions'}].map(t=><Link key={t.href} className={'button '+(pathname===t.href?'primary':'ghost')} aria-current={pathname===t.href?'page':undefined} href={t.href}>{t.label}</Link>)}</nav>{children}</div>;
}
