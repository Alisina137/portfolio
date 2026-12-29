import 'server-only';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { ApiFailure, ApiSuccess, ErrorCode } from '../shared/api';

const statuses: Record<ErrorCode,number> = {INVALID_INPUT:422,UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,CONFLICT:409,EXPIRED:410,PAYLOAD_TOO_LARGE:413,UNSUPPORTED_MEDIA:415,RATE_LIMITED:429,UNAVAILABLE:503,INTERNAL_ERROR:500};
type ErrorOptions = {status?:number; fieldErrors?:Record<string,string>; retryAfter?:number};
export class AppError extends Error {
  readonly status:number;
  readonly fieldErrors?:Record<string,string>;
  readonly retryAfter?:number;
  constructor(readonly code:ErrorCode, readonly messageKey:string, options:ErrorOptions = {}) {
    super(messageKey); this.name='AppError'; this.status=options.status??statuses[code]; this.fieldErrors=options.fieldErrors; this.retryAfter=options.retryAfter;
  }
}
export function ok<T>(data:T, options:{status?:number; version?:string|number; headers?:HeadersInit; publicResponse?:boolean}={}):NextResponse<ApiSuccess<T>> {
  const headers = new Headers(options.headers);
  if (!options.publicResponse) headers.set('Cache-Control','private, no-store, max-age=0');
  if (!headers.has('X-Robots-Tag')) headers.set('X-Robots-Tag','noindex, nofollow');
  return NextResponse.json({data,requestId:randomUUID(),asOf:new Date().toISOString(),...(options.version === undefined ? {} : {version:options.version})},{status:options.status??200,headers});
}
export function fail(error:unknown):NextResponse<ApiFailure> {
  // Never serialize arbitrary exceptions, SQL, tokens or private values.
  const e = error instanceof AppError ? error : new AppError('INTERNAL_ERROR','service.unexpected');
  const headers = new Headers({'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow'});
  if(e.retryAfter !== undefined) headers.set('Retry-After',String(e.retryAfter));
  return NextResponse.json({code:e.code,messageKey:e.messageKey,requestId:randomUUID(),...(e.fieldErrors===undefined?{}:{fieldErrors:e.fieldErrors}),...(e.retryAfter===undefined?{}:{retryAfter:e.retryAfter})},{status:e.status,headers});
}
export async function jsonBody(request: Request, maxBytes = 64*1024):Promise<unknown> {
  if((request.headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase()!=='application/json') throw new AppError('UNSUPPORTED_MEDIA','form.unsupported');
  const len = Number(request.headers.get('content-length')??'0');
  if(!Number.isFinite(len) || len<0 || len>maxBytes) throw new AppError('PAYLOAD_TOO_LARGE','form.tooLarge');
  if(!request.body)throw new AppError('INVALID_INPUT','form.invalid');
  const reader = request.body.getReader(); const chunks:Uint8Array[]=[]; let total=0;
  try {
    for (;;) { const result=await reader.read(); if(result.done)break; total+=result.value.byteLength;
      if(total>maxBytes){await reader.cancel();throw new AppError('PAYLOAD_TOO_LARGE','form.tooLarge');}
      chunks.push(result.value);
    }
    const buffer=new Uint8Array(total);let index=0;for(const part of chunks){buffer.set(part,index);index+=part.byteLength;}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));
  } catch(e) { if(e instanceof AppError)throw e; throw new AppError('INVALID_INPUT','form.invalid'); } finally { reader.releaseLock(); }
}
export function assertSameOrigin(request: Request, expectedOrigin:string):void {
  if(['GET','HEAD','OPTIONS'].includes(request.method.toUpperCase())) return;
  if(request.headers.get('origin')!==expectedOrigin)throw new AppError('FORBIDDEN','security.invalidOrigin');
  const site=request.headers.get('sec-fetch-site');
  if(site && site!=='same-origin') throw new AppError('FORBIDDEN','security.invalidOrigin');
}
