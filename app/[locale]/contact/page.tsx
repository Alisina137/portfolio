import {notFound} from 'next/navigation';
import type {Metadata} from 'next';
import Link from 'next/link';
import {isLocale} from '@/lib/shared/i18n';
import {ContactForm} from '@/components/phase4/contact-form';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Email contact',robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();
 return <section className="section stack" style={{maxWidth:760,marginInline:'auto'}}><Link href={'/'+locale+'#contact'}>{locale==='fa'?'بازگشت به تماس':'Back to contact'}</Link><h1>{locale==='fa'?'تماس با ایمیل':'Email contact'}</h1><ContactForm locale={locale}/></section>;
}
