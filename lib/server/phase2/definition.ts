import 'server-only';
import type {PoolClient} from 'pg';
import type {z} from 'zod';
import type {Locale} from '@/lib/shared/i18n';
import type {SectionKind} from '@/lib/shared/phase2/sections';
/** Each domain independently supplies explicit private draft and guest projection schemas.
 * Validation may query eligible referenced data inside the publication transaction.
 * The projection must never expose a draft, internal object key, or privileged identity. */
export interface SectionDefinition<T extends object,P extends object>{
 kind:SectionKind; schema:z.ZodType<T>; publicSchema:z.ZodType<P>; blank:()=>T;
 validate:(draft:T,tx:PoolClient)=>Record<string,string>|Promise<Record<string,string>>;
 project:(draft:T,locale:Locale,tx:PoolClient)=>P|null|Promise<P|null>;
 assetReferences?:(draft:T)=>Array<{assetId:string;role:string}>;
 publicMediaPaths?:(projection:P)=>string[];
}
