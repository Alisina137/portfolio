import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertIntakeReady} from '../lib/server/phase4/intake-policy';
import {AppError} from '../lib/server/http';

test('new guest intake is isolated local/test by default and fail-closed before separately approved live policy',async()=>{
 const keys=['PORTFOLIO_RUNTIME_ENV','PORTFOLIO_RELEASE_APPROVED','PORTFOLIO_GUEST_INTAKE_APPROVED','PORTFOLIO_GUEST_INTAKE_POLICY_REVISION'] as const;
 const backup=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  process.env.PORTFOLIO_RUNTIME_ENV='test';await assertIntakeReady();
  process.env.PORTFOLIO_RUNTIME_ENV='development';await assertIntakeReady();
  process.env.PORTFOLIO_RUNTIME_ENV='production';process.env.PORTFOLIO_RELEASE_APPROVED='false';process.env.PORTFOLIO_GUEST_INTAKE_APPROVED='false';delete process.env.PORTFOLIO_GUEST_INTAKE_POLICY_REVISION;
  await assert.rejects(assertIntakeReady(),e=>e instanceof AppError&&e.status===503);
  process.env.PORTFOLIO_RELEASE_APPROVED='true';process.env.PORTFOLIO_GUEST_INTAKE_APPROVED='true';process.env.PORTFOLIO_GUEST_INTAKE_POLICY_REVISION='not-an-approved-revision';
  await assert.rejects(assertIntakeReady(),e=>e instanceof AppError&&e.status===503);
 }finally{for(const k of keys){if(backup[k]===undefined)delete process.env[k];else process.env[k]=backup[k]}}
});
