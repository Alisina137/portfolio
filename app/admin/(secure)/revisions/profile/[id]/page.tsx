import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {RevisionHistory} from '@/components/editorial/revisions';
export default async function Page({params}:{params:Promise<{id:string}>}){await requireOwnerPage();return <RevisionHistory id={(await params).id}/>}
