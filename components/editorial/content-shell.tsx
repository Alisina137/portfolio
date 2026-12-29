'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Icon,type IconName,PageHeading} from '@/components/core';
export function ContentTabs({children}:{children:React.ReactNode}){
 const pathname=usePathname();
 return <div className="stack"><PageHeading title="Content" description="Manage the bilingual profile, structured content and publication history."/><nav className="tabs" aria-label="Content sections">{[{href:'/admin/content/profile',label:'Profile & About',icon:'profile' as IconName},{href:'/admin/content/skills',label:'Skills',icon:'skills' as IconName},{href:'/admin/content/experience',label:'Experience & Education',icon:'experience' as IconName},{href:'/admin/content/services',label:'Services',icon:'services' as IconName},{href:'/admin/content/cv',label:'CV',icon:'cv' as IconName},{href:'/admin/content/contact',label:'Contact details',icon:'contact' as IconName},{href:'/admin/content/drafts',label:'Drafts & revisions',icon:'drafts' as IconName}].map(t=><Link key={t.href} className={'button '+(pathname===t.href?'primary':'ghost')} aria-current={pathname===t.href?'page':undefined} href={t.href}><Icon name={t.icon}/>{t.label}</Link>)}</nav>{children}</div>;
}
