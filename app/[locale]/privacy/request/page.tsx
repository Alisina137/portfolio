import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {communicationMode} from '@/lib/server/phase4/communications';
import {PrivacyRequestForm} from '@/components/phase4/privacy';
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();return <PrivacyRequestForm locale={locale} localTesting={communicationMode()==='local'}/>;}
