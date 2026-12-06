import type {AppState,ScheduledSession,Workout} from "../types";
import {effectivePrescription} from "../features/insights/model";
import {validateWorkoutFeedback} from "./feedback";
import {validWorkoutTrack} from "./tracks";
import {analyzeTrackQuality} from "./trackQuality";
import {routeAnchors,matchRoutes,compareWorkoutContext,ROUTE_POLICY} from "./routeComparison";
import type {RouteRange} from "./routeComparison";
import {reportSensorTrack,sensorWindow} from "./workoutReport";
import {distanceSpans,reviewedWindows,trackEnd} from "./segmentation";
import {terrainAnalysis,summarizeTerrain} from "./terrain";

/** Descriptive longitudinal monitoring. None of these engineering conventions
 * defines a physiological zone, predicts a race, or establishes a fitness gain. */
export const FITNESS_POLICY=Object.freeze({
  version:1,maxActivities:60,minHrSupport:.90,minBandOccupancy:.80,
  maxMeanAlignmentM:20,summaryDistanceTolerance:.05,minDaysPerPeriod:3,
  minTrendSpanDays:14,maxPeriodHrDifference:2,maxDaysPerPeriod:6,
  minDurabilityMinutes:40,minDurabilityTerrainCoverage:.80,maxTerrainShareDifference:.15,
});
const P=FITNESS_POLICY,DAY=86400000;
const median=(values:number[])=>{
  const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return a.length%2?a[i]:(a[i-1]+a[i])/2;
};
const feedback=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;
const startClock=(w:Workout)=>w.track?.startMs??(w.startDate?Date.parse(w.startDate):undefined);
const dateMs=(date:string)=>Date.parse(date+"T00:00:00Z");
const dateAt=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const label=(s?:string)=>s?.trim().toLowerCase()||undefined;
const finiteHr=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=20&&n<=250;
type Mode="route"|"summary";
export interface FitnessOptions {
  referenceId:string;asOf:string;weeks:4|8|12;mode:Mode;
  hrCenter:number;hrTolerance:number;offsetKm:number;lengthKm:number;
}
export interface Eligibility {workout:Workout;eligible:boolean;reason:string}
type PlanEvidence=Map<string,{purpose?:string;hasQuality:boolean;outcome:string;invalid:boolean}>;
function planEvidence(state:AppState,schedule:ScheduledSession[]):PlanEvidence{
  const byId=new Map(schedule.map(s=>[s.id,s]));
  const map:PlanEvidence=new Map();
  for(const match of state.insights?.matches??[]){
    const session=byId.get(match.sessionId);
    const p=session?effectivePrescription(state,session)?.prescription:undefined;
    map.set(match.workoutId,{purpose:p?.purpose,hasQuality:p?.blocks.some(b=>b.role==="quality")??false,outcome:match.outcome,invalid:!session||session.sport!=="run"||session.status==="skipped"||session.progression==="skills"});
  }
  return map;
}
const easyPurposes=new Set(["easy","recovery","aerobic","medium-long","long"]);
function eligibility(w:Workout,plans:PlanEvidence,excluded:Set<string>):Eligibility{
  const fail=(reason:string):Eligibility=>({workout:w,eligible:false,reason});
  if(w.sport!=="run")return fail("Not a running activity");
  if(excluded.has(w.id))return fail("Excluded from analysis");
  const f=feedback(w),p=plans.get(w.id);
  if(f?.hrSensor==="suspect"||f?.gpsSensor==="suspect")return fail("HR or GPS reported unreliable");
  if(f?.execution==="stopped-early"||f?.execution==="modified")return fail("Modified or incomplete session");
  if(p&&(p.invalid||p.outcome!=="full"||(f?.execution==="unplanned")))return fail("Plan link needs review or is not a full run");
  if(w.intent==="hard"||w.intent==="moderate"||p?.hasQuality||reviewedWindows(w).some(b=>b.role==="quality")||
     (p?.purpose&&!easyPurposes.has(p.purpose)))return fail("Quality or non-easy intent");
  if(w.intent!=="easy"&&!(p?.purpose&&easyPurposes.has(p.purpose)))return fail("Easy/aerobic intent not recorded");
  return {workout:w,eligible:true,reason:w.intent==="easy"?"Recorded easy intent":"Accepted aerobic source prescription"};
}
export function fitnessReferences(state:AppState,schedule:ScheduledSession[],asOf:string){
  const plans=planEvidence(state,schedule),excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  return state.workouts.filter(w=>w.sport==="run"&&w.date<=asOf&&w.date>=dateAt(dateMs(asOf)-83*DAY))
    .map(w=>eligibility(w,plans,excluded)).filter(x=>x.eligible)
    .map(({workout:w,reason})=>({id:w.id,date:w.date,source:w.sourceName,distanceKm:w.distanceKm,avgHeartRate:finiteHr(w.avgHeartRate)?w.avgHeartRate:undefined,
      route:!!w.track?.points.some(p=>p.latitude!==undefined)&&!!w.track?.points.some(p=>p.heartRate!==undefined),routeLabel:state.insights?.perWorkout[w.id]?.route,reason}))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
function validateOptions(o:FitnessOptions){
  if(![4,8,12].includes(o.weeks)||!["route","summary"].includes(o.mode)||
     !Number.isFinite(dateMs(o.asOf))||dateAt(dateMs(o.asOf))!==o.asOf||
     !Number.isInteger(o.hrCenter)||!Number.isInteger(o.hrTolerance)||o.hrTolerance<2||o.hrTolerance>10||
     o.hrCenter-o.hrTolerance<20||o.hrCenter+o.hrTolerance>250||
     !Number.isFinite(o.offsetKm)||o.offsetKm<0||o.offsetKm>100||Math.abs(Math.round(o.offsetKm*20)-o.offsetKm*20)>1e-6||
     ![1,2,3,5].includes(o.lengthKm))throw new Error("Review the date range, heart-rate band and route section.");
}
type Route=ReturnType<typeof routeAnchors>;
/** Select a fixed section in the first continuous GPS chain with enough
 * distance. Geometry, not the fastest/lowest-HR sample, selects the section. */
export function referenceRoute(route:Route,offsetM:number,lengthM:number):{route:Route;range:RouteRange}|undefined{
  if(route.limited)return;
  const candidates=route.anchors.filter(p=>p.distanceM>=offsetM&&p.distanceM<=offsetM+lengthM);
  for(let i=0;i<candidates.length;){
    const chain=candidates[i].chain,begin=i;
    while(i<candidates.length&&candidates[i].chain===chain)i++;
    const anchors=candidates.slice(begin,i);
    if(anchors.length===lengthM/ROUTE_POLICY.spacingM+1&&anchors[0].distanceM===offsetM&&anchors.at(-1)!.distanceM===offsetM+lengthM)
      return {route:{anchors,coveredM:lengthM,limited:false},range:{startMs:anchors[0].timeMs,endMs:anchors.at(-1)!.timeMs,distanceM:lengthM}};
  }
}
export type FitnessPointStatus="included"|"context-limited"|"outside-band"|"insufficient-hr"|"ambiguous-route";
export interface FitnessPoint {
  workoutId:string;date:string;source:string;paceSecKm:number;meanHr?:number;
  distanceM:number;elapsedSec:number;hrCoverage?:number;inBandFraction?:number;
  status:FitnessPointStatus;notes:string[];unknownContext:string[];
  startMs?:number;endMs?:number;alignmentM?:number;
}
export interface FitnessTrend {
  status:"available"|"insufficient"|"hr-mismatch";
  reason:string;days:number;
  earlier?:{start:string;end:string;days:number;paceSecKm:number;meanHr:number};
  recent?:{start:string;end:string;days:number;paceSecKm:number;meanHr:number};
  deltaSecKm?:number;deltaPct?:number;unknownContextDays:number;
}
export interface DurabilityResult {
  status:"available"|"unavailable";reason:string;
  first?:{paceSecKm:number;meanHr:number;support:number;speedHr:number};
  second?:{paceSecKm:number;meanHr:number;support:number;speedHr:number};
  ratioChangePct?:number;
}
export interface FitnessResult {
  version:1;mode:Mode;referenceId:string;referenceDate:string;rangeStart:string;rangeEnd:string;
  hrMin:number;hrMax:number;referenceSection?:RouteRange;referenceTrackStartMs?:number;
  routeLabel?:string;points:FitnessPoint[];trend:FitnessTrend;durability:DurabilityResult;
  totalRuns:number;easyRuns:number;scanned:number;omittedByLimit:number;reasons:Record<string,number>;notice?:string;
}
function context(state:AppState,reference:Workout,w:Workout,mode:Mode){
  const all=compareWorkoutContext(state,reference,w);
  const fields=new Set(["Recorded intention","Recording source","HR series source","Environment","Conditions","Equipment","Reported wind","Reported weather"]);
  const chosen=all.filter(x=>fields.has(x.field)&&(mode==="route"||x.field!=="HR series source"));
  const notes=chosen.filter(x=>x.status==="different").map(x=>"Different "+x.field.toLowerCase());
  const unknownContext=chosen.filter(x=>x.status==="unknown").map(x=>x.field);
  if(mode==="route"&&reference.track?.format!==w.track?.format)notes.push("Different track format");
  if(feedback(w)?.stops==="occurred"||feedback(reference)?.stops==="occurred"){
    if(mode==="summary")notes.push("Interruptions reported for at least one workout");
    else unknownContext.push("Interruptions reported somewhere in workout; location not known");
  }else if(feedback(w)?.stops===undefined||feedback(reference)?.stops===undefined)unknownContext.push("Interruptions");
  if(!label(w.sourceName)||!label(reference.sourceName))notes.push("Recording source is unknown");
  return {notes,unknownContext};
}
/** Aggregate by independent calendar day, then compare equally sized early and
 * recent groups of daily medians. Require similar period HR; no extrapolation. */
export function fitnessTrend(points:FitnessPoint[]):FitnessTrend{
  const days=new Map<string,FitnessPoint[]>();
  for(const p of points)if(p.status==="included"&&p.meanHr!==undefined&&Number.isFinite(p.paceSecKm)){
    const list=days.get(p.date)??[];list.push(p);days.set(p.date,list);
  }
  const daily=[...days.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,items])=>({date,pace:median(items.map(x=>x.paceSecKm)),hr:median(items.map(x=>x.meanHr!)),unknown:items.some(x=>x.unknownContext.length>0)}));
  const unknownContextDays=daily.filter(x=>x.unknown).length;
  const base={days:daily.length,unknownContextDays};
  const n=Math.min(P.maxDaysPerPeriod,Math.floor(daily.length/2));
  if(n<P.minDaysPerPeriod||dateMs(daily.at(-1)?.date??"")-dateMs(daily[0]?.date??"")<P.minTrendSpanDays*DAY)
    return {...base,status:"insufficient",reason:"Need at least six included days spanning at least 14 days, with comparable section and HR data."};
  const group=(a:typeof daily)=>({start:a[0].date,end:a.at(-1)!.date,days:a.length,paceSecKm:median(a.map(x=>x.pace)),meanHr:median(a.map(x=>x.hr))});
  const earlier=group(daily.slice(0,n)),recent=group(daily.slice(-n));
  if(Math.abs(recent.meanHr-earlier.meanHr)>P.maxPeriodHrDifference)
    return {...base,status:"hr-mismatch",reason:"Earlier and recent median HR differ by more than 2 bpm; pace change at the same HR is withheld.",earlier,recent};
  const deltaSecKm=recent.paceSecKm-earlier.paceSecKm;
  return {...base,status:"available",reason:"Descriptive change between equal-sized groups of daily median pace at similar recorded HR. Conditions may still differ.",earlier,recent,deltaSecKm,deltaPct:deltaSecKm/earlier.paceSecKm*100};
}
function likelyDuplicate(a:Workout,b:Workout){
  const x=startClock(a),y=startClock(b);
  if(x!==undefined&&y!==undefined&&Number.isFinite(x)&&Number.isFinite(y))return Math.abs(x-y)<=120000;
  return a.date===b.date&&a.distanceKm!==undefined&&b.distanceKm!==undefined&&
    Math.abs(a.distanceKm-b.distanceKm)<=Math.max(.1,Math.min(a.distanceKm,b.distanceKm)*.03)&&
    Math.abs(a.durationMin-b.durationMin)<=Math.max(2,Math.min(a.durationMin,b.durationMin)*.05);
}
/** A separate within-run speed/HR ratio comparison, only when there is enough
 * continuous easy running, support and similar terrain. No universal 5% target.
 * Explicit sample intervals and bounded point holds are inherited from reports. */
