import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ExportsView} from '@/components/phase5/exports';
export default async function Page(){await requireOwnerPage();return <ExportsView/>;}
