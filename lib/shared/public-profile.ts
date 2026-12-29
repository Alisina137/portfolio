import { z } from 'zod';
import type { Locale } from './i18n';
import type {PublicProject} from './phase3/projects';
import type {PublicSectionMap} from './phase2/sections';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
// Never accept arbitrary URLs, public bucket keys, draft references or paths outside the publication-aware route.
export const publicAssetPathSchema = z.string().regex(/^\/api\/public\/media\/[0-9a-f-]{36}\/[0-9a-f]{64}(?:\/(?:480|960|1600))?$/i);
export const publicProfileSchema = z.object({
  displayName: text(1,120),
  professionalTitle: text(1,160),
  heroIntroduction: text(1,1200),
  aboutSummary: text(1,2000),
  longerNarrative: text(1,8000).optional(),
  location: text(1,150).optional(),
  availability: z.object({
    status: z.enum(['available','limited','not_available']),
    label: text(1,180).optional(),
    description: text(1,600).optional(),
  }).optional(),
  strengths: text(1,2000).optional(),
  portrait: z.object({path: publicAssetPathSchema, alt: text(1,300)}).optional(),
});
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type PublicProjectCard=Pick<PublicProject,'id'|'slug'|'status'|'platforms'|'title'|'summary'|'technologies'|'cover'|'related'>;
export type PublicSnapshot = {
  schemaVersion: 1;
  locale: Locale;
  generation: string;
  profile: PublicProfile | null;
  sections: PublicSectionMap;
  projects: PublicProjectCard[];
  curation: {flagshipId:string|null;featuredIds:string[];orderedIds:string[]};
  publishedAt: string | null;
};
export type PublicSnapshotState = {status:'ready'; snapshot:PublicSnapshot; etag: string} | {status:'unavailable'};
export function emptyPublicSnapshot(locale: Locale): PublicSnapshot {
  return {schemaVersion:1, locale, generation:'0', profile:null, sections:{}, projects:[], curation:{flagshipId:null,featuredIds:[],orderedIds:[]}, publishedAt:null};
}
export function publicSnapshotETag(snapshot: PublicSnapshot) {
  return '"portfolio-profile-' + snapshot.locale + '-' + snapshot.generation + '"';
}
