import type { AppState, Sport, Workout } from "../types";
import type { TrackPoint, WorkoutTrack } from "./tracks";
import { validWorkoutTrack } from "./tracks";
import { analyzeTrackQuality, gpsDistanceM, TRACK_QUALITY_POLICY } from "./trackQuality";
import { distanceSpans, summarizeSegment } from "./segmentation";
import type { SegmentMetrics } from "./segmentation";

/** Local geometric matching, not a physiological model. No route coordinates
 * are sent to a mapping service. A match is a candidate, not proof of identical conditions. */
export const ROUTE_POLICY = Object.freeze({version:1, spacingM:50, toleranceM:35, minSharedM:500, maxGapSec:30, maxEdgeM:150, maxAnchors:12000, maxPairChecks:300000, maxHistory:30});
const P=ROUTE_POLICY;
type Anchor={latitude:number;longitude:number;timeMs:number;chain:number;distanceM:number;xyz:[number,number,number]};
type Route={anchors:Anchor[];coveredM:number;limited:boolean};
export interface RouteRange {startMs:number;endMs:number;distanceM:number}
export interface SharedRoute {
  current:RouteRange;previous:RouteRange;
  meanSeparationM:number;maxSeparationM:number;ambiguous:boolean;
}
export interface RoutePairResult {match?:SharedRoute;limited:boolean}
const radians=(n:number)=>n*Math.PI/180;
function xyz(lat:number,lon:number):[number,number,number]{
  const a=radians(lat),b=radians(lon),r=6371000;
  return [r*Math.cos(a)*Math.cos(b),r*Math.cos(a)*Math.sin(b),r*Math.sin(a)];
}
const cell=(v:number)=>Math.floor(v/P.toleranceM);
const cellKey=(x:number,y:number,z:number)=>x+","+y+","+z;
const coordinate=(p:TrackPoint)=>p.latitude!==undefined&&p.longitude!==undefined;
const lonBetween=(a:number,b:number,f:number)=>((a+(((b-a+540)%360)-180)*f+540)%360)-180;

export function routeAnchors(track:WorkoutTrack,sport:Sport):Route{
  if(!validWorkoutTrack(track))return {anchors:[],coveredM:0,limited:false};
  const q=analyzeTrackQuality(track,sport);
  const excluded=new Set(q.flags.filter(f=>f.metric==="gps"&&f.level!=="gap").map(f=>f.pointIndex));
  for(const f of q.flags)if(f.code==="gps-clock-conflict"&&f.relatedIndex!==undefined)excluded.add(f.relatedIndex);
  const anchors:Anchor[]=[];
  let chain=-1,coveredM=0,cumulative=0,next=P.spacingM,previous:TrackPoint|undefined;
  const push=(lat:number,lon:number,timeMs:number,distanceM:number)=>{
    if(anchors.length>=P.maxAnchors)return false;
    anchors.push({latitude:lat,longitude:lon,timeMs:Math.round(timeMs),chain,distanceM,xyz:xyz(lat,lon)});
    return true;
  };
  for(let i=0;i<track.points.length;i++){
    const point=track.points[i];
    if(!coordinate(point))continue; // independent HealthKit sensor streams
    if(excluded.has(i)||(point.horizontalAccuracyM??0)>TRACK_QUALITY_POLICY.gpsAccuracyM){previous=undefined;continue;}
    const lat=point.latitude!,lon=point.longitude!;
    if(previous){
      const dt=(point.timeMs-previous.timeMs)/1000;
      const distance=gpsDistanceM(previous,point)!;
      if(dt===0&&distance<.5)continue;
      if(point.segment===previous.segment&&dt>0&&dt<=P.maxGapSec&&distance<=P.maxEdgeM&&distance/dt<=TRACK_QUALITY_POLICY.gpsSpeedMps[sport]){
        coveredM+=distance;
        // Stationary samples extend elapsed time between anchors, not distance.
        while(distance>0&&next<=cumulative+distance+1e-8){
          const f=Math.max(0,Math.min(1,(next-cumulative)/distance));
          if(!push(previous.latitude!+(lat-previous.latitude!)*f,lonBetween(previous.longitude!,lon,f),previous.timeMs+(point.timeMs-previous.timeMs)*f,next))
            return {anchors:[],coveredM,limited:true};
          next+=P.spacingM;
        }
        cumulative+=distance;previous=point;continue;
      }
    }
    chain++;cumulative=0;next=P.spacingM;
    if(!push(lat,lon,point.timeMs,0))return {anchors:[],coveredM,limited:true};
    previous=point;
  }
  return {anchors,coveredM,limited:false};
}
type MatchRun={a0:number;b0:number;a1:number;b1:number;count:number;sum:number;max:number};
const sharedLength=(r:MatchRun)=>(r.count-1)*P.spacingM;
const overlap=(a0:number,a1:number,b0:number,b1:number)=>Math.max(0,Math.min(a1,b1)-Math.max(a0,b0));
const rank=(a:MatchRun,b:MatchRun)=>b.count-a.count||a.sum/a.count-b.sum/b.count||a.a0-b.a0||a.b0-b.b0;
/** Match consecutive 50m anchors in the SAME order and uninterrupted chain.
 * Nearby crossing points or reversed segments cannot yield a 500m run.
 * A spatial grid bounds comparisons; repeated loop alternatives are disclosed. */
