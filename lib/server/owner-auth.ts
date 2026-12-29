import 'server-only';
import {headers} from 'next/headers';
import {cache} from 'react';
import type { PoolClient } from 'pg';
import {getPool,withTransaction,checkDatabase} from './db';
import {AppError,assertSameOrigin} from './http';
import {configuredOrigin,runtimeEnvironment} from './config';
import {digest} from './auth/crypto';
export type OwnerSession={userId:string;email:string;name:string;sessionId:string;sessionScope:string;avatarPath:string|null;epoch:number;version:number};
export const SESSION_COOKIE=()=>runtimeEnvironment()==='production'?'__Host-portfolio-owner':'portfolio-owner';
export const ENTRY_COOKIE=()=>runtimeEnvironment()==='production'?'__Secure-portfolio-entry':'portfolio-entry';
export function cookieToken(h:Headers,name:string){const item=(h.get('cookie')??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='));const value=item?.slice(name.length+1);return value&&/^[A-Za-z0-9_-]{43}$/.test(value)?value:null;}
export const unauth=()=>new AppError('UNAUTHORIZED','security.signInRequired');
export async function ownerFromHeaders(h:Headers,tx?:PoolClient,touch=false):Promise<OwnerSession>{
 const token=cookieToken(h,SESSION_COOKIE());if(!token)throw unauth();if(!tx)await checkDatabase();
 const run=async(client:PoolClient)=>{
 const marker=(await client.query<{environment_kind:string}>('SELECT environment_kind FROM portfolio.portfolio_environment WHERE singleton=true')).rows[0];
 if(marker?.environment_kind!==runtimeEnvironment())throw new AppError('UNAVAILABLE','service.unavailable');
 await client.query('SELECT id FROM portfolio.owner_identity WHERE singleton=true FOR UPDATE');
 const r=await client.query<OwnerSession>(`SELECT o.id AS "userId",o.email,p.display_name AS name,s.id AS "sessionId",s.scope AS "sessionScope",CASE WHEN p.avatar_key IS NULL THEN NULL ELSE '/api/admin/avatar?v='||p.version END AS "avatarPath",o.epoch,p.version
 FROM portfolio.owner_session s JOIN portfolio.owner_identity o ON o.id=s.owner_id JOIN portfolio.owner_profile p ON p.owner_id=o.id JOIN portfolio.owner_factor f ON f.owner_id=o.id
 WHERE s.digest=$1 AND o.status='active' AND o.epoch=s.epoch AND s.revoked_at IS NULL AND s.expires_at>now() AND (s.remembered OR s.last_activity>now()-interval '30 minutes') FOR UPDATE OF s`,[digest('session',token)]);
 const owner=r.rows[0];if(!owner)throw unauth();
 if(touch)await client.query("UPDATE portfolio.owner_session SET last_activity=now() WHERE id=$1 AND last_activity<now()-interval '30 seconds'",[owner.sessionId]);return owner;
 };return tx?run(tx):withTransaction(run);
}
export async function requireOwner(request?:Request):Promise<OwnerSession>{return ownerFromHeaders(request?.headers??await headers(),undefined,true);}
// React server cache is scoped to this render request only: the secure layout and nested
// page guards share the same current authorization check, never a stored/cross-request session.
export const requireOwnerPage=cache(async ():Promise<OwnerSession>=>{try{return await requireOwner();}catch(e){if(e instanceof AppError&&['UNAUTHORIZED','FORBIDDEN'].includes(e.code)){const {redirect}=await import('next/navigation');redirect('/admin/sign-in?reason=required');}throw e;}});
export async function requireFreshOwner(request:Request,scope:string,proof:string,tx?:PoolClient):Promise<OwnerSession>{
 assertSameOrigin(request,configuredOrigin());
 if(typeof proof!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(proof)||typeof scope!=='string'||scope.length>220)throw new AppError('FORBIDDEN','security.freshProofRequired');
 const run=async(client:PoolClient)=>{const owner=await ownerFromHeaders(request.headers,client,true);
 const result=await client.query(`UPDATE portfolio.owner_challenge SET consumed_at=now() WHERE digest=$1 AND owner_id=$2 AND session_id=$3 AND epoch=$4 AND purpose='fresh' AND stage='ready' AND exact_scope=$5 AND consumed_at IS NULL AND expires_at>now() RETURNING id`,[digest('challenge',proof),owner.userId,owner.sessionId,owner.epoch,scope]);if(!result.rowCount)throw new AppError('FORBIDDEN','security.freshProofRequired');return owner;};return tx?run(tx):withTransaction(run);
}
