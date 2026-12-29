import 'server-only';
import { unstable_cache, revalidateTag } from 'next/cache';
import { createHash } from 'node:crypto';
import {getRuntimeDatabaseURL,runtimeEnvironment} from './config';
import type { PoolClient } from 'pg';
import { checkDatabase,getPool } from './db';
import { AppError } from './http';
import { emptyPublicSnapshot, publicProfileSchema, publicSnapshotETag,type PublicProfile,type PublicSnapshot,type PublicSnapshotState } from '../shared/public-profile';
import type { Locale } from '../shared/i18n';

const publishedTags={en:'portfolio-public-profile-en',fa:'portfolio-public-profile-fa'} as const;
type SnapshotRow={locale:Locale;schema_version:number;generation:string;profile:unknown;published_at:Date};
async function databaseSnapshot(locale:Locale):Promise<PublicSnapshot>{
  await checkDatabase();
  const {rows}=await getPool().query<SnapshotRow>('SELECT locale,schema_version,generation,profile,published_at FROM portfolio.public_snapshots WHERE locale=$1',[locale]);
  if(!rows.length)return emptyPublicSnapshot(locale);
  const row=rows[0];
  if(row.schema_version!==1)throw new AppError('UNAVAILABLE','service.unavailable');
  // Zod object projection strips unknown keys and never exposes non-approved data fields.
  const parsed=row.profile===null?null:publicProfileSchema.safeParse(row.profile);
  if(parsed!==null && !parsed.success)throw new AppError('UNAVAILABLE','service.unavailable');
  return {schemaVersion:1,locale,generation:String(row.generation),profile:parsed===null?null:parsed.data,publishedAt:row.published_at.toISOString()};
}
const cachedEN=unstable_cache((_namespace:string)=>databaseSnapshot('en'),['portfolio-public-profile-v1-en'],{tags:[publishedTags.en],revalidate:60});
const cachedFA=unstable_cache((_namespace:string)=>databaseSnapshot('fa'),['portfolio-public-profile-v1-fa'],{tags:[publishedTags.fa],revalidate:60});
function cacheNamespace(){const url=new URL(getRuntimeDatabaseURL());return createHash('sha256').update([runtimeEnvironment(),url.hostname,url.port,url.pathname].join('|')).digest('hex');}
export async function readPublicSnapshot(locale:Locale):Promise<PublicSnapshotState>{
  try {
    const namespace=cacheNamespace();const snapshot=await (locale==='en'?cachedEN(namespace):cachedFA(namespace));
    return {status:'ready',snapshot,etag:publicSnapshotETag(snapshot)};
  } catch {return {status:'unavailable'};}
}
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
