import {z} from 'zod';
export const modes=['online','in_person'] as const;
export const bookingStates=['unverified','pending','confirmed','declined','expired','cancelled','completed','no_show','conflict','purged'] as const;
export const terminalStates=['declined','expired','cancelled','completed','no_show','conflict','purged'];
export const modeSchema=z.enum(modes);
export const windowSchema=z.object({start:z.number().int().min(0).max(1439),end:z.number().int().min(1).max(1440),modes:z.array(modeSchema).min(1).max(2).refine(a=>new Set(a).size===a.length)}).strict().refine(w=>w.end>w.start,{message:'End must be after start.'});
export const dateSchema=z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s=>{const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s},'Choose a valid calendar date.');
export const timeZoneSchema=z.string().trim().min(1).max(80).refine(s=>{try{new Intl.DateTimeFormat('en',{timeZone:s});return true}catch{return false}},'Choose a valid time zone.');
export const weeklySchema=z.object({weekday:z.number().int().min(0).max(6),window:windowSchema}).strict();
export const exceptionSchema=z.object({date:dateSchema,windows:z.array(windowSchema).max(24),reason:z.string().trim().max(300)}).strict();
export const policySchema=z.object({version:z.number().int().min(0).max(2147483646),enabled:z.boolean(),horizonDays:z.number().int().min(1).max(90),noticeHours:z.number().int().min(2).max(168),bufferMin:z.number().int().min(0).max(120),maxDaily:z.number().int().min(1).max(20),weekly:z.array(weeklySchema).max(100),exceptions:z.array(exceptionSchema).max(366)}).strict().superRefine((v,ctx)=>{
 function validateWindows(list:Window[],path:(string|number)[]){const s=[...list].sort((a,b)=>a.start-b.start);for(let i=0;i<s.length;i++){if(s[i].end-s[i].start<60)ctx.addIssue({code:'custom',path,message:'Each window must fit a 60-minute consultation.'});if(i>0&&s[i-1].end>s[i].start)ctx.addIssue({code:'custom',path,message:'Windows must not overlap, even across meeting modes.'})}}
 for(let i=0;i<7;i++)validateWindows(v.weekly.filter(w=>w.weekday===i).map(w=>w.window),['weekly',i]);
 if(new Set(v.exceptions.map(e=>e.date)).size!==v.exceptions.length)ctx.addIssue({code:'custom',path:['exceptions'],message:'Each date may be overridden only once.'});
 for(const e of v.exceptions)validateWindows(e.windows,['exceptions',e.date]);
});
export type Window=z.infer<typeof windowSchema>;
export type BookingPolicy=z.infer<typeof policySchema>;
export type MeetingMode=z.infer<typeof modeSchema>;
export type BookingState=typeof bookingStates[number];
export type Slot={start:string;end:string;kabulDate:string};
export const CONSULTATION_MINUTES=60;
export const CONSULTATION_HOURS=[480,540,600,660] as const;
export type SlotBlockState='available'|'pending'|'booked'|'disabled'|'unavailable';
export type SlotBlock=Slot & {state:SlotBlockState};
export type SlotResult={enabled:boolean;version:number;today:string;lastDate:string;slots:Slot[];blocks:SlotBlock[]};
export type AdminSlotBoard={version:number;enabled:boolean;date:string;mode:MeetingMode;blocks:SlotBlock[]};
export const budgetSchema=z.discriminatedUnion('kind',[z.object({kind:z.literal('undecided')}).strict(),z.object({kind:z.literal('estimate'),amount:z.number().positive().max(1e9),currency:z.enum(['AFN','USD','EUR','GBP','CAD','AUD','AED','PKR','INR'])}).strict()]);
export const detailsSchema=z.object({name:z.string().trim().min(1).max(100),email:z.string().trim().toLowerCase().email().max(254),phone:z.string().trim().min(5).max(32).regex(/^[+\d() -]+$/).refine(s=>s.replace(/\D/g,'').length>=5),company:z.string().trim().min(1).max(120),purpose:z.string().trim().min(1).max(1500),budget:budgetSchema,timeline:z.enum(['undecided','asap','within_month','one_three_months','later']),context:z.object({kind:z.enum(['project','service']),id:z.uuid()}).strict().nullable()}).strict();
export type BookingDetails=z.infer<typeof detailsSchema>;
export const slotInput=z.object({mode:modeSchema,start:z.iso.datetime(),availabilityVersion:z.number().int().nonnegative()}).strict();
export const bookingRequestSchema=slotInput.extend({locale:z.enum(['en','fa']),timezone:timeZoneSchema,details:detailsSchema,privacyAccepted:z.literal(true),website:z.string().max(0).default('')}).strict();
export type BookingRequest=z.infer<typeof bookingRequestSchema>;
export const tokenSchema=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();
export const linkSchema=z.object({email:detailsSchema.shape.email,locale:z.enum(['en','fa']),reference:z.uuid().optional()}).strict();
export const editEmailSchema=z.object({email:detailsSchema.shape.email}).strict();
export const guestActionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('acknowledge_decline'),version:z.number().int().positive(),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal('cancel'),version:z.number().int().positive(),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal('request_change'),version:z.number().int().positive(),confirmed:z.literal(true),start:z.iso.datetime(),availabilityVersion:z.number().int().nonnegative()}).strict(),
 z.object({action:z.enum(['withdraw_change','accept_alternate','decline_alternate']),version:z.number().int().positive(),confirmed:z.literal(true),proposalId:z.uuid()}).strict()
]);
export const meetingSchema=z.object({instructions:z.string().trim().min(1).max(1500),link:z.string().trim().max(500).refine(v=>{if(!v)return true;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}},'Provide an optional HTTPS meeting/map link.')}).strict();
export const ownerActionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('approve'),version:z.number().int().positive(),confirmed:z.literal(true),meeting:meetingSchema,proof:tokenSchema.shape.token}).strict(),
 z.object({action:z.enum(['decline','cancel','complete','no_show']),version:z.number().int().positive(),confirmed:z.literal(true),proof:tokenSchema.shape.token}).strict(),
 z.object({action:z.enum(['approve_change','decline_change']),proposalId:z.uuid(),version:z.number().int().positive(),confirmed:z.literal(true),proof:tokenSchema.shape.token}).strict(),
 z.object({action:z.literal('offer_alternate'),proposalId:z.uuid().nullable(),version:z.number().int().positive(),confirmed:z.literal(true),start:z.iso.datetime(),availabilityVersion:z.number().int().nonnegative(),proof:tokenSchema.shape.token}).strict()
]);
export type GuestAction=z.infer<typeof guestActionSchema>;
export type OwnerAction=z.infer<typeof ownerActionSchema>;
export type ProposalDTO={id:string;actor:'guest'|'owner';start:string;end:string;expires:string;state:string};
export type BookingDTO={id:string;mode:MeetingMode;start:string;end:string;timezone:string;state:BookingState;version:number;holdExpires:string|null;proposal:ProposalDTO|null;meeting:z.infer<typeof meetingSchema>|null;needsAcknowledgement?:boolean};
export type OwnerBooking=BookingDTO & {details:BookingDetails;locale:'en'|'fa';events:{action:string;actor:string;at:string;version:number}[];scheduleConflict:boolean;delivery:{id:string;purpose:string;state:'queued'|'accepted'|'failed'|'unknown';disposition:string;attempts:number;createdAt:string;completedAt:string|null}[];contextLabel:string|null};
export const ownerScope=(id:string,action:string,version:number,proposalId?:string|null)=>'consultation.'+action+':'+id+':'+version+(proposalId?':'+proposalId:'');
export const KABUL='Asia/Kabul';
const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:KABUL,year:'numeric',month:'2-digit',day:'2-digit'});
export function kabulDate(d:Date){const parts=dateFormatter.formatToParts(d);return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')}
export function addDate(date:string,days:number){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function weekday(date:string){return new Date(date+'T00:00:00Z').getUTCDay()}
export function kabulInstant(date:string,minute:number){const day=addDate(date,Math.floor(minute/1440)),min=minute%1440; // Asia/Kabul is UTC+04:30; use IANA date projection to verify the current civil date.
 return new Date(day+'T'+String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0')+':00+04:30');
}
export function windowsFor(policy:BookingPolicy,date:string){return policy.exceptions.find(e=>e.date===date)?.windows??policy.weekly.filter(w=>w.weekday===weekday(date)).map(w=>w.window)}
// Four hourly Kabul starts. The optional legacy duration preserves an existing
// 30-minute appointment when it is rescheduled; new requests always last 60.
export function hourlyBlocks(date:string,duration=CONSULTATION_MINUTES):Slot[]{
 return CONSULTATION_HOURS.map(m=>{const start=kabulInstant(date,m);return {start:start.toISOString(),end:new Date(start.getTime()+duration*60000).toISOString(),kabulDate:date}});
}
export function candidates(policy:BookingPolicy,date:string,mode:MeetingMode,now=new Date(),duration=CONSULTATION_MINUTES):Slot[]{
 if(!policy.enabled||date<kabulDate(now)||date>addDate(kabulDate(now),policy.horizonDays-1))return [];
 const windows=windowsFor(policy,date).filter(w=>w.modes.includes(mode));
 return hourlyBlocks(date,duration).filter(s=>windows.some(w=>new Date(s.start)>=kabulInstant(date,w.start)&&new Date(s.end)<=kabulInstant(date,w.end))&&new Date(s.start).getTime()>=now.getTime()+policy.noticeHours*3600000);
}
// Edit one hour for one mode without dropping other modes or nonstandard windows.
export function setHourMode(windows:Window[],minute:number,mode:MeetingMode,enabled:boolean):Window[]{
 const cuts=[...new Set([minute,minute+60,...windows.flatMap(w=>[w.start,w.end])])].sort((a,b)=>a-b),out:Window[]=[];
 for(let i=0;i<cuts.length-1;i++){
  const start=cuts[i],end=cuts[i+1];if(end<=start)continue;
  const active=new Set(windows.filter(w=>w.start<=start&&w.end>=end).flatMap(w=>w.modes));
  if(start>=minute&&end<=minute+60){if(enabled)active.add(mode);else active.delete(mode)}
  const m=modes.filter(x=>active.has(x));if(!m.length)continue;
  const last=out.at(-1);if(last&&last.end===start&&last.modes.join()===m.join())last.end=end;
  else out.push({start,end,modes:[...m]});
 }
 return out;
}
// Change one or both modes without changing any other hour.
export function setHourModes(windows:Window[],minute:number,selected:readonly MeetingMode[],enabled:boolean):Window[]{
 return selected.reduce((next,mode)=>setHourMode(next,minute,mode,enabled),windows);
}
export function hourModeEnabled(windows:Window[],minute:number,mode:MeetingMode){
 return windows.some(w=>w.start<=minute&&w.end>=minute+60&&w.modes.includes(mode));
}
export function pairedTime(iso:string,timezone:string,locale:'en'|'fa'='en'){const f=(tz:string)=>new Intl.DateTimeFormat(locale==='fa'?'fa-AF':'en',{timeZone:tz,dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));return {local:f(timezone),kabul:f(KABUL)}}
