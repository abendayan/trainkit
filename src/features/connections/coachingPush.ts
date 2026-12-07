import {captureRequestSession} from "../auth/session";
import {nativeCall,nativeHealthAvailable} from "./bridge";
import {coachingExact,coachingToken} from "../../../server/coaching-state.js";
import {validPushToken} from "../../../server/coaching-push-state.js";
export interface PushView{
  version:1;configured:boolean;deliveryEnabled:boolean;generation:string|null;deliveryRevision:string|null;revision:string|null;
  registrationId:string|null;leaseActive:boolean;lastAttempt:{at:string;status:"claimed"|"accepted"|"failed"}|null;
}
export interface NativePushStatus{available:boolean;authorized:boolean;canRequest:boolean;registrationId:string|null}
export function parsePushView(value:unknown):PushView{
  if(!coachingExact(value,["version","configured","deliveryEnabled","generation","deliveryRevision","revision","registrationId","leaseActive","lastAttempt"])||value.version!==1||
    !["configured","deliveryEnabled","leaseActive"].every(k=>typeof value[k]==="boolean")||
    !["generation","deliveryRevision","revision","registrationId"].every(k=>value[k]===null||coachingToken(value[k]))||
    !(value.lastAttempt===null||coachingExact(value.lastAttempt,["at","status"])&&typeof value.lastAttempt.at==="string"&&Number.isFinite(Date.parse(value.lastAttempt.at))&&["claimed","accepted","failed"].includes(value.lastAttempt.status)))throw new Error("Invalid notification status.");
  return value as PushView;
}
export function pushClient(){
  const session=captureRequestSession();
  const identity={userId:session.userId,sessionId:session.sessionId};
  const url=nativeHealthAvailable()?"https://trainkit.dev/api/coaching-push":"/api/coaching-push";
  async function request(method:"GET"|"PUT"|"DELETE",signal:AbortSignal,body?:unknown){
    const authorization=await session.authorization();session.assertCurrent();
    const response=await fetch(url,{method,headers:{Authorization:authorization,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,
      cache:"no-store",redirect:"error",credentials:"omit",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
    session.assertCurrent();
    if(!response.ok)throw new Error(response.status===409?"Notification registration changed. Refresh and review again.":response.status===503?"Apple push is not configured on the server.":response.status===401||response.status===403?"Sign in again to manage notifications.":"Notification registration is unavailable.");
    const text=await response.text();session.assertCurrent();
    if(text.length>8192)throw new Error("Invalid notification status.");
    return parsePushView(JSON.parse(text));
  }
  async function status(){
    const result=await nativeCall<unknown>("coachingPushStatus",identity);session.assertCurrent();
    if(!coachingExact(result,["available","authorized","canRequest","registrationId"])||!["available","authorized","canRequest"].every(k=>typeof result[k]==="boolean")||
      !(result.registrationId===null||coachingToken(result.registrationId)))throw new Error("This companion does not support notification registration.");
    return result as NativePushStatus;
  }
  async function token(explicit:boolean){
    const result=await nativeCall<{token:string}|null>("coachingPushToken",{...identity,explicit});session.assertCurrent();
    if(!validPushToken(result?.token))throw new Error("Apple did not return a valid notification token.");
    return result!.token;
  }
  return {request,status,token,assertCurrent:session.assertCurrent,
    confirm:async(registrationId:string)=>{session.assertCurrent();const result=await nativeCall<{confirmed?:boolean}|null>("confirmCoachingPush",{...identity,registrationId});session.assertCurrent();if(!result?.confirmed)throw new Error("Device notification consent was not saved.");},
    disable:async()=>{session.assertCurrent();await nativeCall("disableCoachingPush",identity);session.assertCurrent();}};
}
