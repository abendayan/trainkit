import type {AppState,Workout} from "../../types";
import type {NativeTrackResult,TrackPoint,WorkoutTrack} from "../../coaching/tracks";
import {canReadNativeTrack,checkTrackBudget,validWorkoutTrack,validateNativeTrackResult,MAX_TRACK_POINTS} from "../../coaching/tracks";
import {reviewedWindows,reviewSegments,trackSignature} from "../../coaching/segmentation";

export type DetailPreferences={enabled:boolean;includeRoute:boolean;historyDays:7|28|84};
export const defaultDetailPreferences=():DetailPreferences=>({enabled:false,includeRoute:false,historyDays:28});
export function parseDetailPreferences(value:unknown):DetailPreferences{
  if(!value||typeof value!=="object")return defaultDetailPreferences();
  const p=value as Partial<DetailPreferences>;
  return typeof p.enabled==="boolean"&&typeof p.includeRoute==="boolean"&&[7,28,84].includes(p.historyDays??0)
    ? {enabled:p.enabled,includeRoute:p.includeRoute,historyDays:p.historyDays!}:defaultDetailPreferences();
}
export function detailEligible(state:AppState,w:Workout){
  return canReadNativeTrack(w)&&!w.nativeDetailsDisabled&&!state.connections?.healthCloudPaused&&
    !!state.connections?.healthCloud?.workoutIds.includes(w.id)&&!state.insights?.excludedWorkoutIds.includes(w.id)&&
    (!w.track||w.track.format==="healthkit");
}
export function needsNativeDetails(w:Workout,p:DetailPreferences){
  return !w.track?!w.cloudTrack:w.track.format==="healthkit"&&(!w.track.nativeRead||p.includeRoute&&!w.track.nativeRead.routeRequested);
}
export function detailCandidates(state:AppState,p:DetailPreferences,today:string,priorityId?:string,forceId?:string){
  if(!p.enabled||state.connections?.healthCloudPaused)return [];
  const cutoff=new Date(Date.parse(today+"T00:00:00Z")-(p.historyDays-1)*86400000).toISOString().slice(0,10);
  const owned=new Set(state.connections?.healthCloud?.workoutIds??[]),excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  return state.workouts.filter(w=>canReadNativeTrack(w)&&!w.nativeDetailsDisabled&&owned.has(w.id)&&!excluded.has(w.id)&&
    (!w.track||w.track.format==="healthkit")&&w.date<=today&&
    (priorityId?w.id===priorityId:w.id===forceId||w.date>=cutoff)&&
    (needsNativeDetails(w,p)||w.id===forceId))
    .sort((a,b)=>Number(b.id===forceId)-Number(a.id===forceId)||b.date.localeCompare(a.date)||(b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id));
}
const gpsFields=new Set(["latitude","longitude","altitudeM","horizontalAccuracyM","verticalAccuracyM","gpsSpeedMps"]);
const distanceFields=new Set(["distanceM","distanceDeltaM"]);
const bookkeeping=new Set(["timeMs","sampleEndMs","segment"]);
const group=(key:string)=>gpsFields.has(key)?"gps":distanceFields.has(key)?"distance":key;
function augmentTrack(old:WorkoutTrack,incoming:WorkoutTrack):WorkoutTrack|undefined{
  if(old.format!=="healthkit"||incoming.startMs!==old.startMs||!incoming.nativeRead)return;
  // Never replace an existing sensor series with a different source or a
  // shorter read. Add only entirely missing series and source event metadata.
  const existingGroups=new Set<string>();
  for(const p of old.points)for(const k of Object.keys(p))if(!bookkeeping.has(k))existingGroups.add(group(k));
  const additions:TrackPoint[]=[];
  for(const p of incoming.points){
    const fields=Object.entries(p).filter(([k])=>!bookkeeping.has(k)&&!existingGroups.has(group(k)));
    if(fields.length)additions.push({timeMs:p.timeMs,segment:p.segment,...(p.sampleEndMs===undefined?{}:{sampleEndMs:p.sampleEndMs}),...Object.fromEntries(fields)});
  }
  if(old.points.length+additions.length>MAX_TRACK_POINTS)return;
  const events=incoming.events?.length?incoming.events:old.events??[];
  // Preserve boundaries from the old recording and include the new actual
  // pause/resume events. Segment numbers are bookkeeping, not workout roles.
  const boundaries=new Set<number>();
  for(const series of [old.points,incoming.points]){
    for(let i=1;i<series.length;i++)if(series[i].segment!==series[i-1].segment)boundaries.add(series[i].timeMs);
  }
  for(const e of events)if(["pause","resume","motion-paused","motion-resumed"].includes(e.kind))boundaries.add(e.startMs);
  const times=[...boundaries].sort((a,b)=>a-b);
  let segment=0;
  const points=[...old.points,...additions].sort((a,b)=>a.timeMs-b.timeMs||(a.sampleEndMs??a.timeMs)-(b.sampleEndMs??b.timeMs)).map(p=>{
    while(segment<times.length&&times[segment]<=p.timeMs)segment++;
    return {...p,segment};
  });
  const sources={...old.seriesSources};
  for(const [k,v] of Object.entries(incoming.seriesSources??{}))if(!existingGroups.has(group(k)))sources[k]=v;
  const track:WorkoutTrack={...old,points,events,workoutEndMs:incoming.workoutEndMs,
    seriesSources:sources,nativeRead:{version:2,routeRequested:!!old.nativeRead?.routeRequested||incoming.nativeRead.routeRequested,
      warnings:[...new Set([...(incoming.nativeRead.warnings??[])])].slice(0,30)}};
  return validWorkoutTrack(track)?track:undefined;
}
export type DetailApply={state:AppState;outcome:"saved"|"events-only"|"changed"|"budget"|"invalid"|"retained"};
/** Apply to the latest state, not the snapshot that preceded the native await.
 * A deleted workout, a user-replaced track or a disabled connection cannot
 * be resurrected. Existing reviewed time labels survive additive enrichment. */
