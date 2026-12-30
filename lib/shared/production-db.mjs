import {HOSTED_DEV} from './hosted-dev.mjs';
// No production target exists in development; Code 7 must configure an explicit,
// dedicated target out of band. Validate before any production connection.
function productionRoleURL(raw,env,role){
 const bad=()=>new Error('Refusing unapproved portfolio production target.');
 if(env.PORTFOLIO_RUNTIME_ENV!=='production'||env.PORTFOLIO_RELEASE_APPROVED!=='true'||env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'||typeof raw!=='string')throw bad();
 const host=env.PORTFOLIO_PRODUCTION_DATABASE_HOST,db=env.PORTFOLIO_PRODUCTION_DATABASE_NAME;
 if(!host||!/^ep-[a-z0-9-]+\.(?:c-[0-9]+\.)?[a-z0-9-]+\.(?:aws|azure|gcp)\.neon\.tech$/.test(host)||host===HOSTED_DEV.host||host.replace('-pooler.','.')===HOSTED_DEV.host||!db||!/^portfolio_[a-z0-9_]+$/.test(db)||['portfolio_dev','portfolio_test'].includes(db))throw bad();
 let u;try{u=new URL(raw)}catch{throw bad()}
 const params=[...u.searchParams.entries()];
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==host||(u.port&&u.port!=='5432')||u.username!==role||!u.password||u.pathname!=='/'+db||u.hash||params.length!==1||params[0][0]!=='sslmode'||params[0][1]!=='verify-full')throw bad();
 return raw;
}

export function productionDatabaseURL(raw,env=process.env){return productionRoleURL(raw,env,'portfolio_runtime');}
// Offline operator only: explicitly approved Code 7, same pinned direct TLS target,
// separate migration role, never a runtime or pooled connection.
export function productionMigrationURL(raw,env=process.env){if(env.PORTFOLIO_CODE7_MIGRATION_APPROVED!=='true'||String(env.PORTFOLIO_PRODUCTION_DATABASE_HOST??'').includes('-pooler.'))throw new Error('Refusing unapproved portfolio production migration.');return productionRoleURL(raw,env,'portfolio_migrator');}
