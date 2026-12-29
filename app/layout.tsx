import type {Metadata} from 'next';
import {cookies,headers} from 'next/headers';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-arabic';
import '@/styles/globals.css';
import {chooseLocale,chooseTheme,localeDir} from '@/lib/shared/i18n';
export const metadata:Metadata={title:'Alisina Sarwari · Portfolio',description:'Alisina Sarwari portfolio',robots:{index:false,follow:false}};
export default async function RootLayout({children}:{children:React.ReactNode}){
  const h=await headers(),c=await cookies();
  const panel=h.get('x-portfolio-panel')==='admin'?'admin':'public';
  const locale=panel==='admin'?'en':chooseLocale(h.get('x-portfolio-locale'));
  const theme=chooseTheme(c.get('portfolio-'+panel+'-theme')?.value);
  return <html lang={locale} dir={localeDir(locale)} data-theme={theme} data-panel={panel}><body>{children}</body></html>;
}
