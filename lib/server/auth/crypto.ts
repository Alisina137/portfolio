import 'server-only';
import {createCipheriv,createDecipheriv,createHmac,randomBytes,hkdfSync,timingSafeEqual} from 'node:crypto';
import {hash,verify} from '@node-rs/argon2';
import {createOTP} from '@better-auth/utils/otp';
import {AppError} from '../http';
export function authSecret(){const x=process.env.PORTFOLIO_AUTH_SECRET;if(!x||x.length<32)throw new AppError('UNAVAILABLE','security.notConfigured');return x;}
function key(purpose:string){return Buffer.from(hkdfSync('sha256',Buffer.from(authSecret()),'portfolio-auth-v1',purpose,32));}
export function randomToken(){return randomBytes(32).toString('base64url');}
export function digest(purpose:string,value:string){return createHmac('sha256',key('digest:'+purpose)).update(value).digest('hex');}
export function encrypt(purpose:string,value:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key('encrypt:'+purpose),iv);cipher.setAAD(Buffer.from(purpose));return Buffer.concat([iv,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64url');}
export function decrypt(purpose:string,value:string){try{const b=Buffer.from(value,'base64url'),d=createDecipheriv('aes-256-gcm',key('encrypt:'+purpose),b.subarray(0,12));d.setAAD(Buffer.from(purpose));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString('utf8');}catch{throw new AppError('UNAVAILABLE','security.unavailable');}}
export const passwordOptions={memoryCost:19456,timeCost:2,parallelism:1,outputLen:32,algorithm:2 as const,version:1 as const};
export const hashPassword=(password:string)=>hash(password,passwordOptions);
export const verifyPassword=async(password:string,encoded:string)=>{try{return await verify(encoded,password,passwordOptions);}catch{return false;}};
const common=new Set(['passwordpassword','password1234','123456789012','1234567890123456','qwertyuiopasdf','qwerty123456','letmeinletmein','administrator','changeme12345','iloveyou1234','correcthorsebatterystaple']);
export function checkedPassword(value:unknown){if(typeof value!=='string'||[...value].length<12||[...value].length>128||Buffer.byteLength(value)>512||common.has(value.toLowerCase())||/^([\s\S])\1{11,}$/u.test(value))throw new AppError('INVALID_INPUT','security.passwordPolicy');return value;}
export function checkedEmail(value:unknown){if(typeof value!=='string'||value.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(value.trim())||/[\r\n]/.test(value))throw new AppError('INVALID_INPUT','security.emailInvalid');return value.trim().toLowerCase();}
export function newFactor(){return randomBytes(20).toString('base64url');}
export function otpUri(secret:string,email:string){return createOTP(Buffer.from(secret,'base64url'),{digits:6,period:30}).url('Portfolio Admin',email);}
export async function acceptedStep(secret:string,code:unknown,lastStep=0,now=Date.now()){if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;const totp=createOTP(Buffer.from(secret,'base64url'),{digits:6,period:30}),cur=Math.floor(now/30000);let matched:number|null=null;for(const step of [cur-1,cur,cur+1]){const expected=await totp.hotp(step);if(step>lastStep&&timingSafeEqual(Buffer.from(expected),Buffer.from(code)))matched=step;}return matched;}
export function newRecoveryCodes(){return Array.from({length:10},()=>randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g)!.join('-'));}
export function recoveryDigest(value:unknown){if(typeof value!=='string')return null;const normalized=value.replace(/[\s-]/g,'').toUpperCase();return /^[A-F0-9]{32}$/.test(normalized)?digest('recovery',normalized):null;}
