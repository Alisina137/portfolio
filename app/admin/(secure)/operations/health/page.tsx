import {requireOwnerPage} from '@/lib/server/owner-auth';
import {HealthView} from '@/components/operations/operations';
export default async function Page(){await requireOwnerPage();return <HealthView/>}
