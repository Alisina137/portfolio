import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {hostedDevURL} from '../lib/shared/hosted-dev.mjs';
import {startDevelopmentDatabase} from './dev-db.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export async function startConfiguredDevelopment({webPort=3000}={}){
 if(process.env.PORTFOLIO_HOSTED_DEV_APPROVED!=='true')return startDevelopmentDatabase({webPort});
 const runtimeURL=hostedDevURL(process.env.PORTFOLIO_DATABASE_URL,'portfolio_runtime');
 const origin='http://localhost:'+webPort;
 if(process.env.PORTFOLIO_APP_ORIGIN!==origin||!process.env.PORTFOLIO_AUTH_SECRET||process.env.PORTFOLIO_AUTH_SECRET.length<32||process.env.PORTFOLIO_MAIL_MODE!=='local')throw new Error('Hosted development origin, private auth secret, and local-only email configuration required.');
 if(process.env.PORTFOLIO_MEDIA_MODE!=='neon'||process.env.PORTFOLIO_NEON_DEV_STORAGE_APPROVED!=='true')throw new Error('Enable the explicitly approved private development object storage configuration first.');
 const client=new pg.Client({connectionString:runtimeURL,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:8000,options:'-c search_path=portfolio,public -c statement_timeout=10000'});
 try{
  await client.connect();
  const row=(await client.query(`SELECT environment_kind,current_user AS role,current_database() AS db,
    (SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname=current_user) AS privileged,
    has_schema_privilege(current_user,'portfolio','CREATE') AS ddl,
    has_table_privilege(current_user,'portfolio.portfolio_environment','UPDATE') AS can_change_marker,
    has_table_privilege(current_user,'portfolio.audit_events','DELETE') AS can_delete_audit
    FROM portfolio.portfolio_environment WHERE singleton=true`)).rows[0];
  if(!row||row.environment_kind!=='development'||row.role!=='portfolio_runtime'||row.db!=='portfolio_dev'||row.privileged||row.ddl||row.can_change_marker||row.can_delete_audit)throw new Error();
 }catch{throw new Error('Hosted development database unavailable or least-privilege/marker check failed. Run approved development migrations separately before starting.')}finally{await client.end().catch(()=>{})}
 const directory=path.join(root,'.portfolio-dev','hosted-development');await mkdir(directory,{recursive:true,mode:0o700});
 return {directory,port:5432,hosted:true,runtimeURL,stop:async()=>{},env:{PORTFOLIO_RUNTIME_ENV:'development',PORTFOLIO_HOSTED_DEV_APPROVED:'true',PORTFOLIO_DATABASE_URL:runtimeURL,PORTFOLIO_APP_ORIGIN:origin,PORTFOLIO_AUTH_SECRET:process.env.PORTFOLIO_AUTH_SECRET,PORTFOLIO_RELEASE_APPROVED:'false',PORTFOLIO_MAIL_MODE:'local',PORTFOLIO_MAIL_SINK_DIRECTORY:path.join(directory,'mail'),PORTFOLIO_MEDIA_MODE:'neon'}};
}
