import Link from 'next/link';
import {headers} from 'next/headers';
import {chooseLocale} from '@/lib/shared/i18n';
export default async function NotFound(){const locale=chooseLocale((await headers()).get('x-portfolio-locale'));const fa=locale==='fa';return <main className="standalone-state"><div className="panel state-panel"><span className="eyebrow">404</span><h1>{fa?'این صفحه در دسترس نیست.':'This page is not available.'}</h1><p className="muted">{fa?'ممکن است آدرس نادرست باشد یا صفحه دیگر در دسترس نباشد.':'The address may be incorrect or no longer available.'}</p><Link className="button primary" href={'/'+locale}>{fa?'بازگشت به صفحهٔ اصلی':'Go to homepage'}</Link></div></main>;}
