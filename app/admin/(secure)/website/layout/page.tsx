import {requireOwnerPage} from '@/lib/server/owner-auth';
import {HomepageLayoutEditor} from '@/components/phase2/website-editor';
export default async function Page(){await requireOwnerPage();return <HomepageLayoutEditor/>;}
