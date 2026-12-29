import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {isLocale} from '@/lib/shared/i18n';
import {PublishedPolicyPage} from '@/components/phase2/public-policies';
import {websiteMetadata} from '@/lib/server/phase2/website-public';
type Params={params:Promise<{locale:string}>};
export async function generateMetadata({params}:Params):Promise<Metadata>{const {locale}=await params;if(!isLocale(locale))return {robots:{index:false,follow:false}};return websiteMetadata(locale,'privacy');}
export default async function Page({params}:Params){const {locale}=await params;if(!isLocale(locale))notFound();return <PublishedPolicyPage locale={locale} kind="privacy"/>;}
