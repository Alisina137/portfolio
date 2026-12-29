import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ProjectList} from '@/components/phase3/project-list';
import '@/styles/editorial.css';
import '@/styles/phase3-project-editor.css';
export default async function Page(){await requireOwnerPage();return <ProjectList/>}
