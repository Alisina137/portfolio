// Private operator CLI; no public web route and no automatic deployment.
// Keys are generated locally. All production account writes require explicit Code 7
// environment and command-line confirmation.
import {generateKeyPairSync,randomBytes,randomUUID,createPublicKey,publicEncrypt,constants} from 'node:crypto';
import {mkdir,writeFile,readFile,realpath,lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir=path.join(root,'.portfolio-dev','production-owner');
const [action,confirm,input]=process.argv.slice(2);
async function directory(){await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)throw Error('Unsafe private output directory');}
async function output(name,bytes){await directory();const p=path.join(dir,name);await writeFile(p,bytes,{flag:'wx',mode:0o600});return p;}
async function passphrase(){let s='';for await(const chunk of process.stdin){s+=chunk;if(s.length>1024)throw Error('Passphrase too long');}s=s.replace(/\r?\n$/,'');if(s.length<16)throw Error('Use a distinct 16+ character passphrase, entered privately.');return s;}
if(action==='keys'){
 if(process.env.PORTFOLIO_RUNTIME_ENV==='production'||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw Error('Generate owner-held keys offline, not in a deployed runtime.');
 await directory();
 for(const name of ['archive-private.pem','archive-public.pem','auth-secret.txt','auth-secret.encrypted']){try{await lstat(path.join(dir,name));throw Error('Existing production key material retained; refusing to overwrite.')}catch(e){if(e.code!=='ENOENT')throw e;}}
 const pass=await passphrase(),keys=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase:pass}});
 const secret=randomBytes(48).toString('base64url');
 await output('archive-private.pem',keys.privateKey);
 await output('archive-public.pem',keys.publicKey);
 await output('auth-secret.encrypted',publicEncrypt({key:createPublicKey(keys.publicKey),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(secret)));
 await output('auth-secret.txt',secret);
 console.log('Private production key files generated under '+dir+'. Keep the encrypted private key and encrypted auth-secret copy offline. Enter the public PEM and auth-secret in Render using Save only; never paste either secret here. Keep the plaintext auth-secret file private and remove its working copy after verified secure custody.');
}else{
 if(confirm!=='--code7'||process.env.PORTFOLIO_RUNTIME_ENV!=='production'||process.env.PORTFOLIO_RELEASE_APPROVED!=='true'||process.env.PORTFOLIO_CODE7_OWNER_APPROVED!=='true'||process.env.NODE_ENV!=='production')throw Error('Production owner actions require explicit Code 7. No mutation attempted.');
 const {getPool}=await import('../lib/server/db.ts');
 const {issueProductionActivation,issueProductionEmergency,acknowledgeProductionEmergency,restoreProductionEmergency}=await import('../lib/server/auth/private-cli.ts');
 try{
  if(action==='activate'){if(!input)throw Error('Provide approved owner email.');const link=await issueProductionActivation(input,true);console.log('Private activation output: '+await output('activation-'+randomUUID()+'.txt',link+'\n'));}
  else if(action==='emergency'){const p=path.join(dir,'emergency-'+randomUUID()+'.json');await directory();const token=await issueProductionEmergency(p,await passphrase(),true);console.log('Encrypted offline emergency backup: '+p+'; private acknowledgement token file: '+await output('ack-'+randomUUID()+'.txt',token));}
  else if(action==='acknowledge'){if(!input)throw Error('Provide the private acknowledgement file path.');const p=path.resolve(input);if(path.dirname(p)!==dir||!/^ack-[a-f0-9-]{36}\.txt$/.test(path.basename(p))||await realpath(p)!==p)throw Error('Invalid private token file');await acknowledgeProductionEmergency((await readFile(p,'utf8')).trim(),true);console.log('Emergency key acknowledged. Retain your encrypted offline backup.');}
  else if(action==='restore'){if(!input)throw Error('Provide encrypted approved emergency file path.');if(process.env.PORTFOLIO_CODE7_EMERGENCY_RECOVERY_PROOF!=='I have independently verified the production owner and approve recovery')throw Error('Independent owner recovery confirmation missing.');const url=await restoreProductionEmergency(path.resolve(input),await passphrase(),process.env.PORTFOLIO_CODE7_EMERGENCY_RECOVERY_PROOF,true);console.log('Private recovery activation: '+await output('activation-'+randomUUID()+'.txt',url+'\n'));}
  else throw Error('Unknown private owner action.');
 }finally{await getPool().end();}
}
