import {requireOwnerPage} from '@/lib/server/owner-auth';
import {PrivacyDetailView} from '@/components/phase4/communications';
import {notFound} from 'next/navigation';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();const {id}=await params;if(!/^[0-9a-f-]{36}$/i.test(id))notFound();return <PrivacyDetailView id={id}/>;}
