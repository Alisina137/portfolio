import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ContactEditor} from '@/components/phase2/b/contact-editor';
import '@/styles/editorial.css';
export default async function Page(){await requireOwnerPage();return <ContactEditor/>}
