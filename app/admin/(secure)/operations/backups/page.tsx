import {requireOwnerPage} from '@/lib/server/owner-auth';
import {BackupsView} from '@/components/phase5/backups';
export default async function Page(){await requireOwnerPage();return <BackupsView/>}
