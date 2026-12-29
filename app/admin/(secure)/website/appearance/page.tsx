import {requireOwnerPage} from '@/lib/server/owner-auth';
import {AppearanceEditor} from '@/components/phase2/website-editor';
export default async function Page(){await requireOwnerPage();return <AppearanceEditor/>;}
