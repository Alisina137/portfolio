import {requireOwnerPage} from '@/lib/server/owner-auth';
import '@/styles/editorial.css';
import {ProjectMediaLibrary} from '@/components/phase3/project-tools';
export default async function Page(){await requireOwnerPage();return <ProjectMediaLibrary/>}
