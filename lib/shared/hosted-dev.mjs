// Approved isolated development project only. No credentials are stored here.
export const HOSTED_DEV=Object.freeze({project:'aged-sky-24917957',branch:'br-hidden-grass-bg1ah5xn',host:'ep-royal-rice-bgjo3f8w.c-9.eu-central-1.aws.neon.tech',database:'portfolio_dev'});
export function hostedDevURL(raw,role,env=process.env){
 const bad=()=>new Error('Refusing unapproved hosted portfolio development target.');
 if(!['portfolio_runtime','portfolio_migrator'].includes(role)||env.PORTFOLIO_RUNTIME_ENV!=='development'||env.PORTFOLIO_HOSTED_DEV_APPROVED!=='true'||env.PORTFOLIO_RELEASE_APPROVED!=='false'||typeof raw!=='string')throw bad();
 let u;try{u=new URL(raw)}catch{throw bad()}
 const params=[...u.searchParams.entries()];
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==HOSTED_DEV.host||(u.port&&u.port!=='5432')||decodeURIComponent(u.username)!==role||!u.password||u.pathname!=='/'+HOSTED_DEV.database||u.hash||params.length!==1||params[0][0]!=='sslmode'||params[0][1]!=='verify-full')throw bad();
 return raw;
}
