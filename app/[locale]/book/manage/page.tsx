import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {BookingManage} from '@/components/phase4/booking-client';
import '@/styles/phase4-bookings.css';
export const dynamic='force-dynamic';
export const metadata={title:'Consultation',robots:{index:false,follow:false},alternates:null,openGraph:null,twitter:null,referrer:'no-referrer' as const};
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();return <BookingManage locale={locale} verify={false}/>}
