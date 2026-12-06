import {captureRequestSession} from "../auth/session";
import {nativeHealthAvailable} from "./bridge";
import {assertCoachingRemote} from "./coachingState";
import type {CoachingRemote,CoachingSnapshot} from "./coachingState";
import {COACHING_MAX_BYTES} from "../../../server/coaching-state.js";
export class CoachingChanged extends Error{constructor(){super("Coaching data changed on another device. Refresh and review again.");}}
export function coachingTransport(signal:AbortSignal){
  const session=captureRequestSession();
  const native=nativeHealthAvailable();
  const url=native?"https://trainkit.dev/api/coaching-state":"/api/coaching-state";
  async function request(method:string,body?:unknown):Promise<CoachingRemote>{
    const authorization=await session.authorization();
    session.assertCurrent();
    const text=body===undefined?undefined:JSON.stringify(body);
    if(text&&new TextEncoder().encode(text).length>COACHING_MAX_BYTES+4096)throw new Error("Coaching data exceeds the 3 MiB limit.");
    const response=await fetch(url,{method,body:text,headers:{Authorization:authorization,...(text?{"Content-Type":"application/json"}:{})},cache:"no-store",credentials:native?"omit":"same-origin",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
    session.assertCurrent();
    if(response.status===409)throw new CoachingChanged();
    if(!response.ok)throw new Error(response.status===401||response.status===403?"Sign in again to use coaching sync.":response.status===413?"Coaching data exceeds the 3 MiB limit.":`Coaching sync could not complete (${response.status}). Your local records are unchanged.`);
    const result=await response.text();session.assertCurrent();
    if(new TextEncoder().encode(result).length>COACHING_MAX_BYTES+4096)throw new Error("Oversized coaching cloud response.");
    return assertCoachingRemote(JSON.parse(result));
  }
  return {assertCurrent:session.assertCurrent,
    read:()=>request("GET"),
    write:(remote:CoachingRemote,snapshot:CoachingSnapshot,action:"enable"|"replace")=>request("PUT",{generation:remote.generation,revision:remote.revision,action,snapshot}),
    remove:(remote:CoachingRemote)=>request("DELETE",{generation:remote.generation,revision:remote.revision})};
}
