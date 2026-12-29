import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ProjectEditor} from '@/components/phase3/project-editor';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import '@/styles/editorial.css';
import '@/styles/phase3-project-editor.css';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();const {id}=await params;if(!z.uuid().safeParse(id).success)notFound();return <ProjectEditor key={id} id={id}/>}
