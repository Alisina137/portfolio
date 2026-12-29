import {EntryForm} from '@/components/auth/entry';
import {requireOwner} from '@/lib/server/owner-auth';
import {redirect} from 'next/navigation';
export default async function Page({searchParams}:{searchParams:Promise<{reason?:string}>}){const s=await requireOwner().catch(()=>null);if(s)redirect('/admin');return <EntryForm mode="sign-in" reason={(await searchParams).reason}/>;}
