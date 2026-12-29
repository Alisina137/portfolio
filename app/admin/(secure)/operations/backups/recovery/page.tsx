import {requireOwnerPage} from '@/lib/server/owner-auth';
import {RecoveryView} from '@/components/phase5/backups';
export default async function Page(){await requireOwnerPage();return <RecoveryView/>}
