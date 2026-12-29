import {requireOwnerPage} from '@/lib/server/owner-auth';
import {DeliveryView} from '@/components/phase4/communications';
export default async function Page(){await requireOwnerPage();return <DeliveryView/>;}
