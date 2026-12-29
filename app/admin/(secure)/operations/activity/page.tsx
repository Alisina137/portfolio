import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ActivityView} from '@/components/operations/operations';
export default async function Page(){await requireOwnerPage();return <ActivityView/>}
