'use client';
import {useParams} from 'next/navigation';
import {chooseLocale,publicLabels} from '@/lib/shared/i18n';
export default function ErrorPage({reset}:{error:Error;reset:()=>void}){const t=publicLabels[chooseLocale(useParams().locale)];return <section className="panel state-panel" role="alert"><h1>{t.generalError}</h1><button className="button primary" onClick={reset}>{t.retry}</button></section>;}
