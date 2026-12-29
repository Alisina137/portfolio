import {requireOwnerPage} from '@/lib/server/owner-auth';
import {PrivacyAdminView} from '@/components/phase4/communications';
export default async function Page(){await requireOwnerPage();return <PrivacyAdminView/>;}
