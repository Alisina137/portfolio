import {createHash} from 'node:crypto';
import {z} from 'zod';
import {requireOwner} from '@/lib/server/owner-auth';
import {configuredOrigin,runtimeEnvironment} from '@/lib/server/config';
import {AppError,assertSameOrigin,jsonBody,ok,fail} from '@/lib/server/http';
export const dynamic='force-dynamic';
const fieldLimit=(section:string,field:string):number=>{
 const identifier='[0-9a-f-]{36}',match=(pattern:string)=>new RegExp('^'+pattern+'$','i').test(field);
 if(section==='skills'){
  if(match('categories\\.'+identifier+'\\.name'))return 120;
  if(match('categories\\.'+identifier+'\\.summary')||match('skills\\.'+identifier+'\\.explanation'))return 600;
  if(match('skills\\.'+identifier+'\\.icon\\.alt'))return 300;
 }
 if(section==='experience'){
  if(match('entries\\.'+identifier+'\\.(title|organization|location)'))return 160;
  if(match('entries\\.'+identifier+'\\.summary'))return 2000;
  if(match('entries\\.'+identifier+'\\.achievements\\.[0-9]{1,2}'))return 600;
  if(match('entries\\.'+identifier+'\\.supporting\\.alt'))return 300;
 }
 if(section==='services'){
  if(match('items\\.'+identifier+'\\.title'))return 160;
  if(match('items\\.'+identifier+'\\.summary'))return 2000;
  if(match('items\\.'+identifier+'\\.deliverables\\.[0-9]{1,2}'))return 600;
  if(match('items\\.'+identifier+'\\.clientContext'))return 1000;
 }
 if(section==='cv'&&field==='label')return 100;
 if(section==='contact'){
  if(field==='heading')return 120;
  if(field==='introduction')return 1600;
  if(match('channels\\.'+identifier+'\\.label'))return 100;
 }
 if(section==='project'){
  if(field==='title')return 160;
  if(field==='summary')return 600;
  if(match('(overview|problem|role|features|architecture|challenges|outcomes)'))return 8000;
  if(field==='cover.alt'||match('(walkthrough|gallery)\\.'+identifier+'\\.alt'))return 300;
  if(match('(walkthrough|gallery)\\.'+identifier+'\\.heading'))return 160;
  if(match('(walkthrough|gallery)\\.'+identifier+'\\.description'))return 3000;
  if(match('links\\.[0-9]{1,2}\\.label'))return 120;
 }
 return 0;
};
const schema=z.object({
 section:z.enum(['skills','experience','services','cv','contact','project']),
 field:z.string().max(160),
 from:z.enum(['en','fa']),source:z.string().trim().min(1).max(8000),
 sourceHash:z.string().regex(/^[0-9a-f]{64}$/),limit:z.number().int().min(1).max(8000),
}).strict().refine(v=>{const max=fieldLimit(v.section,v.field);return max>0&&v.limit<=max&&v.source.length<=max},{message:'Selected field is unavailable.'});
export async function POST(request:Request){
 try{
  assertSameOrigin(request,configuredOrigin());await requireOwner(request);
  const parsed=schema.safeParse(await jsonBody(request,65536));if(!parsed.success)throw new AppError('INVALID_INPUT','translation.invalid');
  const input=parsed.data;
  if(createHash('sha256').update(input.source).digest('hex')!==input.sourceHash)throw new AppError('CONFLICT','content.revisionChanged');
  if(runtimeEnvironment()!=='development'||process.env.PORTFOLIO_OLLAMA_ENABLED!=='true')throw new AppError('UNAVAILABLE','translation.localUnavailable');
  const model=process.env.PORTFOLIO_OLLAMA_MODEL;
  if(!model||!/^[a-zA-Z0-9_.:/-]{1,100}$/.test(model))throw new AppError('UNAVAILABLE','translation.localUnavailable');
  try{
   const response=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({model,stream:false,prompt:'Translate this selected portfolio field from '+(input.from==='en'?'English into Dari Persian':'Dari Persian into English')+'. Preserve facts and return only the translation.\n'+input.source,options:{num_predict:1200}})});
   if(!response.ok||!response.body)throw new Error();
   const reader=response.body.getReader();let length=0;const chunks:Uint8Array[]=[];
   try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>65536){await reader.cancel();throw new Error()}chunks.push(r.value)}}finally{reader.releaseLock()}
   const data=JSON.parse(Buffer.concat(chunks,length).toString('utf8')),candidate=z.string().trim().min(1).max(input.limit).safeParse(data.response);
   if(!candidate.success)throw new AppError('INVALID_INPUT','translation.tooLong');
   return ok({sourceHash:input.sourceHash,field:input.field,from:input.from,proposedText:candidate.data,engine:'local Ollama'});
  }catch(e){if(e instanceof AppError)throw e;throw new AppError('UNAVAILABLE','translation.localUnavailable')}
 }catch(e){return fail(e)}
}
