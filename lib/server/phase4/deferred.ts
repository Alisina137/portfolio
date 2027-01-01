import 'server-only';
import {after} from 'next/server';

/** Committed outbox entries remain available to the scheduled worker even
 * when there is no Next request lifecycle (e.g. direct integration tests). */
export function deferCommunication(task:()=>Promise<void>){
 try{after(task)}catch(error){
  if(error instanceof Error&&error.message.startsWith('`after` was called outside a request scope.'))return;
  throw error;
 }
}
