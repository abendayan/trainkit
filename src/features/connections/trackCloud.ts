import {gzipSync,gunzipSync} from "fflate";
import type {AppState,Workout} from "../../types";
import type {CloudTrackPointer,WorkoutTrack} from "../../coaching/tracks";
import {validWorkoutTrack,validCloudTrackPointer,trackCoverage,isCloudBacked,markCloudTrack,sameCloudTrack} from "../../coaching/tracks";
import {reviewedWindows,reviewSegments,trackSignature} from "../../coaching/segmentation";
import {captureRequestSession} from "../auth/session";
import {nativeHealthAvailable} from "./bridge";
import {get,set,del,keys} from "idb-keyval";
import {accountStorageKey} from "../../lib/accountScope";

export interface TrackEntry extends Omit<CloudTrackPointer,"generation"|"epoch"> {id:string;updatedAt:string}
export interface TrackStatus {generation:string;epoch:string|null;revision:string|null;consentId:string|null;enabled:boolean;includeGps:boolean}
export interface TrackCatalog extends TrackStatus {entries:TrackEntry[]}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
const validUuid=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const MAX_COMPRESSED=2750000,MAX_PLAIN=16*1024*1024;
const digest=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes).buffer)),b=>b.toString(16).padStart(2,"0")).join("");
const base64=(bytes:Uint8Array)=>{
  let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(binary);
};
const unbase64=(text:string)=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
export const healthTrackId=(w:Workout)=>w.source==="apple-health"&&/^healthkit-/.test(w.id)&&validUuid(w.id.slice(10).toLowerCase())?w.id.slice(10).toLowerCase():undefined;
export function pointer(status:TrackStatus,entry:TrackEntry):CloudTrackPointer{
  return {generation:status.generation,epoch:status.epoch!,version:entry.version,digest:entry.digest,points:entry.points,events:entry.events,gps:entry.gps,plainBytes:entry.plainBytes,bytes:entry.bytes,format:entry.format};
}
function statusOf(value:unknown):TrackStatus{
  if(!obj(value)||!validUuid(value.generation)||typeof value.enabled!=="boolean"||typeof value.includeGps!=="boolean"||
    !(value.epoch===null||validUuid(value.epoch))||!(value.revision===null||validUuid(value.revision))||
    !(value.consentId===null||validUuid(value.consentId))||((value.epoch===null)!==(value.revision===null))||
    ((value.epoch===null)!==(value.consentId===null))||value.enabled&&value.epoch===null)throw new Error("Invalid workout sync status.");
  return {generation:value.generation,epoch:value.epoch,revision:value.revision,consentId:value.consentId,enabled:value.enabled,includeGps:value.includeGps};
}
function entryOf(value:unknown,status:TrackStatus):TrackEntry{
  if(!obj(value)||!validUuid(value.id)||typeof value.updatedAt!=="string"||!Number.isFinite(Date.parse(value.updatedAt))||
    !validCloudTrackPointer({...value,generation:status.generation,epoch:status.epoch}))throw new Error("Invalid workout catalog entry.");
  return value as unknown as TrackEntry;
}
export class TrackCloudError extends Error {constructor(public status:number,message:string){super(message);}}
type Session=ReturnType<typeof captureRequestSession>;
async function request(session:Session,method:string,query="",body?:unknown){
  session.assertCurrent();const authorization=await session.authorization();
  const native=nativeHealthAvailable();
  let response:Response;
  try{response=await fetch((native?"https://trainkit.dev/api/workout-tracks":"/api/workout-tracks")+query,{
    method,headers:{Authorization:authorization,...(body===undefined?{}:{"Content-Type":"application/json"})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),cache:"no-store",credentials:native?"omit":"same-origin",redirect:"error",signal:AbortSignal.timeout(45000)
  });}catch{session.assertCurrent();throw new TrackCloudError(0,"Could not reach the workout recording service. Check the connection and retry.");}
  session.assertCurrent();
  const text=await response.text();session.assertCurrent();
  if(text.length>4*1024*1024)throw new Error("Workout sync response exceeds supported limits.");
  let data:unknown;try{data=JSON.parse(text);}catch{throw new TrackCloudError(response.status,"Workout detail sync is temporarily unavailable.");}
  if(!response.ok)throw new TrackCloudError(response.status,obj(data)&&typeof data.error==="string"?data.error.slice(0,300):"Workout detail sync failed.");
  if(!obj(data))throw new Error("Invalid workout sync response.");
  return data;
}
export async function readTrackCatalog(session=captureRequestSession()):Promise<TrackCatalog>{
  for(let attempt=0;attempt<3;attempt++){
    try{
      let cursor:string|null=null,initial:TrackStatus|undefined;
      const entries:TrackEntry[]=[],seen=new Set<string>(),cursors=new Set<string>();
      for(let i=0;i<101;i++){
        const data=await request(session,"GET",cursor?"?cursor="+encodeURIComponent(cursor):"");
        const s=statusOf(data);
        if(initial&&JSON.stringify(initial)!==JSON.stringify(s))throw new TrackCloudError(409,"Workout catalog changed during download.");
        initial=s;
        if(!Array.isArray(data.entries)||data.entries.length>500||!(data.nextCursor===null||typeof data.nextCursor==="string"&&data.nextCursor.length<=500))throw new Error("Invalid workout catalog page.");
        for(const raw of data.entries){const entry=entryOf(raw,s);if(seen.has(entry.id))throw new Error("Duplicate workout catalog entry.");seen.add(entry.id);entries.push(entry);}
        cursor=data.nextCursor as string|null;
        if(cursor===null)return {...s,entries};
        if(cursors.has(cursor))throw new Error("Workout catalog pagination did not advance.");cursors.add(cursor);
      }
      throw new Error("Workout catalog exceeds supported limits.");
    }catch(e){if(!(e instanceof TrackCloudError&&e.status===409)||attempt===2)throw e;}
  }
  throw new Error("Workout catalog changed during download.");
}
/** Settings are on the first catalog page; history pagination is unnecessary. */
export async function readTrackSettings(session=captureRequestSession()):Promise<TrackStatus>{
  return statusOf(await request(session,"GET"));
}
export async function configureTrackCloud(enabled:boolean,includeGps:boolean,session=captureRequestSession(),before?:TrackStatus):Promise<TrackStatus>{
  let current=before??await readTrackSettings(session);
  const initial=current,wantedGps=enabled&&includeGps;
  const matches=(s:TrackStatus)=>s.enabled===enabled&&s.includeGps===wantedGps;
  if(matches(current)&&current.consentId)return current;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const saved=statusOf(await request(session,"POST","",{generation:current.generation,revision:current.revision,enabled,includeGps:wantedGps}));
      if(saved.generation!==initial.generation||!matches(saved)||!saved.consentId)throw new TrackCloudError(409,"Apple Health settings changed. Review and save again.");
      return saved;
    }catch(error){
      if(!(error instanceof TrackCloudError)||!(error.status===0||error.status===409||error.status>=500))throw error;
      // A lost response may follow a committed write. Read it back.
      const fresh=await readTrackSettings(session);
      if(fresh.generation!==initial.generation||initial.epoch!==null&&fresh.epoch!==initial.epoch)throw new TrackCloudError(409,"Apple Health storage changed. Review and save again.");
      if(matches(fresh)&&fresh.consentId)return fresh;
      // Retry catalog-only revisions, never overwrite a different consent.
      if(error.status!==409||fresh.consentId!==initial.consentId||fresh.epoch!==initial.epoch||attempt===2)throw error;
      current=fresh;
    }
  }
  throw new TrackCloudError(409,"Apple Health settings changed. Review and save again.");
}
export async function deleteTrackCloud(id?:string,session=captureRequestSession()){
  const current=await readTrackCatalog(session);
  const result=await request(session,"DELETE",id?"?id="+encodeURIComponent(id):"",{generation:current.generation,revision:current.revision});
  return {...statusOf(result),cleanupPending:result.cleanupPending===true};
}
/** Do not send route-derived fields without the separate precise-route consent.
 * A locally richer recording remains local; only exact acknowledgements can
 * migrate it out of the inline unsynced state. */