export function matchRoutes(current:Route,previous:Route):RoutePairResult{
  if(current.limited||previous.limited)return {limited:true};
  const a=current.anchors,b=previous.anchors;
  if(a.length<2||b.length<2)return {limited:false};
  const grid=new Map<string,number[]>();
  for(let j=0;j<b.length;j++){
    const key=cellKey(...b[j].xyz.map(cell) as [number,number,number]);
    const list=grid.get(key)??[];list.push(j);grid.set(key,list);
  }
  let active=new Map<number,MatchRun>(),checks=0;
  const alternatives:MatchRun[]=[];
  const retain=(r:MatchRun)=>{
    if(sharedLength(r)<P.minSharedM)return;
    // Store the longest representatives of distinct alignments, not thousands
    // of overlapping prefixes. A shifted repeat of a loop is a distinct offset.
    const i=alternatives.findIndex(v=>a[v.a0].chain===a[r.a0].chain&&b[v.b0].chain===b[r.b0].chain&&v.b0-v.a0===r.b0-r.a0);
    if(i>=0){if(rank(r,alternatives[i])<0)alternatives[i]=r;}
    else alternatives.push(r);
    alternatives.sort(rank);if(alternatives.length>64)alternatives.pop();
  };
  for(let i=0;i<a.length;i++){
    const p=a[i], [x,y,z]=p.xyz.map(cell);
    const next=new Map<number,MatchRun>(),extended=new Set<number>();
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
      for(const j of grid.get(cellKey(x+dx,y+dy,z+dz))??[]){
        if(++checks>P.maxPairChecks)return {limited:true};
        const q=b[j],separation=gpsDistanceM(p,q)!;
        if(separation>P.toleranceM)continue;
        const prior=active.get(j-1);
        const contiguous=prior&&i>0&&j>0&&a[i-1].chain===p.chain&&b[j-1].chain===q.chain;
        if(contiguous){
          extended.add(j-1);
          next.set(j,{...prior,a1:i,b1:j,count:prior.count+1,sum:prior.sum+separation,max:Math.max(prior.max,separation)});
        }else next.set(j,{a0:i,b0:j,a1:i,b1:j,count:1,sum:separation,max:separation});
      }
    }
    for(const [j,r] of active)if(!extended.has(j))retain(r);
    active=next;
  }
  for(const r of active.values())retain(r);
  const r=alternatives[0];
  if(!r)return {limited:false};
  const ambiguous=alternatives.some(v=>v!==r&&v.count>=r.count*.9&&(
    (overlap(v.a0,v.a1,r.a0,r.a1)>=(r.count-1)*.5&&Math.abs(v.b0-r.b0)*P.spacingM>=150)||
    (overlap(v.b0,v.b1,r.b0,r.b1)>=(r.count-1)*.5&&Math.abs(v.a0-r.a0)*P.spacingM>=150)));
  const range=(points:Anchor[],i:number,j:number):RouteRange=>({startMs:points[i].timeMs,endMs:points[j].timeMs,distanceM:(j-i)*P.spacingM});
  return {limited:false,match:{current:range(a,r.a0,r.a1),previous:range(b,r.b0,r.b1),meanSeparationM:r.sum/r.count,maxSeparationM:r.max,ambiguous}};
}
export type ContextStatus="same"|"different"|"unknown";
export interface ContextComparison {field:string;status:ContextStatus;current?:string;previous?:string}
const clean=(v:string|undefined)=>v?.trim()||undefined;
function contextField(field:string,a:string|undefined,b:string|undefined):ContextComparison{
  a=clean(a);b=clean(b);
  return {field,current:a,previous:b,status:!a||!b?"unknown":a.toLowerCase()===b.toLowerCase()?"same":"different"};
}
export function compareWorkoutContext(state:AppState,a:Workout,b:Workout):ContextComparison[]{
  const x=state.insights?.perWorkout[a.id],y=state.insights?.perWorkout[b.id];
  return [contextField("Recorded intention",a.intent==="unspecified"?undefined:a.intent,b.intent==="unspecified"?undefined:b.intent),
    contextField("Recording source",a.sourceName,b.sourceName),
    contextField("HR series source",a.track?.seriesSources?.heartRate,b.track?.seriesSources?.heartRate),
    contextField("Route label",x?.route,y?.route),contextField("Environment",x?.environment,y?.environment),
    contextField("Conditions",x?.conditions,y?.conditions),contextField("Equipment",x?.equipment,y?.equipment),
    contextField("Reported wind",a.feedback?.wind,b.feedback?.wind),
    contextField("Reported terrain impact",a.feedback?.terrain,b.feedback?.terrain),
    contextField("Reported weather",a.feedback?.weather?.slice().sort().join(", "),b.feedback?.weather?.slice().sort().join(", ")),
    contextField("Trainer",a.sport==="bike"?x?.trainer:undefined,b.sport==="bike"?y?.trainer:undefined)].filter(c=>c.field!=="Trainer"||a.sport==="bike");
}
const earlier=(a:Workout,b:Workout)=>{
  if(a.date!==b.date)return a.date<b.date;
  return !!a.startDate&&!!b.startDate&&Date.parse(a.startDate)<Date.parse(b.startDate)-Math.max(120000,a.durationMin*60000);
};
function possibleDuplicate(a:Workout,b:Workout){
  return a.id===b.id || (!!a.startDate&&!!b.startDate&&Math.abs(Date.parse(a.startDate)-Date.parse(b.startDate))<=120000);
}
export function historyCandidates(state:AppState,current:Workout){
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  if(excluded.has(current.id))return [];
  const seen=new Set<string>();
  return state.workouts.filter(w=>{
    if(seen.has(w.id))return false;seen.add(w.id);
    return w.sport===current.sport&&!excluded.has(w.id)&&!possibleDuplicate(w,current)&&earlier(w,current);
  });
}
/** Similarity uses training context and volume, NOT the observed pace or HR
 * outcome. Missing metadata cannot count as matching evidence. */
