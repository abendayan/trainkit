import {captureRequestSession} from "../auth/session";
import {nativeHealthAvailable} from "./bridge";
import {coachingExact,coachingToken} from "../../../server/coaching-state.js";
import {validDeliverySettings,validReviewEntry,DELIVERY_POLICY} from "../../../server/coaching-delivery.js";
import type {DeliverySettings,ReviewEntry} from "../../../server/coaching-delivery.js";
export type {DeliverySettings,ReviewEntry};
export interface DeliveryView{version:1;cloudEnabled:boolean;generation:string|null;revision:string|null;settings:DeliverySettings|null;entries:ReviewEntry[];schedulerConfigured:boolean}
export function parseDeliveryView(x:unknown):DeliveryView{
  if(!coachingExact(x,["version","cloudEnabled","generation","revision","settings","entries","schedulerConfigured"])||x.version!==1||
    typeof x.cloudEnabled!=="boolean"||!(x.generation===null||coachingToken(x.generation))||!(x.revision===null||coachingToken(x.revision))||
    !(x.settings===null||validDeliverySettings(x.settings))||!Array.isArray(x.entries)||x.entries.length>DELIVERY_POLICY.maxEntries||
    !x.entries.every(validReviewEntry)||new Set(x.entries.map(e=>e.id)).size!==x.entries.length||typeof x.schedulerConfigured!=="boolean"||
    !x.cloudEnabled&&(x.settings!==null||x.entries.length)||x.settings===null&&x.entries.length)throw new Error("Invalid scheduled coaching response.");
  return x as DeliveryView;
}
export async function deliveryRequest(method:"GET"|"PUT"|"DELETE",signal:AbortSignal,body?:unknown){
  const session=captureRequestSession(),native=nativeHealthAvailable();
  const url=native?"https://trainkit.dev/api/coaching-delivery":"/api/coaching-delivery";
  const authorization=await session.authorization();session.assertCurrent();
  const response=await fetch(url,{method,headers:{Authorization:authorization,...(body?{"Content-Type":"application/json"}:{})},
    body:body?JSON.stringify(body):undefined,cache:"no-store",redirect:"error",credentials:native?"omit":"same-origin",signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
  session.assertCurrent();
  if(!response.ok)throw new Error(response.status===409?"Coaching or delivery settings changed. Refresh before saving.":response.status===503?"Scheduled coaching or private storage is not configured.":response.status===401||response.status===403?"Sign in again to access scheduled coaching.":"Scheduled coaching is temporarily unavailable.");
  const text=await response.text();session.assertCurrent();
  if(new TextEncoder().encode(text).length>DELIVERY_POLICY.maxBytes+4096)throw new Error("Oversized scheduled coaching response.");
  return parseDeliveryView(JSON.parse(text));
}
