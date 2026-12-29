import type {Metadata} from 'next';
import {cookies,headers} from 'next/headers';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-arabic';
import '@/styles/globals.css';
import {chooseLocale,chooseTheme,isTheme,localeDir} from '@/lib/shared/i18n';
import {readPublicSnapshot} from '@/lib/server/public-profile';
import {websiteAppearance} from '@/lib/shared/phase2/c';
import {rootExtensionHydrationScript} from '@/lib/shared/document-hydration';
import {DocumentHydrated} from '@/components/core/document-hydrated';
export const metadata:Metadata={title:'Alisina Sarwari · Portfolio',description:'Alisina Sarwari portfolio',robots:{index:false,follow:false},icons:{icon:'/icon.svg'}};
export default async function RootLayout({children}:{children:React.ReactNode}){
  const h=await headers(),c=await cookies();
  const panel=h.get('x-portfolio-panel')==='admin'?'admin':'public';
  const locale=panel==='admin'?'en':chooseLocale(h.get('x-portfolio-locale'));
  const raw=c.get('portfolio-'+panel+'-theme')?.value;let theme=chooseTheme(raw);
  if(panel==='public'&&!isTheme(raw)){const s=await readPublicSnapshot(locale);if(s.status==='ready')theme=websiteAppearance(s.snapshot.sections.appearance).defaultTheme;}
  return <html lang={locale} dir={localeDir(locale)} data-theme={theme} data-panel={panel} data-scroll-behavior="smooth"><head><script dangerouslySetInnerHTML={{__html:rootExtensionHydrationScript}}/></head><body><DocumentHydrated/>{children}</body></html>;
}
