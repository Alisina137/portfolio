// Pure environment guards: no secrets returned/logged, no provider calls.
// All production adapters remain disabled until separately authorized Code 7.
type Env=Record<string,string|undefined>;
export function productionApproved(env:Env=process.env){return env.PORTFOLIO_RUNTIME_ENV==='production'&&env.PORTFOLIO_RELEASE_APPROVED==='true'&&env.PORTFOLIO_HOSTED_DEV_APPROVED!=='true'}
export function singleMailbox(value:unknown):value is string{return typeof value==='string'&&value.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value)}
export function productionGmailReady(env:Env=process.env){return productionApproved(env)&&env.PORTFOLIO_MAIL_MODE==='gmail-prod'&&env.PORTFOLIO_GMAIL_PROD_APPROVED==='true'&&singleMailbox(env.PORTFOLIO_GMAIL_SENDER)&&!!env.PORTFOLIO_GMAIL_CLIENT_ID&&!!env.PORTFOLIO_GMAIL_CLIENT_SECRET&&!!env.PORTFOLIO_GMAIL_REFRESH_TOKEN}
export function productionJobsReady(env:Env=process.env){return productionGmailReady(env)&&env.PORTFOLIO_NEON_JOBS_PROD_APPROVED==='true'&&(env.PORTFOLIO_NEON_JOB_SECRET?.length??0)>=32}

export function productionArchiveReady(env:Env=process.env){
 if(!productionApproved(env)||env.PORTFOLIO_BACKUP_PROD_APPROVED!=='true'||env.PORTFOLIO_MEDIA_MODE!=='neon')return false;
 const media=env.PORTFOLIO_NEON_STORAGE_BRANCH_ID,branch=env.PORTFOLIO_NEON_BACKUP_STORAGE_BRANCH_ID,endpoint=env.PORTFOLIO_NEON_BACKUP_STORAGE_ENDPOINT,region=env.PORTFOLIO_NEON_BACKUP_STORAGE_REGION;
 if(!media||!branch||media===branch||['br-hidden-grass-bg1ah5xn'].includes(branch)||['br-hidden-grass-bg1ah5xn'].includes(media)||!/^br-[a-z0-9-]+$/.test(branch)||!/^br-[a-z0-9-]+$/.test(media)||env.PORTFOLIO_NEON_BACKUP_STORAGE_BUCKET!=='portfolio-encrypted-backups'||!region||!endpoint||!env.PORTFOLIO_NEON_BACKUP_STORAGE_ACCESS_KEY||!env.PORTFOLIO_NEON_BACKUP_STORAGE_SECRET_KEY)return false;
 try{const url=new URL(endpoint);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&url.pathname==='/'&&url.hostname.startsWith(branch+'.storage.')&&url.hostname.endsWith('.'+region+'.aws.neon.tech')}catch{return false}
}

/** Owner-only notification. No guest data, capability, record identifier or caller-controlled URL. */
export function contactOwnerNotice(origin:string,recipient:string){
 if(!singleMailbox(recipient))return null;
 try{const u=new URL(origin);if(u.origin!==origin||(!['https:','http:'].includes(u.protocol)))return null;}catch{return null;}
 const link=origin+'/admin/messages';
 return {purpose:'contact_notification' as const,recipient:recipient.toLowerCase(),link,locale:'en' as const,subject:'New verified portfolio message',text:'A verified contact message was received. Sign in to your private portfolio admin inbox to read it. If you are signed out, sign in and reopen this link.\n\n'+link};
}
/** Reconstruct fixed content, never deliver payload text or a different destination. */
export function approvedContactOwnerNotice(value:unknown,origin:string,expectedRecipient:string|undefined){
 if(!expectedRecipient||!value||typeof value!=='object')return null;
 const expected=contactOwnerNotice(origin,expectedRecipient);if(!expected)return null;
 const p=value as {purpose?:unknown;recipient?:unknown;link?:unknown};
 return p.purpose===expected.purpose&&p.recipient===expected.recipient&&p.link===expected.link?expected:null;
}
