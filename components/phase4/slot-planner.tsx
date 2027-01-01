'use client';
import {useEffect,useState} from 'react';
import {Button,Panel,Status,Field,SelectField} from '@/components/core';
import {api} from '@/components/editorial/api';
import {CONSULTATION_HOURS,addDate,kabulDate,windowsFor,hourModeEnabled,setHourMode,type BookingPolicy,type MeetingMode,type AdminSlotBoard,type SlotBlockState} from '@/lib/shared/phase4/consultations';

const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const modes:MeetingMode[]=['online','in_person'];
const modeName=(m:MeetingMode)=>m==='online'?'Online':'In person';
const hourLabel=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':00 – '+String(Math.floor(m/60)+1).padStart(2,'0')+':00';
const stateName:Record<SlotBlockState,string>={available:'Available',pending:'Pending hold',booked:'Booked',disabled:'Disabled',unavailable:'Unavailable'};
export function SlotPlanner({policy,update,dirty}:{policy:BookingPolicy;update:(p:Partial<BookingPolicy>)=>void;dirty:boolean}){
 const [date,setDate]=useState(''),[today,setToday]=useState(''),[mode,setMode]=useState<MeetingMode>('online'),[board,setBoard]=useState<AdminSlotBoard|null>(null),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{const d=kabulDate(new Date());setToday(d);setDate(d)},[]);
 useEffect(()=>{if(!date)return;const abort=new AbortController();setBoard(null);setError(false);
  void api<AdminSlotBoard>('/api/admin/consultations/availability/board?date='+date+'&mode='+mode,'GET',undefined,abort.signal).then(setBoard).catch(()=>{if(!abort.signal.aborted)setError(true)});
  return ()=>abort.abort();
 },[date,mode,policy.version,attempt]);
 function changeWeekly(day:number,minute:number,m:MeetingMode,on:boolean){
  const prior=policy.weekly.filter(w=>w.weekday===day).map(w=>w.window);
  update({weekly:[...policy.weekly.filter(w=>w.weekday!==day),...setHourMode(prior,minute,m,on).map(window=>({weekday:day,window}))]});
 }
 function changeDate(minute:number,on:boolean){
  if(!date)return;
  const prior=policy.exceptions.find(e=>e.date===date);
  const windows=setHourMode(windowsFor(policy,date),minute,mode,on);
  const entry={date,windows,reason:prior?.reason??''};
  update({exceptions:[...policy.exceptions.filter(e=>e.date!==date),entry]});
 }
 function preset(){
  // Explicit draft-only replacement. Existing date exceptions and bookings remain intact.
  const selected:[number,MeetingMode[]][]=[[1,['online']],[4,['online','in_person']],[5,['online','in_person']],[6,['online']]];
  update({weekly:selected.map(([weekday,modes])=>({weekday,window:{start:480,end:720,modes}})),bufferMin:0,maxDaily:4});
 }
 return <>
  <Panel className="stack slot-planner">
   <div className="slot-planner-head"><div><span className="slot-kicker">WEEKLY SCHEDULE</span><h2>Hourly slot planner</h2><p className="muted small">Kabul time · Each slot lasts 60 minutes. Select the meeting modes for each hour.</p></div>
    <Button onClick={preset}>Use my 8–12 schedule</Button></div>
   <p className="small muted">Preset replaces weekly windows: Mon/Sat online only, Thu/Fri both modes, four appointments per day and no buffer. Review and save to apply. Date exceptions remain unchanged.</p>
   <div className="planner-days">{[1,2,3,4,5,6,0].map(day=>{
    const windows=policy.weekly.filter(w=>w.weekday===day).map(w=>w.window);
    const count=CONSULTATION_HOURS.filter(h=>modes.some(m=>hourModeEnabled(windows,h,m))).length;
    return <section className="planner-day" data-weekday={day} key={day}><div className="planner-day-head"><strong>{days[day]}</strong><span className="small muted">{count?count+' hourly slots':'Closed'}</span></div>
     <div className="planner-hours">{CONSULTATION_HOURS.map(h=><div className="planner-hour" data-hour={h} key={h}><strong>{hourLabel(h)}</strong>{modes.map(m=><label key={m}><input type="checkbox" checked={hourModeEnabled(windows,h,m)} onChange={e=>changeWeekly(day,h,m,e.target.checked)}/>{modeName(m)}</label>)}</div>)}</div>
    </section>
   })}</div>
   {policy.weekly.some(w=>w.window.start<480||w.window.end>720||w.window.start%60!==0||w.window.end%60!==0)&&<Status tone="warning">Some saved windows extend beyond the 8–12 hourly grid. New bookings use only 08:00, 09:00, 10:00 and 11:00 starts. Use the preset to replace those windows, or review existing settings before saving.</Status>}
  </Panel>
  <Panel className="stack slot-planner">
   <div><span className="slot-kicker">DATE VIEW</span><h2>Slot status &amp; exceptions</h2><p className="muted small">See the saved status. Toggle a date’s schedule without cancelling existing bookings.</p></div>
   <div className="form-grid"><Field label="Kabul date" type="date" value={date} min={today} max={today?addDate(today,89):undefined} onChange={e=>setDate(e.target.value)}/>
    <SelectField label="Meeting mode" value={mode} onChange={e=>setMode(e.target.value as MeetingMode)}>{modes.map(m=><option key={m} value={m}>{modeName(m)}</option>)}</SelectField></div>
   <div className="slot-legend"><span><i className="slot-dot available"/>Available</span><span><i className="slot-dot pending"/>Pending</span><span><i className="slot-dot unavailable"/>Booked / disabled</span></div>
   {dirty&&<Status tone="warning">Status reflects the saved schedule. Your edits are not live until you review and save.</Status>}
   {error?<Status tone="error">Could not load slot status. <Button onClick={()=>setAttempt(n=>n+1)}>Retry</Button></Status>:!board||board.date!==date||board.mode!==mode?<p className="muted">Loading slot status…</p>:<div className="slot-board">{board.blocks.map(b=>{
    const on=hourModeEnabled(windowsFor(policy,date),Math.floor((new Date(b.start).getTime()-new Date(date+'T00:00:00+04:30').getTime())/60000),mode);
    const minute=Math.round((new Date(b.start).getTime()-new Date(date+'T00:00:00+04:30').getTime())/60000);
    const tone=b.state==='available'?'available':b.state==='pending'?'pending':'unavailable';
    return <div className={'slot-tile planner-status '+tone} key={b.start}><strong>{hourLabel(minute)}</strong><span className="slot-state-label">{stateName[b.state]}</span>
     <Button onClick={()=>changeDate(minute,!on)}>{on?'Disable for date':'Enable for date'}</Button>
    </div>
   })}</div>}
  </Panel>
 </>;
}
