'use client';
import {useEffect} from 'react';
import {documentHydratedEvent} from '@/lib/shared/document-hydration';
/** Signals the actual root hydrated, including routes with no panel shell. */
export function DocumentHydrated(){
 useEffect(()=>{window.dispatchEvent(new Event(documentHydratedEvent));},[]);
 return null;
}
