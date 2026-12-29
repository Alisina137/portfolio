import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {VerifyContact} from '@/components/phase4/contact-form';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Verify message',robots:{index:false,follow:false},referrer:'no-referrer',alternates:null,openGraph:null,twitter:null};
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();return <VerifyContact locale={locale}/>}
