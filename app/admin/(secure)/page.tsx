import '@/styles/operations.css';
import {DashboardView} from '@/components/operations/operations';
import {requireOwnerPage} from '@/lib/server/owner-auth';
export default async function Dashboard(){await requireOwnerPage();return <DashboardView/>}
