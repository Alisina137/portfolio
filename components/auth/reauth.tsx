'use client';
import {useEffect,useState} from 'react';
import {Button,Dialog,Field,Status} from '@/components/core/ui';
import {authPost,errorText} from './client-api';
import {reauthModeForScope,reauthModeSchema,type ReauthMode,type ReauthPolicy} from '@/lib/shared/reauth-policy';
export function ReauthDialog({scope,onProof,onClose}:{scope:string;onProof:(proof:string)=>void;onClose:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mode,setMode]=useState<ReauthMode|null>(null);
 useEffect(()=>{
  const abort=new AbortController();setMode(null);setError('');
  fetch('/api/admin/reauth-policy',{credentials:'same-origin',cache:'no-store',signal:abort.signal})
   .then(async r=>{if(!r.ok)throw Error();const p=(await r.json()).data as ReauthPolicy;const m=reauthModeSchema.parse(p.mode);setMode(reauthModeForScope(scope,m));})
   .catch(()=>{if(!abort.signal.aborted)setError('Could not load the verification preference. Close and try again.');});
  return()=>abort.abort();
 },[scope]);
 return <Dialog open title="Confirm your identity" onClose={()=>{if(!busy)onClose();}}>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(!mode||busy)return;const f=new FormData(e.currentTarget);setBusy(true);setError('');try{
   const r=await authPost<{proof:string}>('admin','reauth',{scope,...(mode!=='mfa'?{password:f.get('password')}:{}),...(mode!=='password'?{totp:f.get('totp')}:{})});onProof(r.proof);
  }catch(x){setError(errorText(x));}finally{setBusy(false);}}}>
   <p className="muted">{mode==='both'?'Confirm your password and a new authenticator code for this action only.':mode==='password'?'Confirm your password for this action only.':mode==='mfa'?'Enter a new authenticator code for this action only.':'Loading verification preference…'}</p>
   {mode&&mode!=='mfa'&&<Field label="Password" name="password" type="password" autoComplete="current-password" required/>}
   {mode&&mode!=='password'&&<Field label="Authenticator code" name="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/>}
   {error&&<Status tone="error">{error}</Status>}
   <div className="row"><Button variant="primary" type="submit" disabled={busy||!mode}>{busy?'Verifying…':'Verify identity'}</Button><Button onClick={onClose} disabled={busy}>Cancel</Button></div>
  </form>
 </Dialog>;
}
