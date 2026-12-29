import {requireOwnerPage} from '@/lib/server/owner-auth';
import {SkillsEditor} from '@/components/phase2/a/skills';
import '@/styles/phase2-a.css';
export default async function Page(){await requireOwnerPage();return <SkillsEditor/>}
