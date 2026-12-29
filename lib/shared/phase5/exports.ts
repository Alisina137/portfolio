import {z} from 'zod';
import {dateSchema} from '@/lib/shared/phase4/consultations';
export const exportScopes=['content','consultations','contacts','privacy_requests'] as const;
export type ExportScope=typeof exportScopes[number];
export const scopeLabels:Record<ExportScope,string>={content:'Published content only',consultations:'Verified consultations (private)',contacts:'Verified contact messages (private)',privacy_requests:'Verified privacy requests (private)'};
export const exportFields:Record<ExportScope,readonly string[]>={
 content:['kind','locale','publishedAt','content'],
 consultations:['reference','status','receivedAt','appointment','name','email','phone','company','purpose','budget','timeline'],
 contacts:['reference','status','receivedAt','name','email','subject','message'],
 privacy_requests:['reference','status','receivedAt','kind','email','details']
};
export const fieldLabels:Record<string,string>={kind:'Kind / type',locale:'Language',publishedAt:'Published date',content:'Published bilingual projection',reference:'Record reference',status:'Status',receivedAt:'Verified date',appointment:'Appointment time & mode',name:'Name',email:'Verified email',phone:'Telephone',company:'Organization',purpose:'Consultation purpose',budget:'Budget estimate',timeline:'Project timeline',subject:'Message subject',message:'Message text',details:'Request details'};
export const exportIntentSchema=z.object({scope:z.enum(exportScopes),from:dateSchema,to:dateSchema,fields:z.array(z.string().max(30)).min(1).max(12),purpose:z.string().trim().max(500).default('')}).strict().superRefine((v,c)=>{
 if(v.to<v.from||Date.parse(v.to)-Date.parse(v.from)>366*86400000)c.addIssue({code:'custom',path:['to'],message:'Choose a valid date interval of up to 366 days.'});
 if(new Set(v.fields).size!==v.fields.length||v.fields.some(k=>!exportFields[v.scope].includes(k)))c.addIssue({code:'custom',path:['fields'],message:'Choose allowed fields only.'});
 if(v.scope==='content'&&v.purpose||v.scope!=='content'&&(!v.purpose||v.purpose.length<8))c.addIssue({code:'custom',path:['purpose'],message:'Document the necessary scope without personal details.'});
});
export type ExportIntent=z.infer<typeof exportIntentSchema>;
export type SafeIntent=Omit<ExportIntent,'purpose'>;
export const exportStates=['queued','ready','expired','failed','unknown'] as const;
export type ExportState=typeof exportStates[number];
export const reviewSchema=z.object({reviewId:z.uuid(),proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/),confirmed:z.literal(true)}).strict();
export const grantSchema=z.object({version:z.number().int().positive(),proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/),confirmed:z.literal(true)}).strict();
export const downloadSchema=z.object({receipt:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();
export const filtersSchema=z.object({scope:z.enum(['all',...exportScopes]).default('all'),status:z.enum(['all',...exportStates]).default('all'),days:z.coerce.number().int().refine(v=>[7,30,90,365].includes(v)).default(30),page:z.coerce.number().int().min(0).max(1000).default(0)}).strict();
export type ExportFilters=z.infer<typeof filtersSchema>;
export type ExportSummary={id:string;intent:SafeIntent;count:number;state:ExportState;version:number;createdAt:string;expiresAt:string;downloadedAt:string|null;hash:string|null;bytes:number|null;reason:string|null}
export type ExportReview={reviewId:string;intent:SafeIntent;count:number;expiresAt:string;scope:string};
