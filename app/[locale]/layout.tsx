import {Suspense} from 'react';
import {cookies} from 'next/headers';
import {notFound} from 'next/navigation';
import {isLocale,chooseTheme,type Locale} from '@/lib/shared/i18n';
import {readPublicSnapshot} from '@/lib/server/public-profile';
import {PublicShell} from '@/components/core/public-shell';
import {PublicSnapshotProvider} from '@/components/core/public-data';
import {PublicHomeSkeleton} from '@/components/core/public-skeleton';
export const dynamic='force-dynamic';
async function PublishedDataBoundary({locale,children}:{locale:Locale;children:React.ReactNode}){
 const initial=await readPublicSnapshot(locale);
 return <PublicSnapshotProvider key={locale} locale={locale} initial={initial}>{children}</PublicSnapshotProvider>;
}
export default async function LocalizedLayout({children,params}:{children:React.ReactNode;params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();
 const cookie=await cookies();const theme=chooseTheme(cookie.get('portfolio-public-theme')?.value);
 return <PublicShell locale={locale} initialTheme={theme}><Suspense fallback={<PublicHomeSkeleton locale={locale}/>}><PublishedDataBoundary locale={locale}>{children}</PublishedDataBoundary></Suspense></PublicShell>;
}