export function applyAutomaticDetail(state:AppState,workoutId:string,expectedTrack:WorkoutTrack|undefined,result:unknown,includeRoute:boolean):DetailApply{
  const fail=(outcome:DetailApply["outcome"]):DetailApply=>({state,outcome});
  const w=state.workouts.find(x=>x.id===workoutId);
  if(!w||!detailEligible(state,w)||w.track!==expectedTrack)return fail("changed");
  if(!validateNativeTrackResult(w,result)||!result.track.nativeRead||result.track.nativeRead.routeRequested!==includeRoute)return fail("invalid");
  const incoming=result.track;
  if(!includeRoute&&incoming.points.some(p=>p.latitude!==undefined||p.longitude!==undefined))return fail("invalid");
  const track=w.track?augmentTrack(w.track,incoming):incoming;
  if(!track)return fail("retained");
  const confirmed=reviewedWindows(w);
  const save=(t:WorkoutTrack)=>{
    let next:Workout={...w,track:t};
    if(w.track&&w.segmentReview&&w.segmentReview.trackSignature===trackSignature(w.track)&&confirmed.length===w.segmentReview.windows.length){
      try{next={...next,segmentReview:reviewSegments(next,confirmed)};}catch{/* Keep the old review stale rather than inventing boundaries. */}
    }
    const workouts=state.workouts.map(x=>x.id===workoutId?next:x);
    return checkTrackBudget(workouts)?{...state,workouts}:undefined;
  };
  const merged=save(track);
  if(merged)return {state:merged,outcome:track.points.length?"saved":"events-only"};
  // Preserve source intervals even when a long raw track exceeds the temporary
  // local budget. No partial raw stream is silently downsampled or evicted.
  if(!w.track&&incoming.events?.length){
    const eventsOnly:WorkoutTrack={...incoming,points:[],seriesSources:{},nativeRead:{...incoming.nativeRead!,warnings:[...(incoming.nativeRead!.warnings??[]),"Sensor series withheld because the local raw-track storage budget is full."].slice(-30)}};
    const reduced=save(eventsOnly);
    if(reduced)return {state:reduced,outcome:"events-only"};
  }
  return fail("budget");
}
export function nativeDetailCoverage(state:AppState){
  const owned=new Set(state.connections?.healthCloud?.workoutIds??[]);
  const workouts=state.workouts.filter(w=>owned.has(w.id)&&canReadNativeTrack(w));
  const tracks=workouts.filter(w=>w.track?.points.length);
  return {total:workouts.length,raw:tracks.length,events:workouts.filter(w=>!!w.track?.events?.length).length,
    hr:tracks.filter(w=>w.track!.points.some(p=>p.heartRate!==undefined)).length,
    gps:tracks.filter(w=>w.track!.points.some(p=>p.latitude!==undefined)).length,
    omitted:workouts.filter(w=>w.nativeDetailsDisabled).length};
}