export function withoutRoute(track:WorkoutTrack):WorkoutTrack|undefined{
  const remove=new Set(["latitude","longitude","horizontalAccuracyM","verticalAccuracyM","altitudeM","gpsSpeedMps"]);
  const points=track.points.map(p=>Object.fromEntries(Object.entries(p).filter(([k])=>!remove.has(k))) as unknown as WorkoutTrack["points"][number])
    .filter(p=>Object.keys(p).some(k=>!["timeMs","sampleEndMs","segment"].includes(k)));
  const sources=Object.fromEntries(Object.entries(track.seriesSources??{}).filter(([k])=>k!=="gps"&&!remove.has(k)));
  const next:WorkoutTrack={...track,points,seriesSources:sources,...(track.nativeRead?{nativeRead:{...track.nativeRead,routeRequested:false}}:{})};
  return validWorkoutTrack(next)?next:undefined;
}
export async function encodeCloudTrack(track:WorkoutTrack){
  const plain=enc.encode(JSON.stringify(track));
  if(plain.length>MAX_PLAIN)throw new Error("This recording exceeds the per-workout storage limit.");
  const bytes=gzipSync(plain,{level:6});
  if(bytes.length>MAX_COMPRESSED)throw new Error("This compressed recording exceeds the per-workout transfer limit; the local recording is kept.");
  return {digest:await digest(plain),payload:base64(bytes),bytes:bytes.length,plainBytes:plain.length};
}
export async function decodeCloudTrack(payload:unknown,ref:CloudTrackPointer,w:Workout):Promise<WorkoutTrack>{
  if(typeof payload!=="string"||payload.length!==Math.ceil(ref.bytes/3)*4||payload.length>Math.ceil(MAX_COMPRESSED/3)*4)throw new Error("Invalid compressed recording response.");
  const compressed=unbase64(payload);
  if(compressed.length!==ref.bytes||base64(compressed)!==payload||compressed.length<18)throw new Error("Invalid recording bytes.");
  const expected=new DataView(compressed.buffer,compressed.byteOffset+compressed.byteLength-4,4).getUint32(0,true);
  if(expected!==ref.plainBytes||expected>MAX_PLAIN)throw new Error("Invalid recording size.");
  const plain=gunzipSync(compressed,{out:new Uint8Array(expected)});
  if(plain.length!==expected||await digest(plain)!==ref.digest)throw new Error("Recording integrity check failed.");
  const t:unknown=JSON.parse(dec.decode(plain));
  if(!validWorkoutTrack(t)||!w.startDate||Math.abs(t.startMs-Date.parse(w.startDate))>1500||t.format!==ref.format||
    t.points.length!==ref.points||(t.events?.length??0)!==ref.events||(trackCoverage(t).gps>0)!==ref.gps)throw new Error("Downloaded recording does not match this workout.");
  return t;
}
export async function uploadCloudTrack(w:Workout,status:TrackStatus,entry:TrackEntry|undefined,session:Session){
  const id=healthTrackId(w);if(!id||!w.track||!status.enabled)throw new Error("No eligible recording to upload.");
  const original=w.track;
  const hasRoute=original.points.some(p=>p.latitude!==undefined||p.longitude!==undefined||p.altitudeM!==undefined||p.horizontalAccuracyM!==undefined||p.verticalAccuracyM!==undefined||p.gpsSpeedMps!==undefined);
  const selected=!status.includeGps&&hasRoute?withoutRoute(original):original;
  if(!selected)throw new Error("This recording requires route sharing or a separate non-route recording.");
  const encoded=await encodeCloudTrack(selected);
  session.assertCurrent();
  if(entry?.digest===encoded.digest)return {entry,status,encoded,track:selected,exact:selected===original};
  const data=await request(session,"PUT","?id="+encodeURIComponent(id),{generation:status.generation,epoch:status.epoch,revision:status.revision,consentId:status.consentId,expectedDigest:entry?.digest??null,digest:encoded.digest,payload:encoded.payload});
  const next=statusOf(data),saved=entryOf(data.entry,next);
  if(saved.id!==id||saved.digest!==encoded.digest||next.generation!==status.generation||next.epoch!==status.epoch)throw new Error("The server did not acknowledge this recording.");
  return {entry:saved,status:next,encoded,track:selected,exact:selected===original};
}
export async function downloadCloudTrack(w:Workout,status:TrackStatus,entry:TrackEntry,session:Session){
  const data=await request(session,"GET","?id="+encodeURIComponent(entry.id));
  const next=statusOf(data),saved=entryOf(data.entry,next);
  if(saved.id!==entry.id||saved.version!==entry.version||saved.digest!==entry.digest||next.generation!==status.generation||next.epoch!==status.epoch)throw new TrackCloudError(409,"Recording changed during download.");
  const ref=pointer(next,saved),track=await decodeCloudTrack(data.payload,ref,w);
  session.assertCurrent();
  return {ref,track,payload:data.payload as string};
}
/** Dedicated compressed local cache. Only server-acknowledged records go here.
 * Its bounded eviction never removes an unsynced inline recording. */
