'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {useRouter} from 'next/navigation';
import type {ApiResult} from '@/lib/shared/api';
import {isSuccess} from '@/lib/shared/api';
import {Status} from './ui';
type OwnerView={scope:string;authorized:boolean;revalidate:()=>Promise<boolean>};
type CacheEntry={data:unknown;updatedAt:number;listeners:Set<()=>void>};
const Context=createContext<OwnerView|null>(null);
const stores=new Map<string,Map<string,CacheEntry>>();
const SESSION_EVENT='portfolio-owner-auth-changed';
const RESOURCE_TTL=60000;
function getStore(scope:string){let s=stores.get(scope);if(!s){s=new Map();stores.set(scope,s);}return s;}
function entry(scope:string,key:string){let c=getStore(scope).get(key);if(!c){c={data:undefined,updatedAt:0,listeners:new Set()};getStore(scope).set(key,c);}return c;}
function notify(c:CacheEntry){for(const l of c.listeners)l();}
export function clearOwnerCaches(){for(const s of stores.values())for(const c of s.values()){c.data=undefined;c.updatedAt=0;notify(c);}stores.clear();}
export function announceOwnerSignout(){clearOwnerCaches();if(typeof window!=='undefined'){window.dispatchEvent(new Event(SESSION_EVENT));if(typeof BroadcastChannel!=='undefined'){const ch=new BroadcastChannel(SESSION_EVENT);ch.postMessage({kind:'authorization-changed'});ch.close();}}}
export function invalidateOwnerResource(scope:string,resource?:string){const s=stores.get(scope);if(!s)return;for(const [k,c] of s){if(!resource||k===resource||k.startsWith(resource+'?')){c.updatedAt=0;notify(c);}}}
export function OwnerCacheProvider({scope,children}:{scope:string;children:React.ReactNode}){
 const router=useRouter();const [authorized,setAuthorized]=useState(true);const auth=useRef(true);const sequence=useRef(0);
 const block=useCallback(()=>{auth.current=false;setAuthorized(false);clearOwnerCaches();},[]);
 const revalidate=useCallback(async()=>{
  if(!navigator.onLine){block();return false;}
  const n=++sequence.current;
  try{
   const r=await fetch('/api/admin/me',{cache:'no-store',credentials:'same-origin'});
   if(n!==sequence.current)return auth.current;
   if(r.status===401||r.status===403){block();router.replace('/admin/sign-in');return false;}
   if(!r.ok)throw new Error('unavailable');
   const json=await r.json() as ApiResult<{sessionScope:string}>;
   if(!isSuccess(json)||json.data.sessionScope!==scope){block();router.replace('/admin/sign-in');return false;}
   auth.current=true;setAuthorized(true);return true;
  }catch{if(n===sequence.current)block();return false;}
 },[scope,block,router]);
 useEffect(()=>{
  for(const key of stores.keys()) if(key!==scope){const old=stores.get(key);if(old)for(const c of old.values()){c.data=undefined;notify(c);}stores.delete(key);}
  const onFocus=()=>{if(document.visibilityState==='visible')void revalidate();};
  const onOffline=()=>block();const onChanged=()=>{block();void revalidate();};
  window.addEventListener('focus',onFocus);window.addEventListener('online',onFocus);window.addEventListener('offline',onOffline);window.addEventListener(SESSION_EVENT,onChanged);document.addEventListener('visibilitychange',onFocus);
  const channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel(SESSION_EVENT);if(channel)channel.onmessage=onChanged;
  const interval=setInterval(onFocus,30000);
  return()=>{sequence.current++;window.removeEventListener('focus',onFocus);window.removeEventListener('online',onFocus);window.removeEventListener('offline',onOffline);window.removeEventListener(SESSION_EVENT,onChanged);document.removeEventListener('visibilitychange',onFocus);channel?.close();clearInterval(interval);clearOwnerCaches();};
 },[scope,revalidate,block]);
 return <Context.Provider value={{scope,authorized,revalidate}}>{authorized?children:<div className="panel stack" role="alert"><Status tone="warning">Private information is hidden until your authorization can be verified.</Status><button className="button secondary" onClick={()=>void revalidate()}>Try again</button></div>}</Context.Provider>;
}
export function useOwnerScope(){const view=useContext(Context);if(!view)throw new Error('Owner scope required');return view;}
export function useOwnerResource<T>(resource:string){
 if(!resource.startsWith('/api/admin/')||resource.startsWith('//'))throw new Error('Owner resource path required');
 const {scope,authorized,revalidate}=useOwnerScope();const ref=useRef(0);const [refreshing,setRefreshing]=useState(false),[failure,setFailure]=useState(false);
 const signal=useSyncExternalStore(useCallback(listener=>{const c=entry(scope,resource);c.listeners.add(listener);return()=>c.listeners.delete(listener);},[scope,resource]),useCallback(()=>entry(scope,resource).data,[scope,resource]),()=>undefined) as T|undefined;
 const refresh=useCallback(async()=>{
  if(!authorized||!navigator.onLine)return;
  const current=++ref.current;setRefreshing(true);setFailure(false);
  try{
   const response=await fetch(resource,{cache:'no-store',credentials:'same-origin'});
   if(ref.current!==current)return;
   if(response.status===401||response.status===403){announceOwnerSignout();return;}
   if(!response.ok)throw new Error('unavailable');
   const payload=await response.json() as ApiResult<T>;if(!isSuccess(payload))throw new Error('unavailable');
   const c=entry(scope,resource);c.data=payload.data;c.updatedAt=Date.now();notify(c);
  }catch{if(ref.current===current){setFailure(true);if(!navigator.onLine)await revalidate();}}
  finally{if(ref.current===current)setRefreshing(false);}
 },[authorized,scope,resource,revalidate]);
 useEffect(()=>{if(!authorized)return;const c=entry(scope,resource);if(c.data===undefined||Date.now()-c.updatedAt>RESOURCE_TTL)void refresh();
  const onFocus=()=>{if(document.visibilityState==='visible')void refresh();};window.addEventListener('focus',onFocus);window.addEventListener('online',onFocus);
  return()=>{ref.current++;window.removeEventListener('focus',onFocus);window.removeEventListener('online',onFocus);};
 },[authorized,scope,resource,refresh]);
 return {data:authorized?signal:undefined,loading:authorized&&signal===undefined&&!failure,refreshing:authorized&&refreshing,error:failure,refresh,invalidate:()=>{invalidateOwnerResource(scope,resource);void refresh();}};
}
