import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {PrivatePreview} from '@/components/editorial/revisions';
export default async function Page({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{revision?:string}>}){await requireOwnerPage();const {id}=await params;const {revision}=await searchParams;return <PrivatePreview key={revision??id} id={id} revision={revision}/>;}
