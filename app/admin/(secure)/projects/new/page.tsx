import {requireOwnerPage} from '@/lib/server/owner-auth';
import {NewProjectEditor} from '@/components/phase3/project-editor';
import '@/styles/editorial.css';
import '@/styles/phase3-project-editor.css';
export default async function Page(){await requireOwnerPage();return <NewProjectEditor/>}
