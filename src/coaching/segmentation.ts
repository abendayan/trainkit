import type { Sport, Workout } from "../types";
import type { WorkoutBlock, WorkoutPrescription } from "./prescriptions";
import type { TrackPoint, WorkoutTrack } from "./tracks";
import { validWorkoutTrack } from "./tracks";
import { analyzeTrackQuality, TRACK_QUALITY_POLICY } from "./trackQuality";
import type { TrackQualityReport } from "./trackQuality";

export const segmentRoles = ["warmup","main","quality","recovery","cooldown"] as const;
export type SegmentRole = typeof segmentRoles[number];
export interface SegmentWindow {
  startMs: number;
  endMs: number;
  role: SegmentRole;
}
export interface SegmentReview {
  version: 1;
  trackSignature: string;
  windows: SegmentWindow[];
}
export interface DistanceSpan {
  startMs: number;
  endMs: number;
  distanceM: number;
  segment: number;
}
export interface SegmentCandidate extends SegmentWindow {
  method: "ordered-distance" | "ordered-time" | "recorded-laps";
  reason: string;
  blockIndex: number;
}
const obj = (x: unknown): x is Record<string,unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const stamp = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x>=0 && x<=Date.UTC(2200,0,1);
export function validateSegmentReview(x: unknown): x is SegmentReview {
  if (!obj(x) || x.version!==1 || typeof x.trackSignature!=="string" ||
      !/^[0-9a-f]{8}-\d+$/.test(x.trackSignature) || !Array.isArray(x.windows) || x.windows.length>500) return false;
  let end=0;
  for (const w of x.windows) {
    if (!obj(w) || !stamp(w.startMs) || !stamp(w.endMs) || w.startMs<end ||
        w.endMs<=w.startMs || !segmentRoles.includes(w.role as SegmentRole)) return false;
    end=w.endMs;
  }
  return true;
}
/** Non-security content key: a replacement recording invalidates old reviews. */
export function trackSignature(track: WorkoutTrack): string {
  const raw=JSON.stringify(track);
  let hash=2166136261;
  for(let i=0;i<raw.length;i++) hash=Math.imul(hash^raw.charCodeAt(i),16777619);
  return (hash>>>0).toString(16).padStart(8,"0")+"-"+raw.length;
}
export function trackEnd(track: WorkoutTrack): number {
  return track.points.reduce((end,p)=>Math.max(end,p.sampleEndMs??p.timeMs),track.workoutEndMs??track.events?.reduce((end,e)=>Math.max(end,e.endMs),track.startMs)??track.startMs);
}
export function reviewedWindows(workout: Workout): SegmentWindow[] {
  if (!workout.track || !validateSegmentReview(workout.segmentReview) ||
      workout.segmentReview.trackSignature!==trackSignature(workout.track)) return [];
  const end=trackEnd(workout.track);
  return workout.segmentReview.windows.filter(w=>w.startMs>=workout.track!.startMs&&w.endMs<=end);
}
export function reviewSegments(workout: Workout, windows: SegmentWindow[]): SegmentReview {
  if (!workout.track || !validWorkoutTrack(workout.track)) throw new Error("A recorded track is required.");
  const result:SegmentReview={version:1,trackSignature:trackSignature(workout.track),windows:[...windows].sort((a,b)=>a.startMs-b.startMs)};
  const end=trackEnd(workout.track);
  if (!validateSegmentReview(result) || result.windows.some(w=>w.startMs<workout.track!.startMs||w.endMs>end))
    throw new Error("Blocks must be inside the recording and must not overlap.");
  return result;
}

/** Build usable recorded-distance intervals. Cumulative device distances and
 * native quantity increments are separate sources; never add them together.
 * Do not bridge resets, unsupported gaps, or recording boundaries. */