const CACHE="cloud-workout-cache-v1:";
const CACHE_LIMIT=32*1024*1024;
type CacheIndex=Record<string,{size:number;at:number}>;
let cacheTail:Promise<unknown>=Promise.resolve();
function cacheSerial<T>(fn:()=>Promise<T>):Promise<T>{
  const next=cacheTail.then(fn,fn);cacheTail=next.catch(()=>{});return next;
}
function cacheKeys(){return {root:accountStorageKey(CACHE),index:accountStorageKey(CACHE+"index")};}
export async function cacheCloudTrack(id:string,ref:CloudTrackPointer,payload:string){
  const {root,index}=cacheKeys(),key=root+id;
  await cacheSerial(async()=>{
    const raw=await get<CacheIndex>(index),entries:CacheIndex=raw&&typeof raw==="object"?raw:{};
    entries[id]={size:payload.length,at:Date.now()};
    await set(key,{ref,payload});
    const ordered=Object.entries(entries).sort((a,b)=>b[1].at-a[1].at);let size=0,n=0;
    for(const [k,v] of ordered){size+=v.size;n++;if(size>CACHE_LIMIT||n>60){await del(root+k);delete entries[k];}}
    await set(index,entries);
  });
}
export async function cachedCloudTrack(w:Workout,ref:CloudTrackPointer){
  const id=healthTrackId(w);if(!id)return;
  const raw=await get<{ref:CloudTrackPointer;payload:string}>(cacheKeys().root+id);
  if(!raw||!sameCloudTrack(raw.ref,ref))return;
  try{return await decodeCloudTrack(raw.payload,ref,w);}catch{return undefined;}
}
export async function removeCloudCache(id?:string){
  const {root,index}=cacheKeys();
  await cacheSerial(async()=>{
    if(id){await del(root+id);const entries=await get<CacheIndex>(index);if(entries){delete entries[id];await set(index,entries);}}
    else for(const key of await keys())if(typeof key==="string"&&key.startsWith(root))await del(key);
  });
}
/** Reconcile only metadata and previously acknowledged cached copies. Never
 * discard unacknowledged local tracks or athlete edits. */
