import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ContentTabs} from '@/components/editorial/content-shell';
export default async function Layout({children}:{children:React.ReactNode}){await requireOwnerPage();return <ContentTabs>{children}</ContentTabs>}
