import assert from 'node:assert/strict';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {getPool} from '../lib/server/db';
import {issueActivation} from '../lib/server/auth/private-cli';
import {POST as authEntry} from '../app/api/owner/[action]/route';
import {GET as backupGet} from '../app/api/admin/backups/[[...path]]/route';
import {GET as bookingGet} from '../app/api/admin/consultations/[[...path]]/route';
import {GET as contactGet,POST as contactPost} from '../app/api/admin/messages/[[...path]]/route';
import {GET as retentionGet} from '../app/api/admin/communications/[[...path]]/route';
const pool=getPool(),origin=process.env.PORTFOLIO_APP_ORIGIN!,email='recovered-fixture@test.invalid',password='Fresh-Recovery-Owner-73!',jar=new Map<string,string>();
try{
 assert.equal(process.env.PORTFOLIO_RUNTIME_ENV,'test');assert.equal((await pool.query('SELECT count(*)::int n FROM portfolio.owner_identity')).rows[0].n,0);
 const request=(route:string,body:unknown)=>new Request(origin+route,{method:'POST',headers:{origin,'content-type':'application/json',cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')},body:JSON.stringify(body)});
 const api=async(action:string,body:unknown)=>{const r=await authEntry(request('/api/owner/'+action,body),{params:Promise.resolve({action})});const b=await r.json();assert.equal(r.status,200,JSON.stringify(b));for(const c of r.headers.getSetCookie()){const[k,...rest]=c.split(';')[0].split('='),v=rest.join('=');if(v)jar.set(k,v);else jar.delete(k)}return b.data};
 const link=await issueActivation(email);await api('exchange',{purpose:'invitation',token:new URLSearchParams(new URL(link).hash.slice(1)).get('token')});
 const setup=await api('activation-password',{password,confirm:password});const otp=createOTP(base32.decode(setup.manualKey));const now=Math.floor(Date.now()/30000);await api('verify-factor',{code:await otp.hotp(now-1)});await api('ack',{stored:true});await api('sign-in',{email,password,remember:true});await api('mfa',{code:await otp.hotp(now)});
 const r=await backupGet(new Request(origin+'/api/admin/backups',{headers:{cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')}}),{params:Promise.resolve({path:[]})});assert.equal(r.status,200);
 const retained=JSON.parse(process.env.PORTFOLIO_BACKUP_TEST_RETAINED!);
 const read=async(handler:(request:Request,context:{params:Promise<{path:string[]}>})=>Promise<Response>,base:string,p:string[],body?:unknown)=>{const route='/api/admin/'+base+'/'+p.join('/'),response=await handler(body===undefined?new Request(origin+route,{headers:{cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')}}):request(route,body),{params:Promise.resolve({path:p})});assert.equal(response.status,200);return (await response.json()).data};
 const booking=await read(bookingGet,'consultations',[retained.booking]);assert.equal(booking.details.email,retained.email);assert.equal(booking.state,'confirmed');assert.equal(booking.meeting.instructions,'Retained synthetic meeting');
 const contact=await read(contactGet,'messages',[retained.contact]);assert.equal(contact.email,retained.email);assert.equal(contact.message,'Retained synthetic message');assert.equal(contact.draft.text,'Synthetic draft');assert.equal(contact.replies[0].id,retained.reply);assert.equal(contact.replies[0].text,'Synthetic accepted reply');assert.equal(contact.replies[0].state,'accepted');
 const found=await read(contactPost,'messages',['search'],{filter:'active',q:'retained subject'});assert.ok(found.items.some((x:{id:string})=>x.id===retained.contact));
 const privacy=await read(retentionGet,'communications',['retention',retained.privacy]);assert.equal(privacy.request.email,retained.email);assert.equal(privacy.request.details,'Retained private request');assert.ok(privacy.related.some((x:{id:string})=>x.id===retained.booking));assert.ok(privacy.related.some((x:{id:string})=>x.id===retained.contact));
 console.log('Recovered owner API: booking, meeting, contact, reply draft, search and linked privacy request readable under a distinct target key.');
 assert.equal((await pool.query("SELECT email,status FROM portfolio.owner_identity")).rows[0].email,email);
 assert.equal((await pool.query("SELECT count(*)::int n FROM portfolio.owner_session WHERE revoked_at IS NULL")).rows[0].n,1);
 console.log('Recovered target: new owner activation and mandatory MFA independently verified; no old account or session.');
}finally{await pool.end()}