export function reconcileCloudCatalog(state:AppState,catalog:TrackCatalog):AppState{
  const entries=new Map(catalog.entries.map(e=>[e.id,e]));
  let changed=false;
  const workouts=state.workouts.map(w=>{
    const id=healthTrackId(w);if(!id)return w;
    const entry=entries.get(id),ref=entry?pointer(catalog,entry):undefined;
    if(!ref&&!w.cloudTrack||sameCloudTrack(w.cloudTrack,ref))return w;
    changed=true;
    return {...w,cloudTrack:ref,...(isCloudBacked(w)?{track:undefined}:{})};
  });
  return changed?{...state,workouts}:state;
}
export function attachCloudRecording(state:AppState,workoutId:string,expected:WorkoutTrack|undefined,ref:CloudTrackPointer,track:WorkoutTrack,exact=true):AppState{
  const w=state.workouts.find(x=>x.id===workoutId);
  if(!w||w.track!==expected||w.nativeDetailsDisabled||!state.connections?.healthCloud?.workoutIds.includes(w.id))return state;
  if(!exact)return {...state,workouts:state.workouts.map(x=>x.id===w.id?{...x,cloudTrack:ref}:x)};
  markCloudTrack(track,ref);
  let next:Workout={...w,cloudTrack:ref,track};
  if(w.track&&w.segmentReview?.trackSignature===trackSignature(w.track)){
    const windows=reviewedWindows(w);
    if(windows.length===w.segmentReview.windows.length)try{next={...next,segmentReview:reviewSegments(next,windows)};}catch{/* preserve stale label */}
  }
  return {...state,workouts:state.workouts.map(x=>x.id===w.id?next:x)};
}
/** Keep a bounded working set in memory for reports and fitness. A selected
 * older report takes priority; other remote recordings remain on the backend. */
export function cloudWorkingSet(state:AppState,today:string,priorityId?:string){
  const max=64*1024*1024,cutoff=new Date(Date.parse(today+"T00:00:00Z")-83*86400000).toISOString().slice(0,10);
  const owned=new Set(state.connections?.healthCloud?.workoutIds??[]);
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  const rows=state.workouts.filter(w=>owned.has(w.id)&&!excluded.has(w.id)&&w.cloudTrack&&!w.nativeDetailsDisabled&&(w.id===priorityId||w.date>=cutoff&&w.date<=today))
    .sort((a,b)=>Number(b.id===priorityId)-Number(a.id===priorityId)||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  const wanted=new Set<string>();let bytes=0;
  for(const w of rows){if(wanted.size>=60||bytes+w.cloudTrack!.plainBytes>max)continue;wanted.add(w.id);bytes+=w.cloudTrack!.plainBytes;}
  return wanted;
}
export function trimCloudWorkingSet(state:AppState,wanted:Set<string>){
  let changed=false;
  const workouts=state.workouts.map(w=>{if(isCloudBacked(w)&&!wanted.has(w.id)){changed=true;return {...w,track:undefined};}return w;});
  return changed?{...state,workouts}:state;
}
