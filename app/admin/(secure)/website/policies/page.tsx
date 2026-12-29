import {requireOwnerPage} from '@/lib/server/owner-auth';
import {PoliciesEditor} from '@/components/phase2/website-editor';
export default async function Page(){await requireOwnerPage();return <PoliciesEditor/>;}
