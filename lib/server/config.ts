import 'server-only';
import { AppError } from './http';
import {productionDatabaseURL} from '../shared/production-db.mjs';
import {hostedDevURL} from '../shared/hosted-dev.mjs';

export type RuntimeEnvironment = 'development' | 'test' | 'production';
const loopback = new Set(['127.0.0.1','localhost','[::1]','::1']);
export function runtimeEnvironment(): RuntimeEnvironment {
  const env = process.env.PORTFOLIO_RUNTIME_ENV ?? 'development';
  if (env === 'development' || env === 'test' || env === 'production') return env;
  throw new AppError('UNAVAILABLE','service.unavailable',{status:503});
}
export function getRuntimeDatabaseURL(): string {
  const value = process.env.PORTFOLIO_DATABASE_URL;
  if (!value) throw new AppError('UNAVAILABLE','service.unavailable',{status:503});
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError('UNAVAILABLE','service.unavailable',{status:503}); }
  if (!['postgresql:','postgres:'].includes(url.protocol)) throw new AppError('UNAVAILABLE','service.unavailable',{status:503});
  const env = runtimeEnvironment();
  // No browser, development process or test has authority over a remote production database.
  if(env==='development'&&process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true'){
    try{return hostedDevURL(value,'portfolio_runtime')}catch{throw new AppError('UNAVAILABLE','service.unavailable')}
  }
  if (env !== 'production') {
    const db = decodeURIComponent(url.pathname.slice(1));
    if (process.env.PORTFOLIO_RELEASE_APPROVED==='true'||!loopback.has(url.hostname) || db !== 'portfolio_' + (env === 'test' ? 'test' : 'dev') || decodeURIComponent(url.username) !== 'portfolio_runtime') {
      throw new AppError('UNAVAILABLE','service.unavailable',{status:503});
    }
  } else {
    try{if(process.env.NODE_ENV!=='production')throw Error();return productionDatabaseURL(value)}catch{throw new AppError('UNAVAILABLE','service.unavailable',{status:503})}
  }
  return value;
}
export function configuredOrigin(): string {
  const expected = process.env.PORTFOLIO_APP_ORIGIN ?? 'http://localhost:3000';
  const env = runtimeEnvironment();
  try {
    const u = new URL(expected);
    if (u.origin !== expected || (env !== 'production' && !loopback.has(u.hostname)) || (env === 'production' && u.protocol !== 'https:')) throw new Error();
    return u.origin;
  } catch {
    throw new AppError('UNAVAILABLE','service.unavailable',{status:503});
  }
}
