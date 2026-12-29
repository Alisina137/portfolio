'use client';
import {useEffect,useState} from 'react';
import {api} from './api';
export function PrivateMediaImage({assetId,alt,className}:{assetId:string;alt:string;className?:string}){
 const [url,setUrl]=useState<string|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const abort=new AbortController();let ownedUrl:string|undefined;
  setFailed(false);setUrl(null);
  void (async()=>{
   try{
    const ticket=await api<{path:string}>('/api/admin/media/'+assetId+'/preview-token','GET',undefined,abort.signal);
    const response=await fetch(ticket.path,{credentials:'same-origin',cache:'no-store',signal:abort.signal});
    if(!response.ok||response.headers.get('content-type')!=='image/webp')throw new Error();
    const blob=await response.blob();if(blob.size>10*1024*1024)throw new Error();
    if(abort.signal.aborted)return;ownedUrl=URL.createObjectURL(blob);setUrl(ownedUrl);
   }catch{if(!abort.signal.aborted)setFailed(true)}
  })();
  return()=>{abort.abort();if(ownedUrl)URL.revokeObjectURL(ownedUrl)}
 },[assetId,attempt]);
 if(failed)return <div className="stack small muted"><span>Preview unavailable.</span><button className="button compact" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry image</button></div>;
 if(!url)return <div className={'skeleton '+(className??'editorial-thumbnail')} aria-label="Loading private image" role="status"/>;
 return <img className={className} src={url} alt={alt}/>;
}
