import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ExperienceEditor} from '@/components/phase2/a/items';
import '@/styles/phase2-a.css';
export default async function Page(){await requireOwnerPage();return <ExperienceEditor/>}
