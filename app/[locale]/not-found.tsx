import Link from 'next/link';
import {headers} from 'next/headers';
import {chooseLocale,publicLabels,localePath} from '@/lib/shared/i18n';
export default async function NotFound(){const locale=chooseLocale((await headers()).get('x-portfolio-locale')),t=publicLabels[locale];return <section className="panel state-panel"><span className="eyebrow">404</span><h1>{t.notFound}</h1><Link className="button primary" href={localePath(locale)}>{t.home}</Link></section>;}
