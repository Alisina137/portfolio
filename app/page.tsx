import {redirect} from 'next/navigation';
import {cookies} from 'next/headers';
import {chooseLocale} from '@/lib/shared/i18n';
export default async function Root(){redirect('/'+chooseLocale((await cookies()).get('portfolio-public-locale')?.value));}
