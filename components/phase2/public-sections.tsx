'use client';
import type {Locale} from '@/lib/shared/i18n';
import type {PublicSectionMap} from '@/lib/shared/phase2/sections';
import {cvPublicSchema,contactPublicSchema} from '@/lib/shared/phase2/b';
import {skillsPublicSchema,experiencePublicSchema,servicesPublicSchema} from '@/lib/shared/phase2/a';
import {Panel} from '@/components/core/ui';
import {Icon,type IconName} from '@/components/core/icons';
import Link from 'next/link';
import {useOptionalPublicSnapshot} from '@/components/core/public-data';
import {projectHref,projectCopy} from '@/components/phase3/public-copy';
import {ContactForm} from '@/components/phase4/contact-form';
import {PublicEmpty,PublicSectionHeading} from '@/components/phase3/public-section-ui';
import {websiteLayout} from '@/lib/shared/phase2/c';
import {projectWhatsApp} from '@/lib/shared/phase4/whatsapp';
type Props={sections?:PublicSectionMap;locale:Locale};
const words={
 en:{skills:'Skills',skillEmpty:'No skills have been published yet.',experience:'Experience & education',experienceEmpty:'No experience or education has been published yet.',experienceKind:'Experience',educationKind:'Education',credentialKind:'Credential',present:'Present',cv:'CV',cvEmpty:'CV is not available yet.',open:'Open',download:'Download',enFile:'English PDF',faFile:'Dari PDF',services:'Services',servicesEmpty:'No services have been published yet.',deliverables:'Deliverables',context:'Client context',related:'Related skills',contact:'Contact',contactEmpty:'Direct contact details are not available yet.',contactAction:'Contact',credential:'View reference ↗',openLink:'Open link ↗',beginner:'Beginner',intermediate:'Intermediate',advanced:'Advanced'},
 fa:{skills:'مهارت‌ها',skillEmpty:'هنوز مهارتی منتشر نشده است.',experience:'تجربه و تحصیلات',experienceEmpty:'هنوز تجربه یا تحصیلاتی منتشر نشده است.',experienceKind:'تجربه',educationKind:'تحصیلات',credentialKind:'گواهی‌نامه',present:'اکنون',cv:'رزومه',cvEmpty:'رزومه هنوز در دسترس نیست.',open:'باز کردن',download:'دانلود',enFile:'فایل انگلیسی',faFile:'فایل دری',services:'خدمات',servicesEmpty:'هنوز خدماتی منتشر نشده است.',deliverables:'موارد قابل تحویل',context:'زمینه مشتری',related:'مهارت‌های مرتبط',contact:'تماس',contactEmpty:'اطلاعات تماس مستقیم هنوز در دسترس نیست.',contactAction:'تماس',credential:'مشاهده مرجع ↗',openLink:'باز کردن پیوند ↗',beginner:'مقدماتی',intermediate:'متوسط',advanced:'پیشرفته'}
};
function choose<T>(result:{success:true;data:T}|{success:false}){return result.success?result.data:undefined}
const experienceTypeNames={en:{'full-time':'Full-time','part-time':'Part-time',contract:'Contract',internship:'Internship',freelance:'Freelance',volunteer:'Volunteer',other:'Other'},fa:{'full-time':'تمام‌وقت','part-time':'پاره‌وقت',contract:'قراردادی',internship:'کارآموزی',freelance:'آزاد',volunteer:'داوطلبانه',other:'سایر'}} as const;
const safeExternal=(value:string)=>/^https:\/\//.test(value)&&!/[\x00-\x20]/.test(value);
function ProjectEvidence({locale,id,kind}:{locale:Locale;id:string;kind:'skills'|'services'}){
 const view=useOptionalPublicSnapshot(),projects=view?.snapshot?.projects.filter(p=>p.related[kind].includes(id))??[];
 return projects.length?<div className="stack"><span className="small muted">{projectCopy[locale].relatedProjects}</span><div className="row">{projects.map(p=><Link key={p.id} className="badge" href={projectHref(locale,p.slug)}>{p.title}</Link>)}</div></div>:null;
}
function Skills({sections,locale}:Props){
 const t=words[locale],content=choose(skillsPublicSchema.safeParse(sections?.skills));
 return <div className="stack public-about-subsection" id="skills"><h3>{t.skills}</h3>{!content?.categories.length?<PublicEmpty title={t.skillEmpty} kind="skills" compact/>:content.categories.map(category=><Panel className="stack public-skill-category" key={category.id}><h4 style={{margin:0}}>{category.label}</h4>{category.summary&&<p className="muted small" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{category.summary}</p>}<div className="card-grid public-skill-grid">{category.skills.map(skill=><article id={'skill-'+skill.id} className="panel panel-tight stack public-skill-card" key={skill.id} style={{scrollMarginTop:'85px',overflowWrap:'anywhere'}}>{skill.iconPath&&<img src={skill.iconPath} alt={skill.iconAlt??''} width="36" height="36" loading="lazy" style={{objectFit:'contain'}}/>}<strong>{skill.name}</strong>{skill.description&&<p className="muted small" style={{whiteSpace:'pre-wrap'}}>{skill.description}</p>}{skill.proficiency&&<span className="badge">{t[skill.proficiency]}</span>}<ProjectEvidence locale={locale} id={skill.id} kind="skills"/></article>)}</div></Panel>)}</div>;
}
function SkillLinks({skills,sections,locale,compact=false}:{skills?:{id:string;name:string}[];sections?:PublicSectionMap;locale:Locale;compact?:boolean}){
 const visible=new Map(choose(skillsPublicSchema.safeParse(sections?.skills))?.categories.flatMap(c=>c.skills.map(s=>[s.id,s.name] as const))??[]);
 const approved=skills?.filter(s=>visible.has(s.id))??[];
 const links=(rows:typeof approved)=>rows.map(s=><a className="badge" key={s.id} href={'#skill-'+s.id}>{visible.get(s.id)}</a>);
 if(!approved.length)return null;
 if(compact)return <div className="public-service-skills"><span className="small muted">{words[locale].related}</span><div className="row public-service-tags">{links(approved.slice(0,4))}</div>{approved.length>4&&<details className="public-service-more-skills"><summary>{locale==='fa'?approved.length-4+' مهارت دیگر':'Show '+(approved.length-4)+' more skills'} <Icon name="chevron-down" size={15}/></summary><div className="row public-service-tags">{links(approved.slice(4))}</div></details>}</div>;
 return <div className="stack"><span className="small muted">{words[locale].related}</span><div className="row">{links(approved)}</div></div>;
}
function Experience({sections,locale}:Props){
 const t=words[locale],content=choose(experiencePublicSchema.safeParse(sections?.experience));
 return <div className="stack public-about-subsection experience-card-region" id="experience"><h3>{t.experience}</h3>{!content?.entries.length?<PublicEmpty title={t.experienceEmpty} kind="experience" compact/>:<div className="experience-card-grid">{content.entries.map(entry=><article className="panel stack public-experience-entry" key={entry.id} style={{overflowWrap:'anywhere'}}><div className="row between"><strong>{entry.title}</strong><span className="badge">{entry.kind==='experience'?t.experienceKind:entry.kind==='education'?t.educationKind:t.credentialKind}</span></div><p>{entry.organization}{entry.experienceType?' · '+experienceTypeNames[locale][entry.experienceType]:''}</p>{(entry.startDate||entry.endDate||entry.issueDate||entry.current)&&<p className="small muted" dir="ltr">{entry.issueDate??[entry.startDate,entry.current?t.present:entry.endDate].filter(Boolean).join(' – ')}</p>}{entry.location&&<p className="muted small">{entry.location}</p>}{entry.summary&&<p style={{whiteSpace:'pre-wrap'}}>{entry.summary}</p>}{entry.achievements.length>0&&<ul style={{marginBlock:0,paddingInlineStart:'1.25rem'}}>{entry.achievements.map((item,i)=><li key={i}>{item}</li>)}</ul>}{entry.supportingPath&&<img src={entry.supportingPath} alt={entry.supportingAlt??''} width="240" height="180" loading="lazy" style={{objectFit:'contain',maxWidth:'100%',height:'auto'}}/>}{entry.credentialLink&&safeExternal(entry.credentialLink)&&<a href={entry.credentialLink} target="_blank" rel="noopener noreferrer">{t.credential}</a>}<SkillLinks skills={entry.relatedSkills} sections={sections} locale={locale}/></article>)}</div>}</div>;
}
function CvPublic({sections,locale}:Props){const t=words[locale],cv=choose(cvPublicSchema.safeParse(sections?.cv));
 return <div className="stack public-about-subsection" id="cv"><h3>{t.cv}</h3>{!cv?<PublicEmpty title={t.cvEmpty} kind="cv" compact/>:<Panel className="stack public-cv-card"><div className="row between"><strong>{cv.label}</strong><span className="badge">{cv.language==='en'?t.enFile:t.faFile}</span></div><div className="row"><a className="button" href={cv.path}>{t.open} {cv.label}</a><a className="button primary" href={cv.path+'&download=1'}>{t.download} {cv.label}</a></div></Panel>}</div>;
}
export function AboutDetails({sections,locale}:Props){const layout=websiteLayout(sections?.layout);return <div className="stack-lg public-details">{layout.order.filter(k=>!layout.hidden.includes(k as typeof layout.hidden[number])).map(k=>k==="skills"?<Skills key={k} sections={sections} locale={locale}/>:k==="experience"?<Experience key={k} sections={sections} locale={locale}/>:k==="cv"?<CvPublic key={k} sections={sections} locale={locale}/>:null)}<div className="row"><a className="button" href="#contact">{words[locale].contactAction}</a></div></div>}
function serviceIcon(title:string):IconName{
 if(/mobile|موبایل/i.test(title))return 'smartphone';
 if(/business management|مدیریت کسب/i.test(title))return 'dashboard';
 if(/ui\/ux|رابط کاربری|نوسازی/i.test(title))return 'appearance';
 if(/backend|بک‌اند|دیتابیس/i.test(title))return 'backups';
 if(/web|وب/i.test(title))return 'website';
 return 'services';
}
export function ServicesSection({sections,locale}:Props){
 const t=words[locale],fa=locale==='fa',services=choose(servicesPublicSchema.safeParse(sections?.services));
 return <section className="section stack-lg public-editorial-section public-services-region" id="services" aria-labelledby="services-title">
  <PublicSectionHeading locale={locale} index="03" title={t.services} titleId="services-title" description={fa?'راهکارهای توسعه وب و موبایل، متناسب با نیاز پروژه شما.':'Web and mobile development services shaped around your project needs.'}/>
  {!services?.items.length?<PublicEmpty title={t.servicesEmpty} kind="services"/>:<div className="public-service-grid">
   {services.items.map(service=><article className="panel public-service-card" id={'service-'+service.id} key={service.id}>
    <div className="public-service-title"><span className="public-service-icon" aria-hidden="true"><Icon name={serviceIcon(service.title)} size={23}/></span><h3>{service.title}</h3></div>
    <p className="public-service-summary">{service.summary}</p>
    {service.deliverables?.length>0&&<div className="public-service-deliverables"><strong>{t.deliverables}</strong><ul>{service.deliverables.map((v,i)=><li key={i}><Icon name="check" size={16}/><span>{v}</span></li>)}</ul></div>}
    {service.clientContext&&<p className="public-service-context"><span className="small">{fa?'مناسب برای':'Who it’s for'}</span>{service.clientContext}</p>}
    <SkillLinks skills={service.relatedSkills} sections={sections} locale={locale} compact/>
    <ProjectEvidence locale={locale} id={service.id} kind="services"/>
    <div className="public-service-actions"><Link className="button primary" href={'/'+locale+'/book?service='+encodeURIComponent(service.id)}><Icon name="calendar" size={16}/>{fa?'درخواست مشاوره':'Book a consultation'}</Link><Link className="public-service-action" href={'/'+locale+'?contactService='+encodeURIComponent(service.id)+'#contact'}>{fa?'پرسش درباره این خدمت':'Ask about this service'}<Icon name={fa?'arrow-left':'arrow-right'} size={16}/></Link></div>
   </article>)}
  </div>}
  <div className="public-service-footer"><div className="stack"><h3>{fa?'پروژه‌ای در ذهن دارید؟':'Have a project in mind?'}</h3><p className="muted small">{fa?'برای گفتگو درباره نیازهای پروژه خود، یک مشاوره ابتدایی رایگان درخواست کنید.':'Let’s discuss your requirements in a free initial consultation.'}</p></div><div className="row"><Link className="button primary" href={'/'+locale+'/book'}>{fa?'درخواست مشاوره':'Book a consultation'}</Link><a className="button" href={projectWhatsApp(locale)} target="_blank" rel="noopener noreferrer">{fa?'پیام در واتساپ':'Contact on WhatsApp'} <Icon name={fa?'arrow-left':'arrow-right'} size={16}/></a></div></div>
 </section>;
}
export function ContactSection({sections,locale}:Props){
 const t=words[locale],fa=locale==='fa',contact=choose(contactPublicSchema.safeParse(sections?.contact));
 return <section className="section stack-lg public-editorial-section public-contact" id="contact" aria-labelledby="contact-title">
  <PublicSectionHeading locale={locale} index="04" title={contact?.heading??t.contact} titleId="contact-title" description={contact?.introduction??(fa?'برای شروع یک گفتگو، پیام بفرستید یا زمان مشاوره را بررسی کنید.':'Start a conversation by sending a message or checking consultation availability.')}/>
  <div className="public-contact-layout">
   <div className="public-contact-form"><ContactForm locale={locale} channel="whatsapp"/></div>
   <aside className="public-contact-options stack-lg">
    <div className="public-consultation-card stack"><span className="eyebrow">{fa?'مشاوره':'Consultation'}</span><h3>{fa?'درباره پروژه‌تان گفتگو کنیم.':'Let’s discuss your project.'}</h3><p>{fa?'زمان‌های موجود را برای یک مشاوره ابتدایی رایگان بررسی کنید.':'Check the available times for a free initial consultation.'}</p><Link className="button primary" href={'/'+locale+'/book'}>{fa?'زمان‌های موجود':'See available times'} <span aria-hidden="true">{fa?'←':'→'}</span></Link></div>
    {!contact?.channels.length?<PublicEmpty title={t.contactEmpty} kind="contact" compact/>:<div className="public-channel-list stack">{contact.channels.map(channel=><article className="panel stack public-channel" key={channel.id}><h3>{channel.label}</h3><a className="button" style={{overflowWrap:'anywhere'}} href={channel.href} target={channel.href.startsWith('https:')?'_blank':undefined} rel={channel.href.startsWith('https:')?'noopener noreferrer':undefined}>{channel.kind==='email'?channel.href.slice(7):channel.kind==='phone'?channel.href.slice(4):t.openLink}</a></article>)}</div>}
   </aside>
  </div>
 </section>;
}