export function distanceSpans(track: WorkoutTrack,sport:Sport,quality=analyzeTrackQuality(track,sport)): DistanceSpan[] {
  const indexed=track.points.map((p,i)=>({p,i}));
  const rejected=new Set<number>();
  for(const f of quality.flags) if(f.metric==="distance"&&f.level!=="gap"){
    if(f.code==="distance-overlap" && f.relatedIndex!==undefined) rejected.add(f.relatedIndex);
    rejected.add(f.pointIndex);
  }
  const boundaries=new Map<number,number>();
  for(let i=1;i<track.points.length;i++) if(track.points[i].segment!==track.points[i-1].segment)
    boundaries.set(track.points[i-1].segment,track.points[i].timeMs);
  const maxSpeed=TRACK_QUALITY_POLICY.gpsSpeedMps[sport];
  const spans:DistanceSpan[]=[];
  const add=(startMs:number,endMs:number,distanceM:number,segment:number)=>{
    if(endMs<=startMs||distanceM<0||distanceM/((endMs-startMs)/1000)>maxSpeed||
       endMs>(boundaries.get(segment)??Infinity)) return;
    spans.push({startMs,endMs,distanceM,segment});
  };
  const cumulative=indexed.filter(({p})=>p.distanceM!==undefined);
  if(cumulative.length>=2){
    const maxGap=Math.min(30,quality.metrics.distance.gapThresholdSec??30)*1000;
    for(let i=1;i<cumulative.length;i++){
      const a=cumulative[i-1],b=cumulative[i];
      if(a.p.segment!==b.p.segment||b.p.timeMs-a.p.timeMs>maxGap||rejected.has(b.i)) continue;
      add(a.p.timeMs,b.p.timeMs,b.p.distanceM!-a.p.distanceM!,b.p.segment);
    }
  }else{
    const deltas=indexed.filter(({p})=>p.distanceDeltaM!==undefined);
    let previousEnd=-1;
    for(const {p,i} of deltas){
      const end=p.sampleEndMs??p.timeMs;
      // Coarse whole-workout distance totals do not establish a distance series.
      if(!rejected.has(i)&&p.timeMs>=previousEnd&&end-p.timeMs<=30000) add(p.timeMs,end,p.distanceDeltaM!,p.segment);
      previousEnd=Math.max(previousEnd,end);
    }
  }
  return spans;
}
export interface SegmentMetrics {
  elapsedSec:number;
  measuredDistanceM?:number;
  distanceCoverage:number;
  recordedDistancePaceSecKm?:number;
  avgHeartRate?:number;
  heartRateSamples:number;
  excludedHrSamples:number;
  avgPowerWatts?:number;
  powerSamples:number;
}
type StreamKey="heartRate"|"watts";
/** Each independent sensor is summarized over observed timestamps; never treat
 * missing values as zero or interpolate across an unsampled gap. */
function sampleMean(track:WorkoutTrack,key:StreamKey,start:number,end:number,excluded:Set<number>){
  const byTime=new Map<number,number>();
  const conflicts=new Set<number>();
  let rejected=0;
  for(let i=0;i<track.points.length;i++){
    const p=track.points[i],v=p[key];
    if(p.timeMs<start||p.timeMs>=end||v===undefined||
       (p.sampleEndMs!==undefined&&p.sampleEndMs>end)) continue;
    if(excluded.has(i)){rejected++;continue;}
    const old=byTime.get(p.timeMs);
    if(old!==undefined&&old!==v) conflicts.add(p.timeMs);
    byTime.set(p.timeMs,v);
  }
  for(const time of conflicts){byTime.delete(time);rejected++;}
  const values=[...byTime.values()];
  return {count:values.length,rejected,...(values.length?{mean:values.reduce((a,b)=>a+b,0)/values.length}:{})};
}
export function summarizeSegment(track:WorkoutTrack,sport:Sport,window:Pick<SegmentWindow,"startMs"|"endMs">,
  quality:TrackQualityReport=analyzeTrackQuality(track,sport),spans=distanceSpans(track,sport,quality)):SegmentMetrics {
  const {startMs,endMs}=window, elapsedSec=(endMs-startMs)/1000;
  if(elapsedSec<=0||startMs<track.startMs||endMs>trackEnd(track)) throw new Error("Invalid segment window.");
  let distance=0,seconds=0;
  for(const s of spans){
    const overlap=Math.min(s.endMs,endMs)-Math.max(s.startMs,startMs);
    if(overlap<=0)continue;
    distance+=s.distanceM*overlap/(s.endMs-s.startMs);
    seconds+=overlap/1000;
  }
  const hrExcluded=new Set(quality.flags.filter(f=>f.metric==="heartRate"&&f.level!=="gap").map(f=>f.pointIndex));
  // Conflicting same-time readings invalidate both, not merely the second.
  for(const f of quality.flags)if(f.code==="hr-clock-conflict"&&f.relatedIndex!==undefined) hrExcluded.add(f.relatedIndex);
  const hr=sampleMean(track,"heartRate",startMs,endMs,hrExcluded);
  const power=sampleMean(track,"watts",startMs,endMs,new Set());
  return {elapsedSec,distanceCoverage:Math.min(1,seconds/elapsedSec),
    ...(seconds>0?{measuredDistanceM:distance}:{}),
    ...(distance>0&&seconds/elapsedSec>=.9?{recordedDistancePaceSecKm:seconds*1000/distance}:{}),
    ...(hr.mean===undefined?{}:{avgHeartRate:hr.mean}),heartRateSamples:hr.count,excludedHrSamples:hr.rejected,
    ...(power.mean===undefined?{}:{avgPowerWatts:power.mean}),powerSamples:power.count};
}
/** Modern HealthKit lap/segment events are explicit intervals. Older lap
 * markers define lap ends (Apple's documented legacy representation); only
 * an entirely zero-duration lap sequence may be interpreted this way.
 * Point markers and overlapping segments are never forced into a partition. */
