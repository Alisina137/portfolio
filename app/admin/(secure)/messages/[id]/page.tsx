import {requireOwnerPage} from '@/lib/server/owner-auth';
import {MessageEditor} from '@/components/phase4/messages';
import {notFound} from 'next/navigation';
import {z} from 'zod';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();const {id}=await params;if(!z.uuid().safeParse(id).success)notFound();return <MessageEditor key={id} id={id}/>}
