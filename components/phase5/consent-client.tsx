'use client';
import {useEffect,useRef,useState} from 'react';
import {usePathname} from 'next/navigation';
import type {Locale} from '@/lib/shared/i18n';
import {Button,DataSkeleton,Panel,Status} from '@/components/core/ui';
import {useOptionalPublicSnapshot} from '@/components/core/public-data';
import '@/styles/analytics.css';
import {analyticsEventForPath,type ConsentInput,type ConsentState,type PolicyBinding} from '@/lib/shared/phase5/analytics';
const storageKey='portfolio-optional-consent-v1',intentKey='portfolio-consent-intent-v1',signal='portfolio:optional-consent';
type Choice={choice:'allow';binding:PolicyBinding;expiresAt:string}|{choice:'decline'};
function readChoice():Choice|null{
 try{const raw=localStorage.getItem(storageKey);if(!raw)return null;const v=JSON.parse(raw) as Choice;
 if(v.choice==='decline')return {choice:'decline'};
 if(v.choice==='allow'&&v.binding&&typeof v.binding.revision==='string'&&Number.isInteger(v.binding.version)&&typeof v.expiresAt==='string'&&Date.parse(v.expiresAt)>Date.now())return v;
 return null;
 }catch{return null}
}
let fallbackChoice:Choice|null=null;
function localChoice(){return readChoice()??fallbackChoice;}
function choiceSignature(c:Choice|null){return c?.choice==='allow'?'allow:'+c.binding.revision+':'+c.binding.version:c?.choice??'none';}
function saveChoice(value:Choice|null){const before=choiceSignature(localChoice());fallbackChoice=value;try{value?localStorage.setItem(storageKey,JSON.stringify(value)):localStorage.removeItem(storageKey)}catch{}if(before!==choiceSignature(value))window.dispatchEvent(new Event(signal));}
function listenChoice(fn:()=>void){const listener=(event:StorageEvent)=>{if(event.key===storageKey||event.key===null){fallbackChoice=null;fn();}};window.addEventListener('storage',listener);window.addEventListener(signal,fn);return()=>{window.removeEventListener('storage',listener);window.removeEventListener(signal,fn)};}
async function consentRequest(input?:ConsentInput):Promise<ConsentState>{
 const response=await fetch('/api/public/consent',{method:input?'POST':'GET',cache:'no-store',credentials:'same-origin',...(input?{headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})});const value=await response.json();
 if(!response.ok||!value.data)throw new Error('Consent unavailable');
 return value.data as ConsentState;
}
function choiceFromState(state:ConsentState):Extract<Choice,{choice:'allow'}>|null{return state.enabled&&state.consented&&state.binding&&state.expiresAt?{choice:'allow',binding:state.binding,expiresAt:state.expiresAt}:null;}
const sameBinding=(a:PolicyBinding,b:PolicyBinding)=>a.revision===b.revision&&a.version===b.version;
// Choice serialization prevents two tabs from issuing competing proof cookies
// in a supported browser. Server still independently revokes and validates.
let localQueue:Promise<unknown>=Promise.resolve(),localIntent='',intentStorage=true;
// A transient browser-only operation marker is never sent or connected to an
// analytics event. A later withdrawal wins over a still-running earlier allow.
function startIntent(){const token=crypto.randomUUID();localIntent=token;try{localStorage.setItem(intentKey,token);intentStorage=true}catch{intentStorage=false}return token;}
function isCurrentIntent(token:string){if(!intentStorage)return localIntent===token;try{return localStorage.getItem(intentKey)===token}catch{return localIntent===token}}
function finishIntent(token:string){if(isCurrentIntent(token)){localIntent='';try{localStorage.removeItem(intentKey)}catch{}}}
async function ordered<T>(task:()=>Promise<T>):Promise<T>{
 if(typeof navigator!=='undefined'&&navigator.locks)return navigator.locks.request('portfolio-consent-choice',task);
 const next=localQueue.then(task,task);localQueue=next.catch(()=>{});return next;
}
export function OptionalConsentPanel({locale,open}:{locale:Locale;open:boolean}){
 const fa=locale==='fa',t=(en:string,dari:string)=>fa?dari:en;
 const [state,setState]=useState<ConsentState|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[choice,setChoice]=useState<'allow'|'decline'|null>(null),[selection,setSelection]=useState<'allow'|'decline'|null>(null),[retry,setRetry]=useState(0),[stopPending,setStopPending]=useState(false);
 const operation=useRef(0);
 useEffect(()=>{
  if(!open)return;let active=true;const generation=++operation.current;
  setState(null);setError(false);setChoice(null);setSelection(null);setStopPending(false);
  consentRequest().then(s=>{if(active&&generation===operation.current){setState(s);const current=choiceFromState(s);if(current){const local=localChoice();if(local?.choice==='allow'&&sameBinding(local.binding,current.binding)){setChoice('allow');setSelection('allow');}else if(local?.choice==='decline'){setChoice('decline');setSelection('decline');setStopPending(true);setError(true);}}else if(localChoice()?.choice==='decline'){setChoice('decline');setSelection('decline');}}}).catch(()=>{if(active&&generation===operation.current)setError(true)});
  const unlisten=listenChoice(()=>{if(localChoice()?.choice!=='allow'){setChoice('decline');setSelection('decline');}});
  return()=>{active=false;unlisten();};
 },[open,retry]);
 async function save(value:'allow'|'decline'){
  if(busy)return;setBusy(true);setError(false);const generation=++operation.current,intent=startIntent();
  // Stop all client tabs immediately even if server is unreachable. Retain
  // a visible retry for server confirmation; do not call a failed withdrawal
  // a completed revocation. The cookie is HttpOnly.
  if(value==='decline'){saveChoice({choice:'decline'});setChoice('decline');setSelection('decline');}
  try{const next=await ordered(()=>consentRequest(value==='allow'&&state?.binding?{choice:'allow',binding:state.binding}: {choice:state?.consented?'withdraw':'decline'}));
   if(generation!==operation.current||!isCurrentIntent(intent)){setRetry(v=>v+1);return;}
   setState(next);setStopPending(false);
   if(value==='allow'){
    const confirmed=choiceFromState(next);if(!confirmed)throw new Error('Not enabled');
    saveChoice(confirmed);setChoice('allow');setSelection('allow');
   }else{saveChoice({choice:'decline'});setChoice('decline');setSelection('decline');}
  }catch{if(generation===operation.current&&isCurrentIntent(intent)){setError(true);if(value==='decline')setStopPending(true);else{saveChoice(null);setChoice(null);setSelection(null);}}}
  finally{finishIntent(intent);setBusy(false);}
 }
 const allowSaved=choice==='allow'&&state?.consented;
 return <Panel className="panel-tight stack analytics-consent-panel"><h3>{t('Optional aggregate analytics','تحلیل آماری اختیاری')}</h3>
 <p>{t('Optional counts of public homepage and published project views. No identity, visitor history, advertising, or private-page tracking. Counts gathered before withdrawal are retained only as totals.','شمارش اختیاری بازدید صفحه نخست و پروژه‌های منتشرشده. بدون هویت، تاریخچه بازدیدکننده، تبلیغات یا ردیابی صفحات خصوصی. شمارش‌های پیش از لغو فقط به‌صورت مجموع نگهداری می‌شوند.')}</p>
 {!state&&!error?<DataSkeleton shape="panel" label={t('Checking availability','بررسی دسترسی')}/>:!state?<Status tone="warning">{t('Analytics eligibility is unavailable. Optional collection stays off.','وضعیت دسترسی به تحلیل نامعلوم است. جمع‌آوری اختیاری غیرفعال می‌ماند.')}</Status>:!state.enabled?<Status>{t('Not enabled by the owner. Optional analytics is off.','توسط مالک فعال نشده است؛ تحلیل اختیاری غیرفعال است.')}</Status>:<Status>{busy?t('Saving preferences…','در حال ذخیره ترجیحات…'):allowSaved?t('Optional analytics allowed for this short-lived consent.','تحلیل اختیاری با این رضایت کوتاه‌مدت مجاز است.'):choice==='decline'?t('Optional analytics declined.','تحلیل اختیاری رد شد.'):t('Optional analytics is off until you explicitly allow it.','تحلیل اختیاری تا زمانی که صریحاً اجازه ندهید غیرفعال است.')}</Status>}
 {state&&!state.enabled&&<label className="row"><input type="checkbox" checked={false} disabled readOnly/>{t('Allow optional analytics (disabled)','اجازه تحلیل اختیاری (غیرفعال)')}</label>}
 {state?.enabled&&<><div className="row analytics-consent-choices"><Button variant="secondary" disabled={busy} aria-pressed={selection==='allow'} onClick={()=>setSelection('allow')}>{t('Allow optional analytics','اجازه تحلیل اختیاری')}</Button><Button variant="secondary" disabled={busy} aria-pressed={selection==='decline'} onClick={()=>setSelection('decline')}>{allowSaved||state.consented?t('Withdraw consent','لغو رضایت'):t('Decline optional analytics','رد تحلیل اختیاری')}</Button></div><div className="row"><Button variant="primary" disabled={busy||!selection} onClick={()=>{if(selection)void save(selection)}}>{t('Save preferences','ذخیره ترجیحات')}</Button></div></>}
 {!state?.enabled&&(stopPending||choice==='allow'||state?.consented)&&<Button disabled={busy} onClick={()=>void save('decline')}>{t('Withdraw consent','لغو رضایت')}</Button>}
 {error&&<><Status tone="error">{stopPending?t('Collection stopped in this browser. Server revocation could not be confirmed. Retry when connected.','جمع‌آوری در این مرورگر متوقف شد. لغو در سرور تأیید نشد؛ پس از اتصال دوباره تلاش کنید.'):t('Unable to confirm analytics settings. Optional collection remains off unless a current consent is verified.','تأیید تنظیمات ممکن نیست. جمع‌آوری اختیاری بدون رضایت معتبر غیرفعال می‌ماند.')}</Status><Button disabled={busy} onClick={()=>stopPending?void save('decline'):setRetry(v=>v+1)}>{t('Retry','تلاش دوباره')}</Button></>}
 {state?.enabled&&<p className="small muted">{t('Choose Allow or Decline, then Save preferences. Each consent proof expires within 30 minutes; current opt-in may renew it while active. Withdraw at any time.','اجازه یا رد را انتخاب کرده و سپس ترجیحات را ذخیره کنید. هر تأیید رضایت ظرف ۳۰ دقیقه منقضی می‌شود و در زمان فعال بودن با رضایت فعلی تمدیدشدنی است. هر زمان لغو کنید.')}</p>}
 </Panel>;
}
// Dedup React strict-mode, suspense and repeated layouts without persistent page
// histories. Only the last visible pathname of this active document is held.
let lastAttempt:string|null=null;
export function PublicAggregateTracker(){
 const pathname=usePathname(),view=useOptionalPublicSnapshot();const [revision,updated]=useState(0);
 const published=view?.snapshot;
 useEffect(()=>{let prior=choiceSignature(localChoice());return listenChoice(()=>{const next=choiceSignature(localChoice());if(prior!==next){prior=next;lastAttempt=null;updated(v=>v+1)}})},[]);
 useEffect(()=>{
  let disposed=false;const current=()=>localChoice();
  if(!analyticsEventForPath(pathname)){lastAttempt=null;return;}
  async function count(){
   const preference=current(),event=analyticsEventForPath(pathname);
   if(disposed||document.visibilityState!=='visible'||!event||!published||view?.offline||window.location.search||('slug' in event&&!published.projects.some(p=>p.slug===event.slug))||preference?.choice!=='allow'||Date.parse(preference.expiresAt)<=Date.now()||lastAttempt===pathname)return;
   // Do not transmit any optional event until server confirms that this
   // HttpOnly proof remains current and the nonidentifying preference agrees.
   try{const s=await consentRequest();if(disposed)return;const confirmed=choiceFromState(s),latest=current();
    if(!confirmed||latest?.choice!=='allow'||!sameBinding(latest.binding,confirmed.binding)){if(latest?.choice==='allow')saveChoice(null);return;}
    if(Date.parse(confirmed.expiresAt)-Date.now()<5*60*1000){
     const refreshed=await ordered(async()=>{const now=current();if(now?.choice!=='allow'||!sameBinding(now.binding,confirmed.binding))return null;return choiceFromState(await consentRequest({choice:'renew',binding:confirmed.binding}));});
     if(disposed||!refreshed||current()?.choice!=='allow')return;saveChoice(refreshed);
    }
    if(disposed||current()?.choice!=='allow'||lastAttempt===pathname)return;lastAttempt=pathname;
    const nonce=crypto.randomUUID();
    const response=await fetch('/api/public/analytics/events',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...event,nonce})});
    if(response.status===403&&localChoice()?.choice==='allow'){try{const currentProof=await consentRequest();if(!currentProof.consented&&!disposed)saveChoice(null);}catch{if(!disposed)saveChoice(null)}}
   }catch{/* optional collection is best effort; never block the website. */}
  }
  void count();const onVisibility=()=>{if(document.visibilityState==='visible')void count()};window.addEventListener('focus',onVisibility);document.addEventListener('visibilitychange',onVisibility);
  return()=>{disposed=true;window.removeEventListener('focus',onVisibility);document.removeEventListener('visibilitychange',onVisibility);};
 },[pathname,revision,published?.generation,view?.offline]);
 return null;
}
