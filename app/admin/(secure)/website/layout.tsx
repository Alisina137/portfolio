import {requireOwnerPage} from '@/lib/server/owner-auth';
import {WebsiteTabs} from '@/components/phase2/website-editor';
export default async function Layout({children}:{children:React.ReactNode}){await requireOwnerPage();return <WebsiteTabs>{children}</WebsiteTabs>;}
