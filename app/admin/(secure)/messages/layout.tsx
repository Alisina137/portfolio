import {requireOwnerPage} from '@/lib/server/owner-auth';
import {MessagesWorkspace} from '@/components/phase4/messages';
import '@/styles/editorial.css';
export default async function MessagesLayout({children}:{children:React.ReactNode}){await requireOwnerPage();return <MessagesWorkspace>{children}</MessagesWorkspace>}
