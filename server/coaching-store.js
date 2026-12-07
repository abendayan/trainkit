import {createHash} from "node:crypto";
import {BlobPreconditionFailedError} from "@vercel/blob";
import {COACHING_MAX_BYTES,validCoachingRemote,coachingObject} from "./coaching-state.js";
import {DELIVERY_POLICY,validDeliveryState} from "./coaching-delivery.js";
export const EMPTY_COACHING=Object.freeze({version:1,enabled:false,generation:null,revision:null,snapshot:null,updatedAt:null});
export const COACHING_STORAGE_MAX=COACHING_MAX_BYTES+DELIVERY_POLICY.maxBytes+4096;
/** @param {string} userId */
export const coachingAccountPath=userId=>"coaching/accounts/"+createHash("sha256").update(userId).digest("hex")+"/state-v1.json";
/** @param {unknown} e */
export const coachingConflict=e=>e instanceof BlobPreconditionFailedError||e instanceof Error&&(e.name==="BlobPreconditionFailedError"||e.message.includes("already exists"));
/** @param {ReadableStream<Uint8Array>} stream @param {number} max */
export async function boundedJson(stream,max){
  const reader=stream.getReader(),chunks=[];let size=0;
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>max){await reader.cancel().catch(()=>{});throw new Error("Stored data exceeds limit.");}chunks.push(Buffer.from(r.value));}}
  finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
/** @param {{get:typeof import("@vercel/blob").get}} store @param {string} path @returns {Promise<{state:Record<string,any>,delivery:import("./coaching-delivery.js").DeliveryState|undefined,etag:string|null}>} */
export async function loadCoaching(store,path){
  const result=await store.get(path,{access:"private",useCache:false,headers:{"Accept-Encoding":"identity"}});
  if(!result)return {state:EMPTY_COACHING,delivery:undefined,etag:null};
  if(result.statusCode!==200)throw new Error("Coaching origin read failed");
  if(result.blob.size>COACHING_STORAGE_MAX){await result.stream.cancel().catch(()=>{});throw new Error("Oversized coaching snapshot");}
  const saved=await boundedJson(result.stream,COACHING_STORAGE_MAX);
  if(!coachingObject(saved))throw new Error("Invalid coaching snapshot");
  const {delivery,...state}=saved;
  if(!validCoachingRemote(state)||!state.generation||typeof result.blob.etag!=="string"||
    delivery!==undefined&&(!state.enabled||!validDeliveryState(delivery)))throw new Error("Invalid coaching snapshot");
  return {state,delivery,etag:result.blob.etag};
}
/** @param {{put:typeof import("@vercel/blob").put}} store @param {string} path @param {Record<string,any>} state @param {string|null} etag @param {import("./coaching-delivery.js").DeliveryState|undefined} delivery */
export async function saveCoaching(store,path,state,etag,delivery){
  if(!validCoachingRemote(state)||delivery!==undefined&&(!state.enabled||!validDeliveryState(delivery)))throw new Error("Invalid coaching storage write");
  const text=JSON.stringify({...state,...(delivery===undefined?{}:{delivery})});
  if(Buffer.byteLength(text)>COACHING_STORAGE_MAX)throw new Error("Coaching storage exceeds limit");
  await store.put(path,text,{access:"private",addRandomSuffix:false,contentType:"application/json",...(etag?{allowOverwrite:true,ifMatch:etag}:{allowOverwrite:false})});
}
