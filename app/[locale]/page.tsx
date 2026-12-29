import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {PublicHome} from '@/components/core/public-home';
export default async function Page({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();return <PublicHome locale={locale}/>;
}
