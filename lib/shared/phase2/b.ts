import {z} from 'zod';
import type {Locale} from '../i18n';
const text=(max:number)=>z.string().max(max).transform(v=>v.trim());
const bilingual=(max:number)=>z.object({en:text(max),fa:text(max)}).strict();
const locale=z.enum(['en','fa']);
export const cvDraftSchema=z.object({primaryLanguage:z.enum(['','en','fa']),primaryId:z.uuid().nullable(),secondaryId:z.uuid().nullable(),label:bilingual(100),rightsReviewed:z.boolean()}).strict();
export type CvDraft=z.infer<typeof cvDraftSchema>;
export const blankCv=():CvDraft=>({primaryLanguage:'',primaryId:null,secondaryId:null,label:{en:'',fa:''},rightsReviewed:false});
export const cvPublicSchema=z.object({path:z.string().regex(/^\/(en|fa)\/cv\?v=[0-9a-f]{64}$/),language:locale,label:z.string().trim().min(1).max(100)}).strict();
export type PublicCv=z.infer<typeof cvPublicSchema>;
export type CvFile={id:string;filename:string;size:number;mime:'application/pdf';hash:string;pages:number;createdAt:string};
export function cvIssues(draft:CvDraft):Record<string,string>{
 const issues:Record<string,string>={};
 if(!draft.primaryLanguage)issues.primaryLanguage='Declare the actual language of the primary PDF.';
 if(!draft.primaryId)issues.primaryId='Choose an approved, validated PDF.';
 if(draft.secondaryId&&draft.secondaryId===draft.primaryId)issues.secondaryId='Choose a distinct second-language PDF or leave it empty.';
 if(Boolean(draft.label.en)!==Boolean(draft.label.fa))issues[draft.label.en?'label.fa':'label.en']='Provide the matching label or leave both blank.';
 if(!draft.rightsReviewed)issues.rightsReviewed='Confirm the document is appropriate for public access.';
 return issues;
}
export const contactKinds=['email','phone','whatsapp','github','linkedin','website','other'] as const;
export type ContactKind=typeof contactKinds[number];
export const contactKindLabels:Record<ContactKind,string>={email:'Email',phone:'Phone',whatsapp:'WhatsApp',github:'GitHub',linkedin:'LinkedIn',website:'Website',other:'Other approved link'};
export const contactChannelSchema=z.object({id:z.uuid(),kind:z.enum(contactKinds),label:bilingual(100),address:text(1000),visible:z.boolean(),reviewed:z.boolean()}).strict();
export type ContactChannel=z.infer<typeof contactChannelSchema>;
export const contactDraftSchema=z.object({heading:bilingual(120),introduction:bilingual(1600),channels:z.array(contactChannelSchema).max(24)}).strict().refine(d=>new Set(d.channels.map(c=>c.id)).size===d.channels.length,{path:['channels'],message:'Channel IDs must be unique.'});
export type ContactDraft=z.infer<typeof contactDraftSchema>;
export const blankContact=():ContactDraft=>({heading:{en:'',fa:''},introduction:{en:'',fa:''},channels:[]});
const controls=/[\x00-\x20\x7f]/;
function publicHttps(raw:string):URL|null {
 if(raw.length>1000||controls.test(raw)||/%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)||!raw.startsWith('https://'))return null;
 try{const u=new URL(raw);const host=u.hostname.toLowerCase();
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||host.endsWith('.')||host.includes(':')||/^\d+(?:\.\d+)*$/.test(host)||!host.includes('.')||!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)||/\.(?:localhost|local|internal|onion|invalid|test|example)$/.test(host))return null;
  return u;
 }catch{return null}
}
export function contactHref(kind:ContactKind,address:string):string|null {
 const value=address.trim();
 if(!value||controls.test(value))return null;
 if(kind==='email')return /^[A-Za-z0-9.!#$&'*+\-\/=?^_`{|}~]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(value)&&value.length<=254&&z.email().safeParse(value).success&&!/[?%#&]/.test(value)?'mailto:'+value:null;
 if(kind==='phone')return /^\+[1-9]\d{7,14}$/.test(value)?'tel:'+value:null;
 if(kind==='whatsapp'){
  if(/^\+[1-9]\d{7,14}$/.test(value))return 'https://wa.me/'+value.slice(1);
  const url=publicHttps(value);return url&&url.hostname==='wa.me'&&/^\/[1-9]\d{7,14}\/?$/.test(url.pathname)?'https://wa.me/'+url.pathname.replace(/\//g,''):null;
 }
 const u=publicHttps(value);if(!u)return null;
 if(kind==='github'&&(!['github.com','www.github.com'].includes(u.hostname)||!/^\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/?$/.test(u.pathname)))return null;
 if(kind==='linkedin'&&(!['linkedin.com','www.linkedin.com'].includes(u.hostname)||!/^\/(?:in|company)\/[A-Za-z0-9][A-Za-z0-9-]{0,99}\/?$/.test(u.pathname)))return null;
 return u.href;
}
const publicChannel=z.object({id:z.uuid(),kind:z.enum(contactKinds),label:z.string().trim().min(1).max(100),href:z.string().max(1200)}).strict().refine(c=>{
 const input=c.kind==='email'?c.href.slice(7):c.kind==='phone'?c.href.slice(4):c.href;
 return contactHref(c.kind,input)===c.href;
},{path:['href'],message:'Invalid public contact link.'});
export const contactPublicSchema=z.object({heading:z.string().trim().min(1).max(120),introduction:z.string().trim().max(1600).optional(),channels:z.array(publicChannel).max(24)}).strict();
export type PublicContact=z.infer<typeof contactPublicSchema>;
export function contactIssues(draft:ContactDraft):Record<string,string>{
 const out:Record<string,string>={};
 for(const l of ['en','fa'] as const) if(!draft.heading[l])out['heading.'+l]='Enter the matching section heading.';
 if(Boolean(draft.introduction.en)!==Boolean(draft.introduction.fa))out['introduction.'+(draft.introduction.en?'fa':'en')]='Provide the other language or leave both blank.';
 const seen=new Set<string>();
 for(const c of draft.channels){if(!c.visible)continue;const prefix='channels.'+c.id;
  for(const l of ['en','fa'] as const)if(!c.label[l])out[prefix+'.label.'+l]='Enter the localized channel label.';
  const href=contactHref(c.kind,c.address);
  if(!href)out[prefix+'.address']='Enter a safe, valid destination for this channel.';
  else if(seen.has(href.toLowerCase()))out[prefix+'.address']='Remove the duplicate public contact destination.';
  else seen.add(href.toLowerCase());
  if(!c.reviewed)out[prefix+'.reviewed']='Confirm ownership, accuracy and public sharing.';
 }
 return out;
}
export function projectContact(draft:ContactDraft,locale:Locale):PublicContact {
 return contactPublicSchema.parse({heading:draft.heading[locale],...(draft.introduction[locale]?{introduction:draft.introduction[locale]}:{}),channels:draft.channels.filter(c=>c.visible&&c.reviewed).flatMap(c=>{const href=contactHref(c.kind,c.address);return href?[{id:c.id,kind:c.kind,label:c.label[locale],href}]:[]})});
}
