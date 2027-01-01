import {z} from 'zod';

export const reauthModeSchema=z.enum(['password','mfa','both']);
export type ReauthMode=z.infer<typeof reauthModeSchema>;
export type ReauthPolicy={mode:ReauthMode;version:number};

// Only explicitly listed workspace actions may use the owner's preference.
// Account security, session control, exports, recovery and unknown scopes
// always require both factors, including changes to this preference itself.
export function reauthModeForScope(scope:string, preference:ReauthMode):ReauthMode {
 const ordinary=/^(content\.(publish|archive|restore):|section\.[a-z_]+\.(publish|archive|restore):|project\.(publish|archive|restore):|projects\.curation\.publish:|media\.retire:|consultation\.(availability|approve|decline|cancel|complete|no_show|approve_change|decline_change|offer_alternate):|messages\.reply:)/i;
 return ordinary.test(scope)?preference:'both';
}
export const reauthPolicyScope=(version:number,mode:ReauthMode)=>'security.reauth-policy:'+version+':'+mode;
