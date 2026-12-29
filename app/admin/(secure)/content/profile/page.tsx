import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {ProfileEditor} from '@/components/editorial/profile-editor';
export default async function Page({searchParams}:{searchParams:Promise<{media?:string}>}){await requireOwnerPage();const {media}=await searchParams;return <ProfileEditor initialMedia={media==='portrait'||media==='brand'?media:undefined}/>;}