export function recordedHealthWindows(track:WorkoutTrack){
  const events=track.events??[];
  const laps=events.filter(e=>e.kind==="lap");
  const legacy=laps.length>0&&laps.every(e=>e.startMs===e.endMs);
  const windows:({kind:"lap"|"segment"|"activity";startMs:number;endMs:number;distanceM?:number;durationSec?:number;avgHeartRate?:number;avgPowerWatts?:number;legacy?:boolean})[]=[];
  let previous=track.startMs;
  for(const e of events){
    if(e.kind!=="lap"&&e.kind!=="segment"&&e.kind!=="activity")continue;
    if(e.kind==="lap"&&legacy){
      if(e.startMs>previous)windows.push({kind:"lap",startMs:previous,endMs:e.startMs,...(e.distanceM===undefined?{}:{distanceM:e.distanceM}),legacy:true});
      previous=Math.max(previous,e.startMs);
    }else if(e.endMs>e.startMs)windows.push({...e,kind:e.kind});
  }
  return windows.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||a.kind.localeCompare(b.kind));
}
export function recordedLapWindows(track:WorkoutTrack){
  const end=trackEnd(track);
  return track.laps.flatMap((lap,i)=>{
    const endMs=track.laps[i+1]?.startMs??end;
    return endMs>lap.startMs&&endMs<=end?[{...lap,endMs,index:i}]:[];
  });
}
type Planned={role:SegmentRole;distanceM?:number;durationSec?:number;blockIndex:number};
function expandOrdered(p:WorkoutPrescription):Planned[]|undefined{
  if(p.layout!=="ordered"||p.coverage!=="complete")return;
  const result:Planned[]=[];
  for(let i=0;i<p.blocks.length;i++){
    const b=p.blocks[i],reps=b.repetitions??1;
    if(reps>1&&(!b.between||b.between.workTimeFraction))return;
    for(let r=0;r<reps;r++){
      result.push({role:b.role,distanceM:b.distanceM,durationSec:b.durationSec,blockIndex:i});
      if(r<reps-1&&b.between)result.push({role:"recovery",distanceM:b.between.distanceM,durationSec:b.between.durationSec,blockIndex:i});
      if(result.length>500)return;
    }
  }
  return result;
}
const closeDistance=(a:number,b:number)=>Math.abs(a-b)<=Math.max(5,b*.03);
function orderedCandidates(workout:Workout,p:WorkoutPrescription,spans:DistanceSpan[]):SegmentCandidate[]{
  const track=workout.track!, blocks=expandOrdered(p),end=trackEnd(track);
  if(!blocks?.length||end<=track.startMs)return [];
  // Ordered time is a candidate only when active time and elapsed time agree,
  // the recording has no segment break, and the source time covers the whole run.
  const elapsed=(end-track.startMs)/1000;
  const totalTime=blocks.reduce((s,b)=>s+(b.durationSec??0),0);
  if(track.points.length&&blocks.every(b=>b.durationSec!==undefined)&&track.points.every(x=>x.segment===track.points[0].segment)&&
      Math.abs(elapsed-workout.durationMin*60)<=2&&Math.abs(totalTime-elapsed)<=2){
    let cursor=track.startMs;
    return blocks.map((b,i)=>{
      const startMs=cursor;cursor=i===blocks.length-1?end:Math.min(end,Math.round(cursor+b.durationSec!*1000));
      return {startMs,endMs:cursor,role:b.role,blockIndex:b.blockIndex,method:"ordered-time" as const,reason:"Complete ordered time prescription; elapsed and active totals agree."};
    }).filter(w=>w.endMs>w.startMs);
  }
  if(!blocks.every(b=>b.distanceM!==undefined)||!spans.length||
     spans[0].startMs!==track.startMs||spans.at(-1)!.endMs!==end||
     spans.some((s,i)=>i>0&&(s.startMs!==spans[i-1].endMs||s.segment!==spans[i-1].segment)))return [];
  const recorded=spans.reduce((s,v)=>s+v.distanceM,0),planned=blocks.reduce((s,b)=>s+b.distanceM!,0);
  if(!closeDistance(recorded,planned)||recorded<=0||planned<=0)return [];
  const boundary=(distance:number)=>{
    if(distance<=0)return track.startMs;
    if(distance>=recorded)return end;
    let accumulated=0;
    for(const s of spans){
      if(s.distanceM>0&&accumulated+s.distanceM>=distance)
        return Math.round(s.startMs+(s.endMs-s.startMs)*(distance-accumulated)/s.distanceM);
      accumulated+=s.distanceM;
    }
    return end;
  };
  // Use original prescribed distances; do not stretch each block to fit an
  // incomplete recording. Any small total difference stays in the final block.
  let d=0,cursor=track.startMs;
  return blocks.map((b,i)=>{
    const startMs=cursor;d+=b.distanceM!;cursor=i===blocks.length-1?end:boundary(d);
    return {startMs,endMs:cursor,role:b.role,blockIndex:b.blockIndex,method:"ordered-distance" as const,reason:"Complete ordered distance prescription; boundaries estimated inside recorded distance intervals."};
  }).filter(w=>w.endMs>w.startMs);
}
/** For a partial source prescription, suggest recorded lap windows only.
 * Fastest lap groups are evidence for review, not a threshold/effort finding.
 * Never assume a 4/8/4 arrangement or turn the rest of the run into warmup. */
