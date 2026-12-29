import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {DraftsOverview} from '@/components/editorial/revisions';
export default async function Page(){await requireOwnerPage();return <DraftsOverview/>}
