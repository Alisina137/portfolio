import {cache} from 'react';
import type {Metadata} from 'next';
import {notFound,redirect} from 'next/navigation';
import {isLocale,publicLabels,type Locale} from '@/lib/shared/i18n';
import {readPublicProject} from '@/lib/server/phase3/projects';
import {projectWebsiteMetadata} from '@/lib/server/phase2/website-public';
import {PublicCaseStudy} from '@/components/phase3/public-case';
import {projectHref} from '@/components/phase3/public-copy';

export const dynamic='force-dynamic';
type Props={params:Promise<{locale:string;slug:string}>};
const validSlug=(slug:string)=>slug.length<=180&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
const lookup=cache((locale:Locale,slug:string)=>readPublicProject(locale,slug));
export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {locale,slug}=await params;
 const fallback:Metadata={title:isLocale(locale)?publicLabels[locale].notFound:'Not available',description:'',robots:{index:false,follow:false},alternates:null,openGraph:null,twitter:null};
 if(!isLocale(locale)||!validSlug(slug))return fallback;
 try{
  const found=await lookup(locale,slug);
  if(!found)return fallback;
  if(found.canonicalSlug!==slug)return fallback;
  const project=found.project;
  return await projectWebsiteMetadata(locale,slug,project.title,project.summary,project.cover);
 }catch{return fallback;}
}
export default async function ProjectPage({params}:Props){
 const {locale,slug}=await params;
 if(!isLocale(locale)||!validSlug(slug))notFound();
 const found=await lookup(locale,slug);
 if(!found)notFound();
 if(found.canonicalSlug!==slug)redirect(projectHref(locale,found.canonicalSlug));
 return <PublicCaseStudy key={found.project.id+'-'+locale} initial={found.project} locale={locale}/>;
}
