import {requireOwnerPage} from '@/lib/server/owner-auth';
import {MessagesInbox} from '@/components/phase4/messages';
export default async function Page(){await requireOwnerPage();return <MessagesInbox/>}
