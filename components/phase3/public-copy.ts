import type {Locale} from '@/lib/shared/i18n';
import type {PublicProject} from '@/lib/shared/phase3/projects';

export const projectCopy={
 en:{
  work:'Work',workIntro:'Explore published projects, their current status and the work behind them.',flagship:'Flagship project',featured:'Featured projects',all:'All projects',viewAll:'View all projects',hideAll:'Hide project list',browse:'Browse projects',search:'Search projects',searchHint:'Search titles, technologies and descriptions',platform:'Platform',allPlatforms:'All platforms',status:'Status',allStatuses:'All statuses',completed:'Completed','in-development':'In development',clear:'Clear filters',none:'No projects have been published yet.',noneDescription:'Check back when new case studies are available.',noResults:'No projects match your filters.',results:(shown:number,total:number)=>shown+' of '+total+' projects',more:'Show more projects',caseStudy:'Read case study',noCover:'No cover image published',unavailableImage:'Image unavailable',retryImage:'Try image again',back:'Back to Work',overview:'Overview',problem:'Problem',role:'My role',features:'Features',architecture:'Architecture',challenges:'Challenges',outcomes:'Outcomes',technologies:'Technologies',walkthrough:'Project walkthrough',gallery:'Gallery',viewImage:'View image',closeGallery:'Close gallery',previous:'Previous image',next:'Next image',zoomIn:'Zoom in',zoomOut:'Zoom out',imagePosition:(index:number,count:number)=>'Image '+index+' of '+count,links:'Verified links',relatedProjects:'Related projects',relatedSkills:'Related skills',relatedServices:'Related services',exploreEvidence:'Technical evidence',selectEvidence:'Select a published skill or project to explore.',skill:'Skill',project:'Project',openEvidence:'View details',caseUnavailable:'This case study is no longer available.',
 },
 fa:{
  work:'نمونه‌کارها',workIntro:'پروژه‌های منتشرشده، وضعیت فعلی و جزئیات کار را بررسی کنید.',flagship:'پروژه شاخص',featured:'پروژه‌های برگزیده',all:'همه پروژه‌ها',viewAll:'مشاهده همه پروژه‌ها',hideAll:'پنهان کردن فهرست پروژه‌ها',browse:'مرور پروژه‌ها',search:'جستجوی پروژه‌ها',searchHint:'جستجو در عنوان، فناوری‌ها و توضیحات',platform:'پلتفرم',allPlatforms:'همه پلتفرم‌ها',status:'وضعیت',allStatuses:'همه وضعیت‌ها',completed:'تکمیل‌شده','in-development':'در حال توسعه',clear:'پاک کردن فیلترها',none:'هنوز پروژه‌ای منتشر نشده است.',noneDescription:'پس از انتشار نمونه‌کارهای جدید دوباره سر بزنید.',noResults:'پروژه‌ای مطابق فیلترهای شما یافت نشد.',results:(shown:number,total:number)=>shown+' از '+total+' پروژه',more:'نمایش پروژه‌های بیشتر',caseStudy:'مطالعه جزئیات پروژه',noCover:'تصویر اصلی منتشر نشده است',unavailableImage:'تصویر در دسترس نیست',retryImage:'تلاش دوباره برای تصویر',back:'بازگشت به نمونه‌کارها',overview:'معرفی',problem:'مسئله',role:'نقش من',features:'ویژگی‌ها',architecture:'معماری',challenges:'چالش‌ها',outcomes:'نتایج',technologies:'فناوری‌ها',walkthrough:'مرور تصویری پروژه',gallery:'گالری',viewImage:'مشاهده تصویر',closeGallery:'بستن گالری',previous:'تصویر قبلی',next:'تصویر بعدی',zoomIn:'بزرگ‌نمایی',zoomOut:'کوچک‌نمایی',imagePosition:(index:number,count:number)=>'تصویر '+index+' از '+count,links:'پیوندهای تأییدشده',relatedProjects:'پروژه‌های مرتبط',relatedSkills:'مهارت‌های مرتبط',relatedServices:'خدمات مرتبط',exploreEvidence:'نمونه‌های مهارت فنی',selectEvidence:'یک مهارت یا پروژه منتشرشده را انتخاب کنید.',skill:'مهارت',project:'پروژه',openEvidence:'مشاهده جزئیات',caseUnavailable:'این نمونه‌کار دیگر در دسترس نیست.',
 }
} as const;
export function projectHref(locale:Locale,slug:PublicProject['slug']){return '/'+locale+'/projects/'+encodeURIComponent(slug);}
export function safeProjectUrl(value:string):boolean{
 try{const url=new URL(value);return value.length<=2000&&url.protocol==='https:'&&!!url.hostname&&!url.username&&!url.password&&!url.port&&!/[\x00-\x20\x7f]/.test(value)&&url.hostname.includes('.')&&!url.hostname.endsWith('.local')&&!url.hostname.endsWith('.internal')&&!/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)&&!/(^|\.)localhost\.?$/i.test(url.hostname);}catch{return false;}
}
export function safeProjectImage(value:string):boolean{
 return /^\/api\/public\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i.test(value)&&!value.includes('..')
}

const mediaClassifications={
 en:{portrait_photo:'Portrait',concept_illustration:'Concept illustration (not an actual screenshot)',reviewed_still:'Reviewed image',project_screenshot:'Project screenshot',project_diagram:'Project diagram',project_cover:'Project cover'},
 fa:{portrait_photo:'عکس چهره',concept_illustration:'تصویر مفهومی (نه تصویر واقعی صفحه)',reviewed_still:'تصویر بررسی‌شده',project_screenshot:'تصویر صفحه پروژه',project_diagram:'نمودار پروژه',project_cover:'تصویر اصلی پروژه'},
} as const;
export function classificationLabel(locale:Locale,value?:string){
 const labels=mediaClassifications[locale];
 return value&&Object.hasOwn(labels,value)?labels[value as keyof typeof labels]:'';
}
