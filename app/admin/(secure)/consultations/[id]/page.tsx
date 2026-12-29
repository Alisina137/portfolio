import {notFound} from 'next/navigation';
import {z} from 'zod';
import {ConsultationDetail} from '@/components/phase4/consultation-admin';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;if(!z.uuid().safeParse(id).success)notFound();return <ConsultationDetail id={id}/>}
