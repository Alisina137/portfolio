import {notFound} from 'next/navigation';
import {z} from 'zod';
import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ExportDownloadView} from '@/components/phase5/exports';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();const {id}=await params;if(!z.uuid().safeParse(id).success)notFound();return <ExportDownloadView id={id}/>;}