export function aerobicDurability(w:Workout):DurabilityResult{
  const unavailable=(reason:string):DurabilityResult=>({status:"unavailable",reason});
  const track=w.track,f=feedback(w);
  if(w.sport!=="run")return unavailable("Within-run ratio analysis requires a running activity.");
  if(!validWorkoutTrack(track))return unavailable("A raw recording is needed for the within-run comparison.");
  if(f?.hrSensor==="suspect"||f?.gpsSensor==="suspect"||f?.stops==="occurred")return unavailable("Reported unreliable sensors or interruptions prevent a continuous effort comparison.");
  if(w.durationMin<P.minDurabilityMinutes)return unavailable("Use an easy run of at least 40 recorded minutes.");
  const q=analyzeTrackQuality(track,w.sport),spans=distanceSpans(track,w.sport,q),end=trackEnd(track),start=track.startMs;
  if(end-start<P.minDurabilityMinutes*60000||!spans.length||spans[0].startMs!==start||spans.at(-1)!.endMs!==end||
     spans.some((s,i)=>i>0&&(s.startMs!==spans[i-1].endMs||s.segment!==spans[i-1].segment))||
     Math.abs((end-start)/60000-w.durationMin)>Math.max(1,w.durationMin*.02))return unavailable("A single continuous recorded-distance interval with matching timer duration is required; gaps and pauses are not bridged.");
  const middle=Math.round((start+end)/2),hr=reportSensorTrack(track,"heartRate",q),terrain=terrainAnalysis(track,w.sport,q);
  const half=(a:number,b:number)=>{
    const distance=spans.reduce((sum,s)=>sum+s.distanceM*Math.max(0,Math.min(b,s.endMs)-Math.max(a,s.startMs))/(s.endMs-s.startMs),0);
    const sensor=sensorWindow(hr,a,b);
    // Compute distance over exactly the same supported HR intervals. This
    // prevents missing HR during faster/slower sections from biasing speed/HR.
    let metres=0,time=0,hrSum=0,i=0,j=0;
    while(i<spans.length&&j<hr.spans.length){
      const d=spans[i],h=hr.spans[j],dt=Math.min(b,d.endMs,h.endMs)-Math.max(a,d.startMs,h.startMs);
      if(dt>0){metres+=d.distanceM*dt/(d.endMs-d.startMs);time+=dt;hrSum+=dt*h.value;}
      if(d.endMs<h.endMs)i++;else j++;
    }
    const t=summarizeTerrain(terrain,{startMs:a,endMs:b});
    const support=time/(b-a),meanHr=time>0?hrSum/time:undefined;
    const usable=sensor.coverage>=P.minHrSupport&&support>=P.minHrSupport&&meanHr!==undefined&&meanHr>0&&metres>0&&distance>0&&
      t.coveredDistanceM/distance>=P.minDurabilityTerrainCoverage&&t.coveredDistanceM>0;
    return {usable,paceSecKm:metres>0?time/metres:0,meanHr:meanHr??0,support,
      speedHr:time>0&&meanHr?metres/(time/1000)/meanHr:0,
      shares:t.byDirection.map(d=>t.coveredDistanceM?d.distanceM/t.coveredDistanceM:0)};
  };
  const a=half(start,middle),b=half(middle,end);
  if(!a.usable||!b.usable)return unavailable("Both halves need at least 90% joint HR/distance time support and 80% terrain coverage.");
  if(a.shares.some((s,i)=>Math.abs(s-b.shares[i])>P.maxTerrainShareDifference))return unavailable("The halves have different uphill/level/downhill distributions; raw speed/HR drift would be misleading.");
  if(!a.speedHr||!b.speedHr)return unavailable("Supported speed/HR ratio is unavailable.");
  const result=(x:typeof a)=>({paceSecKm:x.paceSecKm,meanHr:x.meanHr,support:x.support,speedHr:x.speedHr});
  return {status:"available",reason:"Equal elapsed halves of the reference run, using jointly supported speed and HR and similar recorded terrain distributions. Warm-up, conditions, fueling and sensor effects can still explain a change.",first:result(a),second:result(b),ratioChangePct:(b.speedHr/a.speedHr-1)*100};
}

