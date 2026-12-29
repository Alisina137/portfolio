import {redirect} from 'next/navigation';
import {requireOwnerPage} from '@/lib/server/owner-auth';
export default async function Page(){await requireOwnerPage();redirect('/admin/operations/health')}
