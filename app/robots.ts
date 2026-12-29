import type {MetadataRoute} from 'next';
import {websiteRobots} from '@/lib/server/phase2/website-public';
export const dynamic='force-dynamic';
export default async function robots():Promise<MetadataRoute.Robots>{return websiteRobots();}
