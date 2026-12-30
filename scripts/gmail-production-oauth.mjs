// Owner-operated Google OAuth Desktop app flow, loopback + PKCE. No browser token,
// passwords or secrets printed; no message sent. Requires Gmail API enabled.
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdir,lstat,readFile,realpath,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const [credentialsFile,mailbox]=process.argv.slice(2);
if(!credentialsFile||!mailbox||!/^[a-z0-9._+-]+@gmail\.com$/i.test(mailbox)||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw Error('Provide the downloaded Desktop OAuth client JSON path and dedicated Gmail address. No live release.');
const file=path.resolve(credentialsFile),stat=await lstat(file);if(!stat.isFile()||stat.size>32768||await realpath(file)!==file)throw Error('Invalid credential file.');
const client=JSON.parse(await readFile(file,'utf8')).installed;
if(!client||typeof client.client_id!=='string'||typeof client.client_secret!=='string'||!client.client_id.endsWith('.apps.googleusercontent.com'))throw Error('Use a Google OAuth Desktop client configuration.');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),dir=path.join(root,'.portfolio-dev','production-owner');
await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)throw Error('Unsafe private output directory.');
const out=path.join(dir,'gmail-production.env');try{await lstat(out);throw Error('Existing Gmail credential file preserved; rotate separately.')}catch(e){if(e.code!=='ENOENT')throw e;}
const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
let resolveCode,rejectCode,handled=false;
const codePromise=new Promise((resolve,reject)=>{resolveCode=resolve;rejectCode=reject});
const server=createServer((req,res)=>{
 const u=new URL(req.url??'/', 'http://127.0.0.1');if(u.pathname!=='/oauth2callback'){res.writeHead(404);res.end('Not found');return;}
 const got=u.searchParams.get('state')??'',valid=got.length===state.length&&timingSafeEqual(Buffer.from(got),Buffer.from(state));
 if(!valid||handled){res.writeHead(400);res.end('Invalid or used authorization request');return}
 handled=true;const code=u.searchParams.get('code');if(!code||u.searchParams.has('error')){res.writeHead(400);res.end('Authorization not granted.');rejectCode(Error('OAuth consent declined.'));return}
 res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end('Authorization received. Return to PowerShell; verify the terminal result.');resolveCode(code);
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const redirect='http://127.0.0.1:'+server.address().port+'/oauth2callback',timer=setTimeout(()=>rejectCode(Error('Consent timed out.')),300000);
try{
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:client.client_id,redirect_uri:redirect,response_type:'code',scope:'openid email https://www.googleapis.com/auth/gmail.send',access_type:'offline',prompt:'consent select_account',login_hint:mailbox,state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
 console.log('Open this one-time Google consent URL on your own device and select only the dedicated portfolio mailbox:\n'+url.href);
 const code=await codePromise;
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:client.client_id,client_secret:client.client_secret,redirect_uri:redirect,code_verifier:verifier,grant_type:'authorization_code'}),redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Google token exchange failed: HTTP '+r.status);
 const token=await r.json();if(typeof token.access_token!=='string'||typeof token.refresh_token!=='string'||!String(token.scope??'').split(' ').includes('https://www.googleapis.com/auth/gmail.send'))throw Error('Offline Gmail send authorization missing.');
 const response=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+token.access_token},redirect:'error',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Mailbox identity verification failed.');const info=await response.json();
 if(info.email_verified!==true||String(info.email??'').toLowerCase()!==mailbox.toLowerCase())throw Error('Selected email is not the dedicated mailbox. No credentials saved.');
 const fields={PORTFOLIO_GMAIL_SENDER:mailbox.toLowerCase(),PORTFOLIO_GMAIL_CLIENT_ID:client.client_id,PORTFOLIO_GMAIL_CLIENT_SECRET:client.client_secret,PORTFOLIO_GMAIL_REFRESH_TOKEN:token.refresh_token};for(const v of Object.values(fields))if(typeof v!=='string'||/[\r\n"']/g.test(v))throw Error('Invalid OAuth credential format.');
 await writeFile(out,Object.entries(fields).map(([k,v])=>k+'='+v).join('\n')+'\n',{flag:'wx',mode:0o600});
 console.log('Dedicated Gmail identity verified. Private credentials saved to '+out+'. Copy only into Render Environment using Save only. No email sent. Ensure the Google OAuth app is not left in testing status with a seven-day refresh token.');
}finally{clearTimeout(timer);await new Promise(resolve=>server.close(resolve));}
