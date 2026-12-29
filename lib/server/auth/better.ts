import 'server-only';
import {betterAuth} from 'better-auth';
import {getPool} from '../db';
import {configuredOrigin,runtimeEnvironment} from '../config';
import {authSecret,hashPassword,verifyPassword} from './crypto';
let auth:ReturnType<typeof createAuth>|undefined;
function createAuth(){return betterAuth({
 database:getPool(),baseURL:configuredOrigin(),basePath:'/api/private-unused-auth',secret:authSecret(),
 emailAndPassword:{enabled:true,disableSignUp:true,autoSignIn:false,requireEmailVerification:true,minPasswordLength:12,maxPasswordLength:128,password:{hash:hashPassword,verify:({hash,password})=>verifyPassword(password,hash)}},
 user:{modelName:'ba_user'},account:{modelName:'ba_account'},session:{modelName:'ba_session',expiresIn:60,cookieCache:{enabled:false}},verification:{modelName:'ba_verification'},
 logger:{disabled:true},telemetry:{enabled:false},advanced:{useSecureCookies:runtimeEnvironment()==='production'},rateLimit:{enabled:false},disabledPaths:['/sign-up/email','/sign-in/social','/link-social','/reset-password','/request-password-reset','/change-password','/change-email','/delete-user']
});}
export function getBetterAuth(){return auth??=createAuth();}
// Better Auth's server-only credential endpoint validates the account; its transient
// password-only session is deleted immediately and is never accepted by the owner guard.
export async function checkBetterCredential(email:string,password:string){
 try{const result=await getBetterAuth().api.signInEmail({body:{email,password,rememberMe:false},headers:new Headers({origin:configuredOrigin()})});
 if(!result?.token||!result.user?.emailVerified)return null;
 await getPool().query('DELETE FROM portfolio.ba_session WHERE token=$1',[result.token]);return result.user.id;
 }catch{return null;}
}
