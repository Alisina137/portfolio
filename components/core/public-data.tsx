'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import type {PublicSnapshot,PublicSnapshotState} from '@/lib/shared/public-profile';
import {publicSnapshotETag} from '@/lib/shared/public-profile';
import type {Locale} from '@/lib/shared/i18n';

type PublicView={snapshot:PublicSnapshot|null; loading:boolean; offline:boolean; stale:boolean; unavailable:boolean; refreshing:boolean; refresh:()=>Promise<void>};
const Context=createContext<PublicView|null>(null);
// The tiny cache stores *only published projection* in process memory, never private data/draft.
const lastPublic=new Map<Locale,PublicSnapshot>();
const MAX_PUBLIC_CACHE_AGE=5*60*1000;
const lastRead=new Map<Locale,number>();
export function PublicSnapshotProvider({locale,initial,children}:{locale:Locale;initial:PublicSnapshotState;children:React.ReactNode}){
 const initialSnapshot=initial.status==='ready'?initial.snapshot:null;
 const [snapshot,setSnapshot]=useState<PublicSnapshot|null>(initialSnapshot);
 const [loading,setLoading]=useState(false),[offline,setOffline]=useState(false),[stale,setStale]=useState(false),[unavailable,setUnavailable]=useState(initial.status==='unavailable'),[refreshing,setRefreshing]=useState(false);
 const current=useRef<PublicSnapshot|null>(initialSnapshot),attempt=useRef(0),abort=useRef<AbortController|null>(null);
 const refresh=useCallback(async()=>{
  if(!navigator.onLine){setOffline(true);setLoading(false);setUnavailable(current.current===null);return;}
  setOffline(false);const run=++attempt.current;abort.current?.abort();const controller=new AbortController();abort.current=controller;setRefreshing(true);
  // A cold retry has no safe content yet: show the matching skeleton only then.
  // Refreshing a previously loaded projection stays non-blocking and never replaces it.
  if(current.current===null){setLoading(true);setUnavailable(false);}
  try{
   const value=current.current;
   const response=await fetch('/api/public/home?locale='+locale,{cache:'no-cache',credentials:'same-origin',signal:controller.signal,headers:value?{'If-None-Match':publicSnapshotETag(value)}:{}});
   if(run!==attempt.current)return;
   if(response.status===304&&value){lastRead.set(locale,Date.now());setStale(false);setUnavailable(false);return;}
   if(!response.ok)throw new Error('Unavailable');
   const body=await response.json() as {data?:PublicSnapshot};
   if(!body.data||body.data.locale!==locale||body.data.schemaVersion!==1)throw new Error('Invalid public snapshot');
   current.current=body.data;setSnapshot(body.data);lastPublic.set(locale,body.data);lastRead.set(locale,Date.now());setStale(false);setUnavailable(false);
  }catch(e){if(run!==attempt.current||controller.signal.aborted)return;setStale(current.current!==null);setUnavailable(current.current===null);}
  finally{if(run===attempt.current){setRefreshing(false);setLoading(false);}}
 },[locale]);
 useEffect(()=>{
  if(initialSnapshot){lastPublic.set(locale,initialSnapshot);lastRead.set(locale,Date.now());}
  else {
   const saved=lastPublic.get(locale);
   if(saved&&Date.now()-(lastRead.get(locale)??0)<=MAX_PUBLIC_CACHE_AGE){current.current=saved;setSnapshot(saved);setStale(true);setUnavailable(false);setLoading(false);}
   void refresh();
  }
  const onFocus=()=>{if(document.visibilityState==='visible')void refresh();};
  const onOnline=()=>void refresh();const onOffline=()=>{setOffline(true);setLoading(false);setUnavailable(current.current===null);};
  window.addEventListener('focus',onFocus);window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);document.addEventListener('visibilitychange',onFocus);
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},60000);
  return()=>{window.removeEventListener('focus',onFocus);window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);document.removeEventListener('visibilitychange',onFocus);window.clearInterval(timer);attempt.current++;abort.current?.abort();};
 // Root locale boundary is deliberately the only mount boundary. Initial SSR snapshot is the first render.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[locale,refresh]);
 return <Context.Provider value={{snapshot,loading,offline,stale,unavailable,refreshing,refresh}}>{children}</Context.Provider>;
}
export function usePublicSnapshot(){const context=useContext(Context);if(!context)throw new Error('Public snapshot context required');return context;}

export function useOptionalPublicSnapshot(){return useContext(Context);}
