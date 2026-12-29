import {z} from 'zod';
import {requireOwnerPage} from '@/lib/server/owner-auth';
import {AlertsView} from '@/components/operations/operations';
export default async function Page({searchParams}:{searchParams:Promise<{selected?:string}>}){await requireOwnerPage();const {selected}=await searchParams;return <AlertsView initialSelected={z.uuid().safeParse(selected).success?selected:undefined}/>}
