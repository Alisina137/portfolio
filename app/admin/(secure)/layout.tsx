import {cookies} from 'next/headers';
import {chooseTheme} from '@/lib/shared/i18n';
import {AdminShell,OwnerCacheProvider} from '@/components/core';
import {requireOwnerPage} from '@/lib/server/owner-auth';
export const dynamic='force-dynamic';
export default async function SecureLayout({children}:{children:React.ReactNode}){
 const owner=await requireOwnerPage();
 const theme=chooseTheme((await cookies()).get('portfolio-admin-theme')?.value);
 return <OwnerCacheProvider scope={owner.sessionScope}><AdminShell initialTheme={theme} ownerName={owner.name} ownerAvatarPath={owner.avatarPath}>{children}</AdminShell></OwnerCacheProvider>;
}
