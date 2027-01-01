import type {PublicContact} from '../phase2/b';
import type {Locale} from '../i18n';

// Owner-approved public portfolio WhatsApp number: 0775668812 (Afghanistan).
export const portfolioWhatsApp='https://wa.me/93775668812';
export function projectWhatsApp(locale:Locale):string {
 const greeting=locale==='fa'?'سلام، می‌خواهم درباره پروژه‌ام با شما گفتگو کنم.':'Hello, I’d like to discuss a project with you.';
 return portfolioWhatsApp+'?text='+encodeURIComponent(greeting);
}
// Other published channels must be explicitly reviewed; never infer from a phone.
export function publicWhatsApp(contact:PublicContact|undefined):string|null {
 const href=contact?.channels.find(c=>c.kind==='whatsapp')?.href;
 return href&&/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(href)?href:null;
}
export function whatsAppMessage(href:string,locale:Locale,details:{name:string;subject:string;message:string;related?:string}):string|null {
 if(!/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(href))return null;
 const fa=locale==='fa',lines=[fa?'سلام، می‌خواهم درباره یک پروژه گفتگو کنم.':'Hello, I’d like to discuss a project.'];
 if(details.name.trim())lines.push((fa?'نام: ':'Name: ')+details.name.trim().slice(0,100));
 if(details.subject.trim())lines.push((fa?'موضوع: ':'Subject: ')+details.subject.trim().slice(0,120));
 if(details.related?.trim())lines.push((fa?'مرتبط: ':'Related: ')+details.related.trim().slice(0,160));
 if(details.message.trim())lines.push('',details.message.trim().slice(0,2000));
 return href+'?text='+encodeURIComponent(lines.join('\n'));
}
