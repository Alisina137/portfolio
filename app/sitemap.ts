import type {MetadataRoute} from 'next';
import {websiteSitemap} from '@/lib/server/phase2/website-public';
export const dynamic='force-dynamic';
export default async function sitemap():Promise<MetadataRoute.Sitemap>{return websiteSitemap();}
