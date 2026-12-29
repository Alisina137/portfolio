import {Suspense} from 'react';
import {cookies} from 'next/headers';
import {notFound} from 'next/navigation';
import {isLocale,isTheme,chooseTheme,type Locale,type Theme} from '@/lib/shared/i18n';
import {readPublicSnapshot} from '@/lib/server/public-profile';
import {PublicShell} from '@/components/core/public-shell';
import {PublicSnapshotProvider} from '@/components/core/public-data';
import {PublicHomeSkeleton} from '@/components/core/public-skeleton';
import {websiteAppearance} from '@/lib/shared/phase2/c';
import {websiteMetadata} from '@/lib/server/phase2/website-public';
export const dynamic='force-dynamic';
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){const {locale}=await params;return isLocale(locale)?websiteMetadata(locale):{};}
async function PublishedDataBoundary({locale,theme,preferred,children}:{locale:Locale;theme:Theme;preferred:boolean;children:React.ReactNode}){
 const initial=await readPublicSnapshot(locale);
 const appearance=websiteAppearance(initial.status==='ready'?initial.snapshot.sections.appearance:undefined);
 const initialTheme=preferred?theme:appearance.defaultTheme;
 return <PublicSnapshotProvider key={locale} locale={locale} initial={initial}><PublicShell locale={locale} initialTheme={initialTheme} preferredTheme={preferred}>{children}</PublicShell></PublicSnapshotProvider>;
}
export default async function LocalizedLayout({children,params}:{children:React.ReactNode;params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();
 const cookie=await cookies();const rawTheme=cookie.get('portfolio-public-theme')?.value;const theme=chooseTheme(rawTheme),preferred=isTheme(rawTheme);
 return <Suspense fallback={<PublicShell locale={locale} initialTheme={theme} preferredTheme={preferred}><PublicHomeSkeleton locale={locale}/></PublicShell>}><PublishedDataBoundary locale={locale} theme={theme} preferred={preferred}>{children}</PublishedDataBoundary></Suspense>;
}
