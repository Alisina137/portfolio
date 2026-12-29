import 'server-only';
import type {PoolClient} from 'pg';
import {assetForReference} from '@/lib/server/editorial/media';
import {AppError} from '@/lib/server/http';
import type {SectionDefinition} from './definition';
import {layoutSchema,publicLayoutSchema,blankLayout,validateLayout,type LayoutDraft,appearanceSchema,publicAppearanceSchema,blankAppearance,type AppearanceDraft,type PublicAppearance,seoSchema,publicSeoSchema,blankSeo,validateSeo,type SeoDraft,type PublicSeo,policiesSchema,publicPoliciesSchema,blankPolicies,validatePolicies,POLICY_IDS,hasPolicyText,type PoliciesDraft,type PublicPolicies} from '@/lib/shared/phase2/c';

export function websiteImagePath(id:string,hash:string,variant:'480'|'960'){
 return '/api/public/website-media/'+id+'/'+hash+'/'+variant;
}
async function selectBrand(id:string|null,tx:PoolClient,variant:'480'|'960'):Promise<string|null>{
 if(!id)return null;
 const asset=await assetForReference(tx,id,true,'brand');
 return websiteImagePath(asset.id,asset.hash,variant);
}
async function checkBrand(id:string|null,tx:PoolClient,errors:Record<string,string>,field:string){
 if(!id)return;
 try{await assetForReference(tx,id,true,'brand');}
 catch(e){if(e instanceof AppError&&e.code==='INVALID_INPUT')errors[field]='Select a validated approved brand asset.';else throw e;}
}
export const layoutDefinition:SectionDefinition<LayoutDraft,LayoutDraft>={
 kind:'layout',schema:layoutSchema,publicSchema:publicLayoutSchema,blank:blankLayout,
 validate:validateLayout,project:draft=>publicLayoutSchema.parse(draft)
};
export const appearanceDefinition:SectionDefinition<AppearanceDraft,PublicAppearance>={
 kind:'appearance',schema:appearanceSchema,publicSchema:publicAppearanceSchema,blank:blankAppearance,
 assetReferences:draft=>[...(draft.monogramId?[{assetId:draft.monogramId,role:'appearance.monogram'}]:[]),...(draft.faviconId?[{assetId:draft.faviconId,role:'appearance.favicon'}]:[])],
 async validate(draft,tx){
  const errors:Record<string,string>={};await checkBrand(draft.monogramId,tx,errors,'monogramId');await checkBrand(draft.faviconId,tx,errors,'faviconId');return errors;
 },
 async project(draft,_locale,tx){
  return {defaultTheme:draft.defaultTheme,defaultLocale:'en',monogramPath:await selectBrand(draft.monogramId,tx,'480'),faviconPath:await selectBrand(draft.faviconId,tx,'480')};
 }
};
export const seoDefinition:SectionDefinition<SeoDraft,PublicSeo>={
 kind:'seo',schema:seoSchema,publicSchema:publicSeoSchema,blank:blankSeo,
 assetReferences:draft=>draft.socialImageId?[{assetId:draft.socialImageId,role:'seo.social'}]:[],
 async validate(draft,tx){
  const errors=validateSeo(draft);
  await checkBrand(draft.socialImageId,tx,errors,'socialImageId');
  // In Phase 2 the only SEO target is a currently published bilingual homepage.
  const q=await tx.query<{n:number}>("SELECT count(*)::int AS n FROM portfolio.public_snapshots WHERE locale IN ('en','fa') AND profile IS NOT NULL");
  if(q.rows[0]?.n!==2)errors.target='Publish the bilingual public profile first.';
  return errors;
 },
 async project(draft,locale,tx){
  const v=draft[locale];
  return {title:v.title,description:v.description,socialTitle:v.socialTitle||v.title,socialDescription:v.socialDescription||v.description,socialImagePath:await selectBrand(draft.socialImageId,tx,'960'),socialImageAlt:draft.socialImageId?v.socialImageAlt:''};
 }
};
export const policiesDefinition:SectionDefinition<PoliciesDraft,PublicPolicies>={
 kind:'policies',schema:policiesSchema,publicSchema:publicPoliciesSchema,blank:blankPolicies,
 validate:validatePolicies,
 async project(draft,locale,tx){
  const row=(await tx.query<{published:Date;version:number}>(`SELECT transaction_timestamp() AS published,rev.sequence AS version FROM portfolio.section_records rec JOIN portfolio.section_revisions rev ON rev.id=rec.draft_revision_id WHERE rec.kind='policies'`)).rows[0];
  if(!row)throw new AppError('UNAVAILABLE','content.publicationUnavailable');
  // The published revision is genuinely timestamped in the same transaction. The
  // persisted record version before the publication mutation is the reviewed version.
  const result:PublicPolicies={effectiveAt:row.published.toISOString(),version:Math.max(1,row.version)};
  for(const id of POLICY_IDS)if(hasPolicyText(draft[id]))result[id]=draft[id][locale];
  return publicPoliciesSchema.parse(result);
 }
};
