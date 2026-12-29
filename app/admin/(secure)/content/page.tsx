import {requireOwnerPage} from '@/lib/server/owner-auth';
import {redirect} from 'next/navigation';
export default async function Page(){await requireOwnerPage();redirect('/admin/content/profile')}
