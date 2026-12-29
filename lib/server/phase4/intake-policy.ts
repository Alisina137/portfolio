import 'server-only';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {runtimeEnvironment} from '@/lib/server/config';
import {checkDatabase,getPool} from '@/lib/server/db';
import {AppError} from '@/lib/server/http';
import {communicationMode} from './communications';
import {websitePolicies} from '@/lib/shared/phase2/c';

const unavailable=()=>new AppError('UNAVAILABLE','guest.intakeUnavailable');
/**
 * Local owner/test journeys use an isolated local mail sink and a clearly
 * labeled privacy notice. Before real intake, independently approve the exact
 * current bilingual published policy revision alongside Code 7/provider gates.
 * Old capabilities for cancellation/privacy rights are not shut off by this
 * new-intake gate. No production approval is inferred from content publication.
 */
export async function assertIntakeReady(tx?:PoolClient):Promise<void>{
 if(runtimeEnvironment()!=='production')return;
 const expected=process.env.PORTFOLIO_GUEST_INTAKE_POLICY_REVISION;
 if(process.env.PORTFOLIO_RELEASE_APPROVED!=='true'||process.env.PORTFOLIO_GUEST_INTAKE_APPROVED!=='true'||!z.uuid().safeParse(expected).success||communicationMode()!=='gmail')throw unavailable();
 if(!tx)await checkDatabase();
 const reader=tx??getPool();
 const rows=(await reader.query<{locale:string;projection:unknown}>(`
 SELECT s.locale,s.projection FROM portfolio.section_public_snapshots s
 JOIN portfolio.section_records r ON r.kind=s.kind
 WHERE r.kind='policies' AND r.state='published' AND r.published_revision_id=$1 AND s.projection IS NOT NULL
 `,[expected])).rows;
 if(rows.length!==2||!['en','fa'].every(locale=>{
  const policy=websitePolicies(rows.find(r=>r.locale===locale)?.projection);
  return !!policy?.privacy&&!!policy?.terms;
 }))throw unavailable();
}
export const requireGuestIntake=assertIntakeReady;