export function buildFitnessProgress(state:AppState,schedule:ScheduledSession[],options:FitnessOptions):FitnessResult{
  validateOptions(options);
  const reference=state.workouts.find(w=>w.id===options.referenceId);
  if(!reference)throw new Error("Choose an available reference run.");
  const plans=planEvidence(state,schedule),excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  if(!eligibility(reference,plans,excluded).eligible||reference.date>options.asOf)throw new Error("The reference must be an included easy/aerobic run.");
  const rangeStart=dateAt(dateMs(options.asOf)-(options.weeks*7-1)*DAY),min=options.hrCenter-options.hrTolerance,max=options.hrCenter+options.hrTolerance;
  const reasons:Record<string,number>={},add=(r:string)=>{reasons[r]=(reasons[r]??0)+1;};
  const all=state.workouts.filter(w=>w.sport==="run"&&w.date>=rangeStart&&w.date<=options.asOf);
  const easy=all.map(w=>eligibility(w,plans,excluded)).filter(e=>{if(!e.eligible)add(e.reason);return e.eligible;}).map(e=>e.workout);
  // Do not silently compare summary HR to raw interval HR. Reference itself
  // determines the route geometry or named-route context, not its performance.
  const refLabel=label(state.insights?.perWorkout[reference.id]?.route);
  const result:FitnessResult={version:P.version,mode:options.mode,referenceId:reference.id,referenceDate:reference.date,rangeStart,rangeEnd:options.asOf,hrMin:min,hrMax:max,
    points:[],trend:fitnessTrend([]),durability:aerobicDurability(reference),totalRuns:all.length,easyRuns:easy.length,scanned:0,omittedByLimit:0,reasons};
  let section:ReturnType<typeof referenceRoute>;
  if(options.mode==="route"){
    if(!validWorkoutTrack(reference.track)){result.notice="The reference has no usable raw recording. Import a track or choose summary comparison.";return result;}
    section=referenceRoute(routeAnchors(reference.track,"run"),Math.round(options.offsetKm*1000),options.lengthKm*1000);
    if(!section){result.notice="The requested distance is not available in one continuous GPS chain of the reference. Shorten or move the section, or choose another run.";return result;}
    result.referenceSection=section.range;result.referenceTrackStartMs=reference.track.startMs;
  }else{
    if(!refLabel||!reference.distanceKm||!finiteHr(reference.avgHeartRate)){result.notice="Summary comparison needs a reference with a recorded route label, distance and average HR. Add the route in workout details or choose another reference.";return result;}
    result.routeLabel=state.insights?.perWorkout[reference.id]?.route;
  }
  // Prefer the reference's recording source and latest dates when limiting
  // scans. Deduplicate potential duplicate recordings, not distinct dates.
  const sorted=easy.slice().sort((a,b)=>Number(b.id===reference.id)-Number(a.id===reference.id)||Number(label(b.sourceName)===label(reference.sourceName))-Number(label(a.sourceName)===label(reference.sourceName))||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  const selected:Workout[]=[];
  for(const w of sorted){
    if(selected.length>=P.maxActivities){result.omittedByLimit++;continue;}
    if(selected.some(x=>x.id===w.id||likelyDuplicate(x,w))){add("Possible duplicate recording");continue;}
    if(options.mode==="route"&&(!validWorkoutTrack(w.track)||!w.track.points.some(p=>p.latitude!==undefined)||!w.track.points.some(p=>p.heartRate!==undefined))){add("Raw GPS or HR missing");continue;}
    if(options.mode==="summary"&&(!w.distanceKm||!finiteHr(w.avgHeartRate)||label(state.insights?.perWorkout[w.id]?.route)!==refLabel||Math.abs(w.distanceKm-reference.distanceKm!)>reference.distanceKm!*P.summaryDistanceTolerance)){add("Named route, distance or summary HR not comparable");continue;}
    selected.push(w);
  }
  for(const w of selected){
    result.scanned++;
    const ctx=context(state,reference,w,options.mode);
    if(options.mode==="summary"){
      const meanHr=w.avgHeartRate!;
      const status:FitnessPointStatus=meanHr<min||meanHr>max?"outside-band":ctx.notes.length?"context-limited":"included";
      result.points.push({workoutId:w.id,date:w.date,source:w.sourceName,paceSecKm:w.durationMin*60/w.distanceKm!,meanHr,distanceM:w.distanceKm!*1000,elapsedSec:w.durationMin*60,status,notes:ctx.notes,unknownContext:ctx.unknownContext});
      continue;
    }
    const track=w.track!,ref=section!;
    let range:RouteRange,alignmentM=0;
    if(w.id===reference.id)range=ref.range;
    else{
      const match=matchRoutes(ref.route,routeAnchors(track,"run"));
      if(match.limited){add("GPS match reached search limit");continue;}
      const m=match.match;
      if(!m||m.current.distanceM!==ref.range.distanceM||m.current.startMs!==ref.range.startMs||m.current.endMs!==ref.range.endMs||m.meanSeparationM>P.maxMeanAlignmentM){add("No full same-direction section match");continue;}
      if(m.ambiguous){add("Ambiguous repeated route");continue;}
      range=m.previous;alignmentM=m.meanSeparationM;
    }
    const elapsedSec=(range.endMs-range.startMs)/1000;
    if(elapsedSec<=0){add("Invalid matched interval");continue;}
    const q=analyzeTrackQuality(track,"run");
    const spans=distanceSpans(track,"run",q);
    let coveredMs=0,stationaryMs=0;
    for(const d of spans){
      const overlap=Math.min(range.endMs,d.endMs)-Math.max(range.startMs,d.startMs);
      if(overlap<=0)continue;
      coveredMs+=overlap;
      if(d.distanceM/((d.endMs-d.startMs)/1000)<.5)stationaryMs+=overlap;
    }
    if(coveredMs/(range.endMs-range.startMs)<.9)ctx.unknownContext.push("Stop detection lacks recorded-distance coverage");
    if(stationaryMs>=10000)ctx.notes.push("At least 10 s of low-speed recorded distance in matched section");
    const sensor=sensorWindow(reportSensorTrack(track,"heartRate",q),range.startMs,range.endMs,{min,max});
    const meanHr=sensor.timeMean;
    let status:FitnessPointStatus="included";
    if(sensor.coverage<P.minHrSupport||meanHr===undefined||sensor.inRangeFraction===undefined)status="insufficient-hr";
    else if(meanHr<min||meanHr>max||sensor.inRangeFraction<P.minBandOccupancy)status="outside-band";
    else if(ctx.notes.length)status="context-limited";
    result.points.push({workoutId:w.id,date:w.date,source:w.sourceName,paceSecKm:elapsedSec*1000/range.distanceM,meanHr,distanceM:range.distanceM,elapsedSec,hrCoverage:sensor.coverage,inBandFraction:sensor.inRangeFraction,status,notes:ctx.notes,unknownContext:ctx.unknownContext,startMs:range.startMs,endMs:range.endMs,alignmentM});
  }
  result.points.sort((a,b)=>a.date.localeCompare(b.date)||a.workoutId.localeCompare(b.workoutId));
  result.trend=fitnessTrend(result.points);
  return result;
}
