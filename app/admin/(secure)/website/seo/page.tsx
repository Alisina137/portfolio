import {requireOwnerPage} from '@/lib/server/owner-auth';
import {SeoEditor} from '@/components/phase2/website-editor';
export default async function Page(){await requireOwnerPage();return <SeoEditor/>;}
