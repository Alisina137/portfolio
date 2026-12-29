import 'server-only';
import {Pool, type PoolClient} from 'pg';
import {getRuntimeDatabaseURL, runtimeEnvironment} from './config';
import {AppError} from './http';
const globalSlot = globalThis as typeof globalThis & {portfolioDb?:{url:string; pool:Pool}};
export function getPool():Pool {
  const url = getRuntimeDatabaseURL();
  if(globalSlot.portfolioDb?.url===url) return globalSlot.portfolioDb.pool;
  if(globalSlot.portfolioDb) throw new AppError('UNAVAILABLE','service.unavailable');
  const pool=new Pool({connectionString:url,...(runtimeEnvironment()==='production'||(runtimeEnvironment()==='development'&&process.env.PORTFOLIO_HOSTED_DEV_APPROVED==='true')?{ssl:{rejectUnauthorized:true}}:{}),max:5,idleTimeoutMillis:10000,connectionTimeoutMillis:5000,allowExitOnIdle:true,options:'-c search_path=portfolio,public -c statement_timeout=10000'});
  // Unexpected idle socket closure is handled by pg; do not log private connection data.
  pool.on('error',()=>{});
  globalSlot.portfolioDb={url,pool};
  return pool;
}
export async function checkDatabase():Promise<void> {
  try {
    const result=await getPool().query<{environment_kind:string;role:string;db:string;privileged:boolean}>('SELECT environment_kind,current_user AS role,current_database() AS db,(SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication FROM pg_roles WHERE rolname=current_user) AS privileged FROM portfolio.portfolio_environment WHERE singleton=true');
    if(result.rows.length!==1 || result.rows[0].environment_kind!==runtimeEnvironment()||result.rows[0].role!=='portfolio_runtime'||result.rows[0].privileged||result.rows[0].db!==(runtimeEnvironment()==='production'?process.env.PORTFOLIO_PRODUCTION_DATABASE_NAME:'portfolio_'+(runtimeEnvironment()==='test'?'test':'dev'))) throw new Error('Environment mismatch');
  } catch {throw new AppError('UNAVAILABLE','service.unavailable');}
}
export async function withTransaction<T>(fn:(client:PoolClient)=>Promise<T>):Promise<T> {
  const client=await getPool().connect();
  try {await client.query('BEGIN'); await client.query('SET LOCAL search_path = portfolio, public'); const out=await fn(client); await client.query('COMMIT'); return out;}
  catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}
  finally{client.release();}
}
