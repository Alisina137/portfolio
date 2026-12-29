'use client';
import type {ApiResult,ApiFailure} from '@/lib/shared/api';
import {isSuccess} from '@/lib/shared/api';
import {announceOwnerSignout} from '@/components/core';
export class EditorialError extends Error{
 constructor(public code:string,public fields:Record<string,string>={}){super(code)}
}
export async function api<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal});
 if(response.status===401){announceOwnerSignout();throw new EditorialError('UNAUTHORIZED')}
 let result:ApiResult<T>;try{result=await response.json()}catch{throw new EditorialError('UNAVAILABLE')}
 if(!response.ok||!isSuccess(result)){const e=result as ApiFailure;throw new EditorialError(e.messageKey??'UNAVAILABLE',e.fieldErrors??{})}return result.data;
}
export function friendly(e:unknown){
 if(e instanceof Error&&e.name==='AbortError')return 'Upload cancelled. Your unsaved content has not changed.';
 if(!(e instanceof EditorialError))return 'Unable to complete the request. Please try again.';
 const labels:Record<string,string>={'content.revisionChanged':'This content changed in another tab. Reopen the latest version before continuing.','content.incomplete':'Finish both languages and all required fields.','content.reviewExpired':'The review expired or changed. Review the exact draft again.','content.alreadyPublished':'This revision is already published.','media.invalidImage':'Choose a valid JPEG, PNG or WebP image. The file must be no larger than 10 MB.','media.tooLarge':'Image must be no larger than 10 MB.','media.assetReferenced':'This asset is used by a revision and cannot be retired.','media.selectValidatedPortrait':'Please choose a validated portrait.','media.selectValidatedAsset':'Choose a validated asset of the required type.','media.invalidMetadata':'Check the paired language fields, source rights and required metadata.','media.storageUnavailable':'Private media storage is currently unavailable. Your draft is safe.','media.changed':'This asset changed. Refresh its details and try again.','translation.localUnavailable':'Local Ollama is unavailable. You can still export or edit translation manually.','translation.emptySource':'Enter and save the source text first.','translation.tooLong':'The suggestion exceeds this field’s length limit.','translation.invalid':'The imported suggestion has an invalid format.','UNAUTHORIZED':'Sign in again to continue.','security.invalidOrigin':'The request was rejected. Refresh and try again.','security.freshProofRequired':'Identity confirmation expired or is for a different action. Confirm again.','operations.alertChanged':'This alert changed or was already handled. Reload its exact current state.','operations.recoveryNotVerified':'A successful subsequent provider check is required before resolving this alert.','operations.invalidFilter':'The selected filter is invalid.'};
 return labels[e.code]??'Unable to complete the request. Check the form or refresh and try again.';
}
