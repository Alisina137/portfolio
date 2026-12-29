import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {BookingPage} from '@/components/phase4/booking-client';
import '@/styles/phase4-bookings.css';
export const dynamic='force-dynamic';
export const metadata={title:'Consultation',robots:{index:false,follow:false},alternates:null,openGraph:null,twitter:null,referrer:'no-referrer' as const};
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}){const {locale}=await params;if(!isLocale(locale))notFound();const q=await searchParams;const fields=[['project',q.project],['service',q.service]] as const;const pair=fields.find(([,v])=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));const context=pair&&typeof pair[1]==='string'?{kind:pair[0],id:pair[1]}:null;return <BookingPage locale={locale} initialContext={context}/>}