function lapCandidates(track:WorkoutTrack,block:WorkoutBlock,index:number):SegmentCandidate[]{
  const laps=recordedLapWindows(track),target=block.distanceM;
  if(block.role!=="quality"||target===undefined||!laps.length)return [];
  const reps=block.repetitions??1;
  const make=(a:number,b:number,reason:string):SegmentCandidate=>({startMs:laps[a].startMs,endMs:laps[b].endMs,role:"quality",method:"recorded-laps",reason,blockIndex:index});
  if(reps>1){
    const matches=laps.map((l,i)=>({l,i})).filter(({l})=>l.distanceM!==undefined&&closeDistance(l.distanceM,target));
    // A full set of matching recorded lap distances with a gap between reps.
    // Unknown or competing lap patterns are left for the athlete to mark.
    if(matches.length!==reps||matches.some((m,i)=>i>0&&m.i<=matches[i-1].i+1))return [];
    return matches.map(({i})=>make(i,i,"Recorded lap distance matches a prescribed repetition; review the effort and recovery."));
  }
  if(laps.some(l=>l.distanceM===undefined||l.durationSec===undefined))return [];
  const candidates:{a:number;b:number;pace:number;distance:number}[]=[];
  for(let a=0;a<laps.length;a++){
    let distance=0,duration=0;
    for(let b=a;b<laps.length;b++){
      distance+=laps[b].distanceM!;duration+=laps[b].durationSec!;
      if(closeDistance(distance,target)&&distance>0)candidates.push({a,b,pace:duration*1000/distance,distance});
      if(distance>target+Math.max(5,target*.03))break;
    }
  }
  const totalDistance=laps.reduce((s,l)=>s+l.distanceM!,0),totalTime=laps.reduce((s,l)=>s+l.durationSec!,0);
  const ranked=candidates.filter(c=>{
    const outsideDistance=totalDistance-c.distance;
    const outsideTime=totalTime-c.pace*c.distance/1000;
    return outsideDistance>0&&outsideTime>0&&c.pace<.95*(outsideTime*1000/outsideDistance);
  }).sort((a,b)=>a.pace-b.pace||a.a-b.a);
  // Return alternatives, not an automatic assignment. Overlapping candidates
  // cannot both be accepted by the reviewed-window validator.
  return ranked.slice(0,3).map(c=>make(c.a,c.b,"Recorded lap-group distance matches the quality block and its active pace is faster than the other laps. Terrain and effort still need review."));
}
export function proposeSegments(workout:Workout,p?:WorkoutPrescription):SegmentCandidate[]{
  if(!workout.track||!p||!validWorkoutTrack(workout.track))return [];
  if(p.layout==="ordered"&&p.coverage==="complete")
    return orderedCandidates(workout,p,distanceSpans(workout.track,workout.sport));
  if(p.layout==="within-session")
    return p.blocks.flatMap((b,i)=>lapCandidates(workout.track!,b,i)).slice(0,500);
  return [];
}
