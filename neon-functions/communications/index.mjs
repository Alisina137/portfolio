// Separate Neon Function entry point; never auto-deployed with application builds.
import {createHmac} from 'node:crypto';
import {parseTriggerDelivery} from '@neon/functions/triggers';
export default {async fetch(request){
 if(request.method!=='POST'||new URL(request.url).pathname!=='/cron')return new Response('Not found',{status:404});
 if(process.env.PORTFOLIO_NEON_JOBS_DEV_APPROVED!=='true'||process.env.NEON_BRANCH_ID!==process.env.PORTFOLIO_EXPECTED_DEV_BRANCH_ID||!process.env.PORTFOLIO_EXPECTED_DEV_BRANCH_ID)return new Response('Disabled',{status:403});
 const parsed=await parseTriggerDelivery(request);if(!parsed.ok||parsed.invocation.type!=='schedule')return new Response('Unauthorized',{status:401});
 const inv=parsed.invocation,scheduledAt=inv.data.scheduledAt instanceof Date?inv.data.scheduledAt.toISOString():String(inv.data.scheduledAt),invocationId=String(inv.invocationId);
 if(inv.trigger.name!=='portfolio-communications-dev')return new Response('Unauthorized',{status:401});
 const target=process.env.PORTFOLIO_DEV_JOB_ORIGIN,secret=process.env.PORTFOLIO_NEON_JOB_SECRET;
 if(!target||!secret||secret.length<32)return new Response('Disabled',{status:403});
 const origin=new URL(target);if(origin.protocol!=='https:'||origin.origin!==target)return new Response('Disabled',{status:403});
 const signature=createHmac('sha256',secret).update(scheduledAt+'\n'+invocationId).digest('hex');
 try{const r=await fetch(origin.origin+'/api/internal/communications/schedule',{method:'POST',headers:{'content-type':'application/json','x-portfolio-job-signature':signature},body:JSON.stringify({scheduledAt,invocationId}),redirect:'error',signal:AbortSignal.timeout(120_000)});return new Response(r.ok?'Accepted':'Unavailable',{status:r.ok?200:503});}catch{return new Response('Unavailable',{status:503});}
}};
