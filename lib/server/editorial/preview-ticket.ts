import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {AppError} from '../http';
const fail=()=>new AppError('EXPIRED','media.previewExpired');
function signature(id:string,scope:string,expiry:number){
 const secret=process.env.PORTFOLIO_AUTH_SECRET;
 if(!secret||secret.length<32)throw new AppError('UNAVAILABLE','media.previewUnavailable');
 return createHmac('sha256',secret).update('media-preview-v1\0'+id+'\0'+scope+'\0'+expiry).digest('hex');
}
export function createMediaPreviewTicket(id:string,scope:string,now=Date.now()){
 const expiry=Math.floor(now/1000)+60;
 return expiry+'.'+signature(id,scope,expiry);
}
export function verifyMediaPreviewTicket(ticket:string|null,id:string,scope:string,now=Date.now()){
 if(!ticket||!/^\d{10}\.[0-9a-f]{64}$/.test(ticket))throw fail();
 const [raw,received]=ticket.split('.'),expiry=Number(raw),seconds=Math.floor(now/1000);
 if(expiry<=seconds||expiry>seconds+60)throw fail();
 if(!timingSafeEqual(Buffer.from(received,'hex'),Buffer.from(signature(id,scope,expiry),'hex')))throw fail();
}
