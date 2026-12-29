import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {AssetDetailsView} from '@/components/editorial/media-picker';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();return <AssetDetailsView id={(await params).id}/>}
