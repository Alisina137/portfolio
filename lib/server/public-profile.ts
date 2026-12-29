import 'server-only';
import { unstable_cache, revalidateTag } from 'next/cache';
import {cache} from 'react';
import {sectionDefinitions} from './phase2/registry';
import type {SectionKind,PublicSectionMap} from '@/lib/shared/phase2/sections';
import {skillsPublicSchema,servicesPublicSchema,experiencePublicSchema} from '@/lib/shared/phase2/a';
import {websiteLayout} from '@/lib/shared/phase2/c';
import {contactPublicSchema} from '@/lib/shared/phase2/b';
import { createHash } from 'node:crypto';
import {getRuntimeDatabaseURL,runtimeEnvironment} from './config';
import type { PoolClient } from 'pg';
import { checkDatabase,getPool } from './db';
import { AppError } from './http';
import { emptyPublicSnapshot, publicProfileSchema, publicSnapshotETag,type PublicProfile,type PublicSnapshot,type PublicSnapshotState } from '../shared/public-profile';
import type { Locale } from '../shared/i18n';
import {sanitizePublicProjects} from '@/lib/shared/phase3/projects';
import {sanitizePublicCuration} from '@/lib/shared/phase3/curation';

const publishedTags={en:'portfolio-public-profile-en',fa:'portfolio-public-profile-fa'} as const;
type SnapshotRow={generation:string;profile:unknown;published_at:Date|null;sections:Record<string,unknown>;private_identity:string|null;projects:unknown;curation:unknown};
// A single SQL statement reads the shared homepage generation, profile and all
// currently published section projections. A draft or historic row is never selected.
async function databaseSnapshot(locale:Locale):Promise<PublicSnapshot>{
  await checkDatabase();
  const {rows}=await getPool().query<SnapshotRow>(`
    SELECT g.generation,p.profile,GREATEST(p.published_at,(SELECT max(s.published_at) FROM portfolio.section_public_snapshots s WHERE s.locale=$1),(SELECT max(s.published_at) FROM portfolio.project_public_snapshots s WHERE s.locale=$1)) AS published_at,
    COALESCE((SELECT jsonb_object_agg(s.kind,s.projection) FROM portfolio.section_public_snapshots s JOIN portfolio.section_records r ON r.kind=s.kind WHERE s.locale=$1 AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL),'{}'::jsonb) AS sections,
    COALESCE((SELECT jsonb_agg(s.projection ORDER BY s.slug) FROM portfolio.project_public_snapshots s JOIN portfolio.project_records r ON r.id=s.project_id WHERE s.locale=$1 AND r.state='published' AND r.published_revision_id IS NOT NULL AND s.projection IS NOT NULL),'[]'::jsonb) AS projects,
    (SELECT jsonb_build_object('flagshipId',published_flagship_id,'featuredIds',published_featured_ids,'orderedIds',published_ordered_ids) FROM portfolio.project_curation LIMIT 1) AS curation,
    (SELECT lower(email) FROM portfolio.owner_identity WHERE singleton=true) AS private_identity
    FROM portfolio.publication_generation g LEFT JOIN portfolio.public_snapshots p ON p.locale=$1 WHERE g.singleton=true`,[locale]);
  if(!rows.length)return emptyPublicSnapshot(locale);
  const row=rows[0];
  const parsed=row.profile===null?null:publicProfileSchema.safeParse(row.profile);
  if(parsed!==null&&!parsed.success)throw new AppError('UNAVAILABLE','service.unavailable');
  const sections:PublicSectionMap={};
  for(const [kind,value] of Object.entries(row.sections??{})){const def=sectionDefinitions.get(kind as SectionKind);if(!def)continue;const safe=def.publicSchema.safeParse(value);if(safe.success)sections[kind as SectionKind]=safe.data;}
  const layout=websiteLayout(sections.layout);
  for(const k of layout.hidden)delete sections[k];
  const skills=skillsPublicSchema.safeParse(sections.skills),eligible=new Map(skills.success?skills.data.categories.flatMap(c=>c.skills.map(s=>[s.id,s.name] as const)):[]);
  const exp=experiencePublicSchema.safeParse(sections.experience);if(exp.success)sections.experience={entries:exp.data.entries.map(e=>({...e,relatedSkills:e.relatedSkills?.flatMap(x=>eligible.has(x.id)?[{id:x.id,name:eligible.get(x.id)!}]:[])}))};
  const services=servicesPublicSchema.safeParse(sections.services);if(services.success)sections.services={items:services.data.items.map(e=>({...e,relatedSkills:e.relatedSkills?.flatMap(x=>eligible.has(x.id)?[{id:x.id,name:eligible.get(x.id)!}]:[])}))};
  // Defense in depth: never expose a current owner-login email if a historic
  // contact address matches it. The dedicated auth transition also rejects collisions.
  const contact=contactPublicSchema.safeParse(sections.contact);if(contact.success)sections.contact={...contact.data,channels:contact.data.channels.filter(c=>!(c.kind==='email'&&c.href.slice(7).toLowerCase()===row.private_identity))};
  const projects=sanitizePublicProjects(row.projects,new Set(eligible.keys()),new Set(services.success?services.data.items.map(item=>item.id):[])).map(({id,slug,status,platforms,title,summary,technologies,cover,related})=>({id,slug,status,platforms,title,summary,technologies,cover,related}));
  const curation=sanitizePublicCuration(row.curation,projects.map(p=>p.id));
  return {schemaVersion:1,locale,generation:String(row.generation),profile:parsed===null?null:parsed.data,sections,projects,curation,publishedAt:row.published_at?.toISOString()??null};
}
const cachedEN=unstable_cache((_namespace:string)=>databaseSnapshot('en'),['portfolio-public-profile-v3-en'],{tags:[publishedTags.en],revalidate:60});
const cachedFA=unstable_cache((_namespace:string)=>databaseSnapshot('fa'),['portfolio-public-profile-v3-fa'],{tags:[publishedTags.fa],revalidate:60});
function cacheNamespace(){const url=new URL(getRuntimeDatabaseURL());return createHash('sha256').update([runtimeEnvironment(),url.hostname,url.port,url.pathname].join('|')).digest('hex');}
export const readPublicSnapshot=cache(async function(locale:Locale):Promise<PublicSnapshotState>{
  try {
    const namespace=cacheNamespace();const snapshot=await (locale==='en'?cachedEN(namespace):cachedFA(namespace));
    return {status:'ready',snapshot,etag:publicSnapshotETag(snapshot)};
  } catch {return {status:'unavailable'};}
});
// Direct uncached helper for transaction and integration tests. Never reads private/editorial tables.
export const queryPublishedSnapshot=databaseSnapshot;
/** C uses this *inside* the same authorized exact-revision publication transaction. */
export async function publishProfiles(client:PoolClient, profiles:{en:PublicProfile|null;fa:PublicProfile|null}):Promise<string>{
  if((profiles.en===null)!==(profiles.fa===null))throw new AppError('INVALID_INPUT','content.bilingualRequired');
  const e=profiles.en===null?null:publicProfileSchema.safeParse(profiles.en);
  const f=profiles.fa===null?null:publicProfileSchema.safeParse(profiles.fa);
  if((e!==null&&!e.success)||(f!==null&&!f.success))throw new AppError('INVALID_INPUT','content.invalidPublicProfile');
  const {rows}=await client.query<{generation:string}>('UPDATE portfolio.publication_generation SET generation=generation+1 WHERE singleton=true RETURNING generation');
  const generation=String(rows[0]?.generation??'');
  if(!generation)throw new AppError('UNAVAILABLE','service.unavailable');
  await client.query('INSERT INTO portfolio.public_snapshots(locale,schema_version,generation,profile,published_at) VALUES($1,1,$3,$4::jsonb,now()),($2,1,$3,$5::jsonb,now()) ON CONFLICT(locale) DO UPDATE SET schema_version=EXCLUDED.schema_version,generation=EXCLUDED.generation,profile=EXCLUDED.profile,published_at=EXCLUDED.published_at',['en','fa',generation,e===null?null:JSON.stringify(e.data),f===null?null:JSON.stringify(f.data)]);
  return generation;
}
/** Only call after the transaction commits. Expiration is bounded by 60s if invalidation fails. */
export function invalidatePublicProfile():void{
  revalidateTag(publishedTags.en,{expire:0});revalidateTag(publishedTags.fa,{expire:0});
}
