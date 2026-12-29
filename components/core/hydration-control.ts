'use client';
import {controlHydratedEvent} from '@/lib/shared/document-hydration';
/** Native form control ref commits only after React has reconciled that exact
 * element. This preserves extension markers even in streamed/Suspense pages. */
export function hydratedControl(node:HTMLElement|null){
 if(node)window.dispatchEvent(new CustomEvent(controlHydratedEvent,{detail:node}));
}
