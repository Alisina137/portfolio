'use client';
import {useState} from 'react';
import {Button,Dialog,Field,Status} from '@/components/core';
import {authPost,errorText} from './client-api';
export function ReauthDialog({scope,onProof,onClose}:{scope:string;onProof:(proof:string)=>void;onClose:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Dialog open title="Confirm your identity" onClose={()=>{if(!busy)onClose();}}><form className="stack" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);setBusy(true);setError('');try{const r=await authPost<{proof:string}>('admin','reauth',{scope,password:f.get('password'),totp:f.get('totp')});onProof(r.proof);}catch(x){setError(errorText(x));}finally{setBusy(false);}}}><p className="muted">Confirm your password and a new authenticator code for this action only.</p><Field label="Password" name="password" type="password" autoComplete="current-password" required/><Field label="Authenticator code" name="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/>{error&&<Status tone="error">{error}</Status>}<div className="row"><Button variant="primary" type="submit" disabled={busy}>{busy?'Verifying…':'Verify identity'}</Button><Button onClick={onClose} disabled={busy}>Cancel</Button></div></form></Dialog>;
}
