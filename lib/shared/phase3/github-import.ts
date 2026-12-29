import {z} from 'zod';
export const importFields=['title','summary','language','repositoryLink'] as const;
export type ImportField=typeof importFields[number];
const importText=(n:number)=>z.string().trim().max(n);
export const metadataSchema=z.object({repository:importText(150),title:importText(100),summary:importText(350),language:importText(80),repositoryUrl:z.string().max(220).regex(/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/)}).strict();
export type PublicRepositoryMetadata=z.infer<typeof metadataSchema>;
export type ImportReview={metadata:PublicRepositoryMetadata;receipt:string};
export const importSelectionSchema=z.object({receipt:z.string().regex(/^[a-f0-9]{64}$/),fields:z.array(z.enum(importFields)).min(1).max(4).refine(v=>new Set(v).size===v.length),confirmed:z.literal(true)}).strict();
/** Accept a canonical public repository identity, not an arbitrary remote URL. */
export function repositoryIdentity(value:unknown):{owner:string;name:string}|null{
 if(typeof value!=='string'||value.length>220)return null;
 let input=value.trim();
 if(input.startsWith('https://github.com/'))input=input.slice('https://github.com/'.length);
 const parts=input.split('/');
 if(parts.length!==2)return null;
 const [owner,name]=parts;
 if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)||!/^[A-Za-z0-9_.-]{1,100}$/.test(name)||name==='.'||name==='..'||name.endsWith('.git'))return null;
 return {owner,name};
}