export function similarWorkouts(state:AppState,current:Workout,limit=5){
  return historyCandidates(state,current).map(workout=>{
    const context=compareWorkoutContext(state,current,workout);
    const same=context.filter(c=>c.status==="same").length,different=context.filter(c=>c.status==="different").length;
    const durationRatio=Math.min(current.durationMin,workout.durationMin)/Math.max(current.durationMin,workout.durationMin);
    const distanceRatio=current.distanceKm&&workout.distanceKm?Math.min(current.distanceKm,workout.distanceKm)/Math.max(current.distanceKm,workout.distanceKm):undefined;
    const score=same*2-different*2+durationRatio*2+(distanceRatio??0)*3;
    return {workout,context,same,different,durationRatio,distanceRatio,score};
  }).filter(c=>c.durationRatio>=.65&&(c.distanceRatio===undefined||c.distanceRatio>=.65))
    .sort((a,b)=>b.score-a.score||b.workout.date.localeCompare(a.workout.date)||a.workout.id.localeCompare(b.workout.id)).slice(0,limit);
}
export interface RouteMatchSummary {
  workout:Workout;route:SharedRoute;currentMetrics:SegmentMetrics;previousMetrics:SegmentMetrics;
  context:ContextComparison[];
}
export function compareHistoricalRoutes(state:AppState,current:Workout){
  const eligible=historyCandidates(state,current).filter(w=>w.track?.points.some(coordinate)).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  const selected=eligible.slice(0,P.maxHistory);
  const result:RouteMatchSummary[]=[];
  if(!current.track)return {matches:result,eligible:eligible.length,scanned:0,limited:0};
  const route=routeAnchors(current.track,current.sport);
  if(route.limited)return {matches:result,eligible:eligible.length,scanned:0,limited:selected.length||1};
  const quality=analyzeTrackQuality(current.track,current.sport),spans=distanceSpans(current.track,current.sport,quality);
  let limited=0;
  for(const workout of selected){
    const track=workout.track!,pair=matchRoutes(route,routeAnchors(track,workout.sport));
    if(pair.limited){limited++;continue;}
    if(!pair.match)continue;
    const previousQuality=analyzeTrackQuality(track,workout.sport);
    result.push({workout,route:pair.match,
      currentMetrics:summarizeSegment(current.track,current.sport,pair.match.current,quality,spans),
      previousMetrics:summarizeSegment(track,workout.sport,pair.match.previous,previousQuality),
      context:compareWorkoutContext(state,current,workout)});
  }
  return {matches:result.sort((a,b)=>b.route.current.distanceM-a.route.current.distanceM||Number(a.route.ambiguous)-Number(b.route.ambiguous)||a.route.meanSeparationM-b.route.meanSeparationM||b.workout.date.localeCompare(a.workout.date)),eligible:eligible.length,scanned:selected.length,limited};
}
