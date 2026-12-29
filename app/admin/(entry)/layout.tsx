import {cookies} from 'next/headers';
import {chooseTheme} from '@/lib/shared/i18n';
import {AdminEntryShell} from '@/components/core';
export default async function EntryLayout({children}:{children:React.ReactNode}){return <AdminEntryShell initialTheme={chooseTheme((await cookies()).get('portfolio-admin-theme')?.value)}>{children}</AdminEntryShell>;}
