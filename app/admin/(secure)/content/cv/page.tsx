import {requireOwnerPage} from '@/lib/server/owner-auth';
import {CvEditor} from '@/components/phase2/b/cv-editor';
import '@/styles/editorial.css';
export default async function Page(){await requireOwnerPage();return <CvEditor/>}
