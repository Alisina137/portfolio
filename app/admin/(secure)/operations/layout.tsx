import '@/styles/operations.css';
import {OperationsTabs} from '@/components/operations/operations';
import {requireOwnerPage} from '@/lib/server/owner-auth';
export default async function Layout({children}:{children:React.ReactNode}){await requireOwnerPage();return <OperationsTabs>{children}</OperationsTabs>}
