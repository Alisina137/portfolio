import {startConfiguredDevelopment} from './hosted-dev.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {stdin,stdout} from 'node:process';
import {createInterface} from 'node:readline/promises';
if(process.env.PORTFOLIO_RUNTIME_ENV==='production'||process.env.PORTFOLIO_RELEASE_APPROVED==='true')throw new Error('Local development only; no production authority.');
const [command,argument]=process.argv.slice(2);if(!['activate','mail','emergency-issue','emergency-ack','emergency-restore'].includes(command))throw new Error('Use activate, mail, emergency-issue, emergency-ack or emergency-restore.');
const db=await startConfiguredDevelopment({webPort:Number(process.env.PORT??3000)});
Object.assign(process.env,db.env);
let rl;
async function ask(label){if(!stdin.isTTY)throw new Error('Use a private interactive terminal.');rl??=createInterface({input:stdin,output:stdout});return rl.question(label);}
async function secret(label){if(!stdin.isTTY)throw new Error('Use a private interactive terminal.');if(rl){rl.close();rl=undefined;}stdout.write(label);const chars=[];stdin.setRawMode(true);stdin.resume();try{return await new Promise((resolve,reject)=>{const onData=b=>{for(const c of b.toString()){if(c==='\u0003'){stdin.off('data',onData);reject(new Error('Cancelled'));return;}if(c==='\r'||c==='\n'){stdin.off('data',onData);resolve(chars.join(''));return;}if(c==='\u007f')chars.pop();else chars.push(c);}};stdin.on('data',onData);});}finally{stdin.setRawMode(false);stdin.pause();stdout.write('\n');}}
try{
 const api=await import('../lib/server/auth/private-cli.ts');const dir=path.join(db.directory,'private-owner');await mkdir(dir,{recursive:true,mode:0o700});
 async function privateOutput(value,name){const file=path.join(dir,name+'-'+randomUUID()+'.txt');await writeFile(file,value+'\n',{mode:0o600,flag:'wx'});console.log('Private output written to '+file+'; keep this file private.');}
 if(command==='activate'){const email=argument??await ask('Owner email: ');await privateOutput(await api.issueActivation(email),'activation');}
 else if(command==='mail'){console.log('Local development messages processed: '+await api.localOutbox(path.join(db.directory,'mail')));}
 else if(command==='emergency-issue'){if(!argument)throw new Error('Choose a NEW private encrypted backup file path.');const pass=await secret('Backup passphrase: '),confirm=await secret('Confirm backup passphrase: ');if(pass!==confirm)throw new Error('Passphrases do not match.');await privateOutput(await api.issueEmergency(path.resolve(argument),pass),'emergency-key');}
 else if(command==='emergency-ack'){await api.acknowledgeEmergency(await secret('Emergency key: '));console.log('Local owner custody acknowledged.');}
 else{if(!argument)throw new Error('Supply the encrypted backup file path.');const explicit=await ask('Type: I have independently verified the local owner and approve recovery\n');const pass=await secret('Backup passphrase: ');await privateOutput(await api.restoreEmergency(path.resolve(argument),pass,explicit),'recovery-activation');}
}finally{rl?.close();await db.stop();}
