'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button,Dialog,Status} from '@/components/core/ui';
import {announceOwnerSignout} from '@/components/core/owner-cache';
import {authPost,errorText} from './client-api';
export function SignOutDialog({onClose}:{onClose:()=>void}){
 const router=useRouter(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function signout(){if(busy)return;setBusy(true);setError('');try{
  await authPost('admin','logout',{});announceOwnerSignout();router.replace('/admin/sign-in');router.refresh();
 }catch(e){setError(errorText(e));setBusy(false);}}
 return <Dialog open title="Sign out?" onClose={()=>{if(!busy)onClose();}}>
  <div className="stack"><p>End this admin session and clear private cached data from this browser.</p>
   {error&&<Status tone="error">{error}</Status>}
   <div className="row"><Button onClick={onClose} disabled={busy}>Stay signed in</Button><Button variant="danger" onClick={()=>void signout()} disabled={busy}>{busy?'Signing out…':'Sign out'}</Button></div>
  </div>
 </Dialog>;
}
export function SignOutPage(){const router=useRouter();return <SignOutDialog onClose={()=>router.replace('/admin')}/>;}
