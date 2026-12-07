import {fuelReview,fuelTotals,itemDescription} from "./fueling";
import {strengthRecordedSummary} from "./strengthTraining";
import {buildTrainingLoadContext} from "./trainingContext";
import type { AppState, ScheduledSession, Workout } from "../types";
import type { WorkoutPrescription } from "./prescriptions";
import { validatePrescription } from "./prescriptions";
import { analyzeTrackQuality, TRACK_QUALITY_POLICY } from "./trackQuality";
import type { TrackQualityReport } from "./trackQuality";
import { trackCoverage, validWorkoutTrack } from "./tracks";
import type { TrackPoint, WorkoutTrack } from "./tracks";
import { distanceSpans, trackEnd, reviewedWindows, proposeSegments, recordedHealthWindows } from "./segmentation";
import type { DistanceSpan } from "./segmentation";
import { terrainAnalysis, summarizeTerrain, TERRAIN_POLICY } from "./terrain";
import { compareHistoricalRoutes, similarWorkouts, ROUTE_POLICY } from "./routeComparison";
import { feedbackQuestions, validateWorkoutFeedback } from "./feedback";
import type { FeedbackQuestion, WorkoutFeedback } from "./feedback";
import { effectivePrescription } from "../features/insights/model";
import { workoutMetricDefinitions, workoutMetricKeys } from "../../server/workout-metrics.js";

/** Local descriptive reports; this is not a validated readiness, training
 * stimulus, threshold or race-prediction model. All tolerances are display /
 * data-coverage conventions, never medical or physiological cutoffs. */
export const REPORT_POLICY = Object.freeze({
  version: 1, volumeToleranceFraction: .05, distanceToleranceM: 100,
  durationToleranceSec: 60, blockDistanceToleranceM: 30,
  blockDistanceToleranceFraction: .05, minDistanceTimeCoverage: .9,
  maxSplitRows: 100, maxBlockRows: 80, maxLapRows: 100, maxHistoryRows: 3,
  sensorBridgeMaxSec: 10, minTargetCoverage: .9,
});
const P=REPORT_POLICY;
export type EvidenceSource="recorded"|"athlete"|"plan"|"derived"|"limitation";
export interface ReportFact {
  id:string;
  source:EvidenceSource;
  text:string;
  tone?:"review"|"positive";
}
export interface ReportRow { label:string; value:string; note?:string }
export interface ReportTable { title:string; columns:string[]; rows:string[][]; note?:string }
export interface ReportSection {
  id:string;title:string;facts:ReportFact[];rows?:ReportRow[];tables?:ReportTable[];
}
export type ExecutionStatus="excluded"|"unlinked"|"needs-review"|"substitution"|"reported-full"|"reported-partial"|"linked-unverified";
export interface WorkoutReport {
  version:1;workoutId:string;date:string;sport:Workout["sport"];title:string;
  status:ExecutionStatus;headline:string;summary:ReportFact[];metrics:ReportRow[];
  sections:ReportSection[];questions:{id:string;text:string}[];
  methods:{name:string;version:number}[];
}
export interface ReportOptions { scanRoutes?:boolean }
export const reportClock=(value:number)=>{
  const n=Math.max(0,Math.round(value));
  const h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;
  return (h?h+":"+String(m).padStart(2,"0"):String(m))+":"+String(s).padStart(2,"0");
};
const km=(m:number)=> (m/1000).toFixed(2)+" km";
const distance=(m:number,sport:Workout["sport"])=>sport==="swim"?Math.round(m)+" m":km(m);
const pct=(n:number)=>Math.round(n*100)+"%";
const signed=(n:number,digits=0)=>(n>0?"+":"")+n.toFixed(digits);
const value=(n:number|undefined,digits=0)=>n===undefined?"—":n.toFixed(digits);
const text=(s:string)=>s.replace(/-/g," ");
const fact=(id:string,source:EvidenceSource,text:string,tone?:ReportFact["tone"]):ReportFact=>({id,source,text,...(tone?{tone}:{})});
const names={run:"Running",bike:"Cycling",swim:"Swimming"} as const;
const roleName={warmup:"Warm-up",main:"Main set",quality:"Quality",recovery:"Recovery",cooldown:"Cool-down"} as const;
const pace=(durationSec:number,metres:number,sport:Workout["sport"])=>{
  if(!(durationSec>0&&metres>0))return "—";
  if(sport==="bike")return (metres/durationSec*3.6).toFixed(1)+" km/h";
  return reportClock(durationSec*(sport==="swim"?100:1000)/metres)+(sport==="swim"?"/100 m":"/km");
};
const summaryPace=(w:Workout)=>w.distanceKm?pace(w.durationMin*60,w.distanceKm*1000,w.sport):"—";
const intervalTime=(track:WorkoutTrack,ms:number)=>reportClock((ms-track.startMs)/1000);
const known=(v:number|undefined)=>v!==undefined&&Number.isFinite(v);
const feedbackOf=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;

function compareVolume(label:string,actual:number|undefined,planned:number|undefined,tolerance:number,format:(n:number)=>string){
  if(!known(planned)||planned!<=0)return {label,value:"No explicit target",note:known(actual)?"Recorded "+format(actual!):"Actual not recorded"};
  if(!known(actual))return {label,value:"Actual not recorded",note:"Target "+format(planned!)};
  const delta=actual!-planned!,within=Math.abs(delta)<=Math.max(tolerance,planned!*P.volumeToleranceFraction);
  return {label,value:format(actual!)+" / "+format(planned!),note:(within?"Within volume tolerance":delta<0?"Below recorded target":"Above recorded target")+" · "+signed(delta/planned!*100,1)+"%"};
}
type PlanContext={session?:ScheduledSession;prescription?:WorkoutPrescription;outcome?:"full"|"partial"|"substitution";automatic?:boolean;stale:boolean;differentSport:boolean};
function matchedPlan(state:AppState,schedule:ScheduledSession[],w:Workout):PlanContext{
  const match=state.insights?.matches.find(m=>m.workoutId===w.id);
  if(!match)return {stale:false,differentSport:false};
  const session=schedule.find(s=>s.id===match.sessionId);
  if(!session)return {outcome:match.outcome,stale:true,differentSport:false};
  const differentSport=session.sport!==w.sport;
  const source=effectivePrescription(state,session);
  // The accepted match does not freeze a historical plan version. Use only a
  // still-resolvable effective source, and explicitly disclose current schedule.
  const prescription=!differentSport&&session.progression!=="skills"&&source&&validatePrescription(source.prescription)?source.prescription:undefined;
  return {session,prescription,outcome:match.outcome,automatic:match.origin==="automatic",stale:session.status==="skipped"||!!session.beforeContinuation,differentSport};
}
function planSection(w:Workout,p:PlanContext,excluded:boolean,f:WorkoutFeedback|undefined){
  const facts:ReportFact[]=[],rows:ReportRow[]=[];
  let status:ExecutionStatus="linked-unverified",headline="Recorded activity linked to a plan; execution is not verified.";
  if(excluded){status="excluded";headline="Excluded from training analysis.";facts.push(fact("excluded","limitation","This activity is excluded; the recording remains available, but no plan or progress conclusion is drawn."));}
  else if(!p.session){
    status=p.stale?"needs-review":"unlinked";
    headline=p.stale?"The accepted plan link no longer resolves.":"Recorded activity; no accepted plan match.";
    facts.push(fact("no-plan","limitation",p.stale?"Review the existing match; the original session is no longer in the current schedule.":"Link a planned session to compare the prescribed and recorded work."));
  }else{
    facts.push(fact("plan-link",p.automatic?"derived":"plan","Linked to "+p.session.title+" ("+p.session.date+"); "+(p.automatic?"automatic same-day, same-sport volume match":"accepted match: "+text(p.outcome??"unknown"))+"."));
    const contradictory=f?.execution==="unplanned"||(p.outcome==="full"&&(f?.execution==="stopped-early"||f?.execution==="modified"))||
      (p.outcome==="partial"&&f?.execution==="as-planned")||(p.outcome==="substitution"&&f?.execution==="as-planned")||
      (p.differentSport&&p.outcome!=="substitution");
    if(p.stale||contradictory){status="needs-review";headline="Plan execution needs review.";facts.push(fact("execution-conflict","limitation",p.stale?"The linked session is skipped or outside the active continuation. Review the link before interpreting execution.":"The accepted plan match and reported execution disagree. Both are retained; neither overrides the other.","review"));}
    else if(p.differentSport||p.outcome==="substitution"){status="substitution";headline="A substitution was recorded; the original training stimulus is not established.";}
    else if(p.outcome==="partial"||f?.execution==="stopped-early"||f?.execution==="modified"){status="reported-partial";headline="A partial or modified session was reported.";}
    else if(f?.execution==="as-planned"&&p.outcome==="full"){status="reported-full";headline="You reported following the linked workout.";facts.push(fact("full-reported","athlete","Reported completion is not proof that the intended intensity or physiological stimulus was achieved.","positive"));}
    else if(p.outcome==="full"&&p.session.progression!=="skills"){headline=p.automatic?"Automatically linked by day, sport and compatible volume; actual execution and intensity are unverified.":"Completed according to your accepted full-session link; intensity is unverified.";}
    if(!p.differentSport&&p.outcome!=="substitution"&&!p.stale&&p.session.progression!=="skills"){
      rows.push(compareVolume("Distance",w.distanceKm===undefined?undefined:w.distanceKm*1000,p.session.distanceKm===undefined?undefined:p.session.distanceKm*1000,P.distanceToleranceM,n=>distance(n,w.sport)));
      rows.push(compareVolume("Recorded duration",w.durationMin*60,p.session.durationMin===undefined?undefined:p.session.durationMin*60,P.durationToleranceSec,reportClock));
      if(rows.some(row=>row.note?.startsWith("Below recorded target")||row.note?.startsWith("Above recorded target")))
        facts.push(fact("volume-difference","derived","At least one recorded volume differs from the currently saved target beyond the display tolerance. Review the actual execution and any subsequent schedule changes.","review"));
      facts.push(fact("volume-only","limitation","Volume comparison uses the currently saved schedule (not a frozen historical prescription). Within-tolerance volume alone does not establish completion or intensity."));
    }else facts.push(fact("volume-withheld","limitation","Original target-volume comparison is withheld for substitutions, stale matches or skills lessons."));
  }
  if(f?.execution)facts.push(fact("execution-reported","athlete","Reported execution: "+text(f.execution)+"."));
  if(p.prescription)facts.push(fact("purpose","plan","Source purpose: "+text(p.prescription.purpose)+"; "+p.prescription.coverage+" structured prescription."));
  else if(p.session)facts.push(fact("no-structured","limitation","No applicable structured block prescription is available."));
  return {status,headline,section:{id:"execution",title:"Plan and execution",facts,rows} satisfies ReportSection};
}

type Split={startMs:number;endMs:number;distanceM:number;chain:number;ordinal:number};
export interface DistanceSplitResult {splits:Split[];total:number;chains:number;stepM:number;discardedTailM:number}
/** Build only full distance splits within contiguous recorded-distance chains.
 * Distances are interpolated within supported spans, never stitched across a
 * reset, a pause boundary or a missing interval. Zero-distance time is retained. */
export function reportDistanceSplits(spans:DistanceSpan[],sport:Workout["sport"]):DistanceSplitResult{
  const stepM=sport==="swim"?100:sport==="bike"?5000:1000;
  const splits:Split[]=[];
  let chain=0,ordinal=0,total=0,discardedTailM=0,d=0,startMs=0,prev:DistanceSpan|undefined;
  for(const s of spans){
    if(!prev||s.startMs!==prev.endMs||s.segment!==prev.segment){
      if(prev)discardedTailM+=d;
      chain++;ordinal=0;d=0;startMs=s.startMs;
    }
    prev=s;
    if(s.distanceM<=0)continue;
    let consumed=0;
    while(consumed<s.distanceM-1e-8){
      const take=Math.min(s.distanceM-consumed,stepM-d);
      consumed+=take;d+=take;
      if(d>=stepM-1e-7){
        const endMs=Math.round(s.startMs+(s.endMs-s.startMs)*consumed/s.distanceM);
        ordinal++;total++;
        if(splits.length<P.maxSplitRows&&endMs>startMs)splits.push({startMs,endMs,distanceM:stepM,chain,ordinal});
        startMs=endMs;d=0;
      }
    }
  }
  discardedTailM+=d;
  return {splits,total,chains:chain,stepM,discardedTailM};
}
type SensorKey="heartRate"|"watts";
interface SensorSpan {startMs:number;endMs:number;value:number}
type SensorTrack = {spans:SensorSpan[];points:{timeMs:number;value:number}[]};
/** Explicit quantity intervals use their recorded length; point samples use
 * a short left-hold estimate only until the next eligible point. No leading/
 * trailing extrapolation, no bridge across flagged samples or segment changes.
 * Overlapping conflicting quantities are withheld, never double counted. */
export function reportSensorTrack(track:WorkoutTrack,key:SensorKey,quality:TrackQualityReport):SensorTrack{
  const relevant=track.points.map((p,i)=>({p,i})).filter(({p})=>p[key]!==undefined);
  const bad=new Set<number>();
  if(key==="heartRate")for(const f of quality.flags)if(f.metric==="heartRate"&&f.level!=="gap"){
    bad.add(f.pointIndex);if(f.code==="hr-clock-conflict"&&f.relatedIndex!==undefined)bad.add(f.relatedIndex);
  }
  const boundary=new Map<number,number>();
  for(let i=1;i<track.points.length;i++)if(track.points[i].segment!==track.points[i-1].segment)boundary.set(track.points[i-1].segment,track.points[i].timeMs);
  const valid=({p,i}:typeof relevant[number])=>!bad.has(i)&&Number.isFinite(p[key])&&
    (key==="heartRate"?p[key]!>=TRACK_QUALITY_POLICY.heartRateMin&&p[key]!<=TRACK_QUALITY_POLICY.heartRateMax:p[key]!>=0&&p[key]!<=5000);
  const groups:{p:TrackPoint;ok:boolean}[]=[];
  for(let i=0;i<relevant.length;){
    const first=relevant[i],group=[first];i++;
    while(i<relevant.length&&relevant[i].p.timeMs===first.p.timeMs)group.push(relevant[i++]);
    const ok=group.every(x=>valid(x)&&x.p.segment===first.p.segment&&x.p[key]===first.p[key]&&x.p.sampleEndMs===first.p.sampleEndMs);
    groups.push({p:first.p,ok});
  }
  const spans:SensorSpan[]=[],points:{timeMs:number;value:number}[]=[];
  for(let i=0;i<groups.length;i++){
    const {p,ok}=groups[i],next=groups[i+1],prev=groups[i-1];
    if(!ok)continue;
    // Reject both sides of any explicit overlapping intervals.
    if((prev?.p.sampleEndMs??-1)>p.timeMs||(p.sampleEndMs??p.timeMs)>(next?.p.timeMs??Infinity))continue;
    points.push({timeMs:p.timeMs,value:p[key]!});
    const explicit=p.sampleEndMs!==undefined&&p.sampleEndMs>p.timeMs;
    const end=explicit?p.sampleEndMs!:next?.ok&&next.p.segment===p.segment&&next.p.timeMs-p.timeMs<=P.sensorBridgeMaxSec*1000?next.p.timeMs:p.timeMs;
    if(end>p.timeMs&&end<=(boundary.get(p.segment)??Infinity))spans.push({startMs:p.timeMs,endMs:end,value:p[key]!});
  }
  return {spans,points};
}
export function sensorWindow(series:SensorTrack,startMs:number,endMs:number,target?:{min:number;max:number}){
  let supported=0,weighted=0,inRange=0;
  let lo=0,hi=series.spans.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(series.spans[m].endMs<=startMs)lo=m+1;else hi=m;}
  for(let i=lo;i<series.spans.length&&series.spans[i].startMs<endMs;i++){
    const s=series.spans[i],dt=Math.min(s.endMs,endMs)-Math.max(s.startMs,startMs);
    if(dt<=0)continue;
    supported+=dt;weighted+=dt*s.value;
    if(target&&s.value>=target.min&&s.value<=target.max)inRange+=dt;
  }
  lo=0;hi=series.points.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(series.points[m].timeMs<startMs)lo=m+1;else hi=m;}
  const points:SensorTrack["points"]=[];
  for(let i=lo;i<series.points.length&&series.points[i].timeMs<endMs;i++)points.push(series.points[i]);
  return {samples:points.length,coverage:Math.min(1,supported/Math.max(1,endMs-startMs)),
    ...(supported>0?{timeMean:weighted/supported}:{}),
    ...(points.length?{sampleMean:points.reduce((s,p)=>s+p.value,0)/points.length}:{}),
    ...(target&&supported>0?{inRangeFraction:inRange/supported}:{}),
  };
}
function rawMechanics(track:WorkoutTrack,w:Workout):ReportRow[]{
  if(w.sport==="swim")return [];
  const rows:ReportRow[]=[];
  for(const [key,label,unit,max] of [["strideLengthM","Stride length","m",10],["groundContactTimeMs","Ground contact time","ms",2000],["verticalOscillationCm","Vertical oscillation","cm",100],["runCadence","Raw running cadence","recorded units",1000],["cadence","Raw cadence","recorded units",1000]] as const){
    if(w.sport!=="run"&&key!=="cadence")continue;
    const vals=track.points.filter(p=>p[key]!==undefined&&p[key]!>0&&p[key]!<=max);
    // Deduplicate identical timestamp readings, omit conflicts.
    const times=new Map<number,number>(),bad=new Set<number>();
    for(const p of vals){if(times.has(p.timeMs)&&times.get(p.timeMs)!==p[key])bad.add(p.timeMs);times.set(p.timeMs,p[key]!);}
    for(const t of bad)times.delete(t);
    const nums=[...times.values()];
    if(nums.length)rows.push({label,value:(nums.reduce((s,n)=>s+n,0)/nums.length).toFixed(key==="strideLengthM"?2:1)+" "+unit,note:nums.length+" distinct observed samples; no universal technique target"});
  }
  return rows;
}
function countFlags(q:TrackQualityReport,metric:keyof TrackQualityReport["metrics"]){const m=q.metrics[metric];return m.invalidSamples+m.suspectSamples;}
function qualitySection(w:Workout,track:WorkoutTrack|undefined,q:TrackQualityReport|undefined,f:WorkoutFeedback|undefined):ReportSection{
  const facts:ReportFact[]=[],rows:ReportRow[]=[];
  if(!track||!q){facts.push(fact("summary-only","limitation","Only aggregate workout data is available. Splits, sensor artefacts, measured time in targets and terrain cannot be established from averages."));}
  else{
    const c=trackCoverage(track);
    facts.push(fact("raw-samples","recorded",c.points.toLocaleString("en-US")+" "+track.format.toUpperCase()+" sample entries and "+c.events+" recorded workout events, spanning "+reportClock((trackEnd(track)-track.startMs)/1000)+" elapsed."));
    if(!c.points)facts.push(fact("events-only","limitation","Recorded event boundaries are available, but no readable raw sensor measurements were returned."));
    for(const [i,warning] of (track.nativeRead?.warnings??[]).entries())facts.push(fact("native-warning-"+i,"limitation",warning));
    for(const key of ["heartRate","gps","distance","power","speed"] as const){
      const m=q.metrics[key];rows.push({label:{heartRate:"Heart rate",gps:"GPS",distance:"Distance",power:"Power",speed:"Speed"}[key],value:m.samples?m.samples+" samples":"Not recorded",note:m.samples?m.invalidSamples+" invalid, "+m.suspectSamples+" suspect, "+m.gapCount+" gaps":undefined});
    }
    const flags=q.flags.filter(flag=>flag.level!=="gap"),gaps=q.flags.filter(flag=>flag.level==="gap");
    facts.push(fact("quality-flags","derived",flags.length?flags.length+" measurement flags need interpretation. They are heuristic, not proof of a sensor fault.":"No measurement flags under the current checks; that does not establish accuracy.",flags.length?"review":undefined));
    if(gaps.length)facts.push(fact("gaps","derived",gaps.length+" stream-specific sampling gaps. Missing intervals are not treated as zero.","review"));
    if(countFlags(q,"heartRate"))facts.push(fact("hr-flagged","derived","Heart-rate analysis excludes flagged points (and conflicting same-time readings); recorded device averages are not corrected."));
    if(f?.hrSensor==="trusted"&&countFlags(q,"heartRate"))facts.push(fact("hr-disagreement","limitation","You reported trusting HR, but automated checks flagged readings. Both observations are retained; the flags still apply.","review"));
  }
  for(const [name,key] of [["Heart rate","hrSensor"],["GPS","gpsSensor"],["Power","powerSensor"]] as const)
    if(f?.[key]==="suspect")facts.push(fact(key+"-suspect","athlete",name+" was reported unreliable; dependent comparisons or target checks are withheld.","review"));
  return {id:"quality",title:"Recording reliability",facts,rows};
}
function contextSection(w:Workout,f:WorkoutFeedback|undefined,state:AppState):ReportSection{
  const facts:ReportFact[]=[],rows:ReportRow[]=[];
  if(w.rpe!==undefined){
    rows.push({label:"Whole-session effort",value:w.rpe+"/10",note:"Athlete reported"});
    rows.push({label:"Session-RPE load",value:(w.durationMin*w.rpe).toFixed(0)+" AU",note:"Recorded minutes × RPE; not a readiness score"});
  }
  if(f){
    if(f.reserve)rows.push({label:"Remaining reserve",value:({"none":"None","under-5-min":"Under 5 min","5-to-15-min":"5–15 min","over-15-min":"Over 15 min"})[f.reserve],note:"Reported for "+text(f.reserveScope??"unknown scope")});
    for(const [label,v] of [["Effort pattern",f.effortPattern],["Wind",f.wind],["Terrain impact",f.terrain],["Weather",f.weather?.join(", ")],["Energy",f.energy],["Fueling tolerance",f.gut]] as const)if(v)rows.push({label,value:text(v),note:"Athlete reported"});
    if(f.stops)rows.push({label:"Interruptions",value:f.stops==="none"?"None reported":"Occurred",note:f.stopReasons?.map(text).join(", ")||"No reason supplied"});
    if(f.wind==="headwind"||f.terrain==="uphill"||f.terrain==="mixed"||f.weather?.some(x=>x==="heat"||x==="humidity"||x==="rain"))
      facts.push(fact("conditions-context","athlete","Reported conditions may affect raw pace and effort; no numerical weather or grade correction is applied."));
    if(f.energy==="dipped"||f.energy==="low-throughout"||f.gut==="significant-issues"||f.gut==="mild-issues")
      facts.push(fact("fuel-review","athlete","Review the reported energy or fueling-tolerance issue alongside the recorded intake. A cause is not established.","review"));
    if(f.comment)rows.push({label:"Additional feedback",value:f.comment});
  }
  if(w.notes)rows.push({label:"Workout notes",value:w.notes,note:"Athlete entered; not parsed into facts"});
  const d=state.insights?.perWorkout[w.id];
  for(const [label,v] of [["Route",d?.route],["Environment",d?.environment],["Conditions",d?.conditions],["Equipment",d?.equipment],["Trainer",d?.trainer],["Stroke",d?.stroke]] as const)if(v?.trim())rows.push({label,value:v,note:"Recorded context label"});
  if(!f&&w.rpe===undefined)facts.push(fact("feedback-missing","limitation","No structured effort or context feedback yet. Missing answers do not mean normal conditions or no issues."));
  return {id:"feedback",title:"Effort and context",facts,rows};
}
function fuelSection(state:AppState,w:Workout,p:PlanContext):ReportSection{
  const review=fuelReview(state,w,p.session);
  const actual=(state.athlete?.fuel??[]).filter(f=>!f.detail&&f.kind==="actual"&&f.workoutId===w.id);
  const planned=p.session?(state.athlete?.fuel??[]).filter(f=>!f.detail&&f.kind==="plan"&&f.sessionId===p.session!.id):[];
  const facts:ReportFact[]=[],rows:ReportRow[]=[];
  if(review.actual){
    if(!review.validActual||!review.totals)facts.push(fact("fuel-stale","limitation","Workout date or sport changed; the structured intake needs review."));
    else{
      for(const [key,label,unit] of [["carbsG","Carbohydrate","g"],["fluidMl","Fluid","ml"],["sodiumMg","Sodium","mg"]] as const){
        const total=review.totals[key];rows.push({label:label+" during exercise",value:total.known===undefined?"Unknown":total.known+" "+unit,note:total.complete?"Reported complete intake":"Partial known subtotal; completeness not confirmed"});
        if(total.perHour!==undefined)rows.push({label:label+" per recorded hour",value:total.perHour+" "+unit+"/h",note:"Complete reported during-workout total / recorded workout duration; not a dose recommendation"});
      }
      rows.push(...review.actual.detail!.items.slice(0,20).map((i,n)=>({label:"Actual item "+(n+1),value:itemDescription(i)})));
      if(review.actual.detail!.items.length>20)facts.push(fact("fuel-limit","limitation","Showing the first 20 items; totals include all linked items."));
      if(review.actual.tolerance!==undefined)rows.push({label:"Reported gut tolerance",value:review.actual.tolerance+"/5"});
      if(review.actual.durationMin!==w.durationMin)facts.push(fact("fuel-duration","limitation","Workout duration changed; rates use the current recorded duration only where timing still fits."));
    }
    if(actual.length)facts.push(fact("fuel-legacy","limitation",actual.length+" older unscoped actual entries retained separately; not added to structured totals."));
    if(review.actual.notes)rows.push({label:"Intake notes",value:review.actual.notes});
  }else if(!actual.length)facts.push(fact("fuel-unknown","limitation","No actual fueling entry is linked to this workout. Intake is unknown, not zero."));
  else{
    for(const [key,label,unit] of [["carbsG","Carbohydrate","g"],["fluidMl","Fluid","ml"]] as const){
      const knownEntries=actual.filter(x=>x[key]!==undefined),sum=knownEntries.reduce((n,x)=>n+x[key]!,0);
      rows.push({label,value:knownEntries.length?sum.toFixed(0)+" "+unit:"Not recorded",note:knownEntries.length+" of "+actual.length+" actual entries supplied a value"+(knownEntries.length<actual.length?"; partial total":"")});
      // Older entries do not identify before/during/after intake. Keep their known totals, not a during-workout rate.
    }
    facts.push(fact("legacy-fuel-scope","limitation","Older intake entries have no explicit phase or completeness; hourly during-workout rates are withheld."));
    rows.push(...actual.slice(0,20).map((e,i)=>({label:"Actual entry "+(i+1),value:e.foods||"Unspecified foods",note:e.notes||undefined})));
    if(actual.length>20)facts.push(fact("fuel-limit","limitation","Showing the first 20 actual entries; totals include all linked entries."));
  }
  if(!review.plan&&p.session&&(state.athlete?.fuel??[]).some(e=>e.kind==="plan"&&e.sessionId===p.session!.id&&e.detail))
    facts.push(fact("fuel-match-review","limitation","A structured fueling preparation exists, but the current workout link is not eligible for target comparison. Review the linked workout before comparing intake."));
  if(review.plan){
    facts.push(fact("fuel-plan","plan",p.automatic?"Structured fueling preparation linked through an automatic volume match; confirm the recording if needed. It is not consumed intake.":"Structured fueling preparation linked to the current accepted full-session match; it is not consumed intake."));
    if(!review.currentPlan)facts.push(fact("fuel-plan-stale","limitation","The source workout changed. Target comparison withheld."));
    else{
      const d=review.plan.detail!,totals=fuelTotals(review.plan);
      if(d.carbTargetGph!==undefined)rows.push({label:"Your saved carbohydrate target",value:d.carbTargetGph+" g/h"});
      if(d.fluidTargetMlph!==undefined)rows.push({label:"Your saved fluid planning rate",value:d.fluidTargetMlph+" ml/h"});
      if(totals.carbsG.known!==undefined)rows.push({label:"Planned during-workout carbohydrate",value:totals.carbsG.known+" g",note:totals.carbsG.complete?"All listed items have amounts":"Partial known subtotal"});
      if(totals.fluidMl.known!==undefined)rows.push({label:"Planned during-workout fluid",value:totals.fluidMl.known+" ml",note:totals.fluidMl.complete?"All listed items have amounts":"Partial known subtotal"});
      if(review.comparison)rows.push({label:"Actual versus saved carbohydrate target",value:review.comparison.actualGph+" vs "+review.comparison.targetGph+" g/h",note:"Difference "+review.comparison.difference+" g/h; descriptive, not evidence of adequate or inadequate fueling"});
      if(review.fluidComparison)rows.push({label:"Actual versus saved fluid planning rate",value:review.fluidComparison.actualMlph+" vs "+review.fluidComparison.targetMlph+" ml/h",note:"Difference "+review.fluidComparison.difference+" ml/h; not a hydration-status measurement"});
    }
    if(planned.length)facts.push(fact("fuel-legacy-plan","limitation","Older plan notes are retained separately, not added to the structured plan."));
  }else if(planned.length){
    facts.push(fact("fuel-plan","plan",planned.length+" planned fueling "+(planned.length===1?"entry":"entries")+" linked to the currently saved session. These are not counted as consumed."));
    for(const [key,label,unit] of [["carbsG","Planned carbohydrate","g"],["fluidMl","Planned fluid","ml"]] as const){
      const n=planned.filter(x=>x[key]!==undefined);rows.push({label,value:n.length?n.reduce((s,x)=>s+x[key]!,0).toFixed(0)+" "+unit:"Not recorded",note:n.length+" of "+planned.length+" plan entries supplied a value"});
    }
  }
  if(review.concern)facts.push(fact("fuel-review","athlete","Reported energy or gut-tolerance concern; review recorded intake and conditions before changing the next plan. The cause is unknown.","review"));
  return {id:"fuel",title:"Fueling recorded",facts,rows};
}
function historicalSection(state:AppState,w:Workout,scanRoutes:boolean,excluded:boolean):ReportSection{
  const facts:ReportFact[]=[],tables:ReportTable[]=[];
  if(excluded)return {id:"history",title:"Historical comparison",facts:[fact("history-excluded","limitation","Excluded activities are not used for progress comparisons.")]};
  const clock=(x:Workout)=>x.track?.startMs??(x.startDate?Date.parse(x.startDate):undefined);
  const currentClock=clock(w);
  const historical={...state,workouts:state.workouts.filter(x=>{const t=clock(x);return x.id===w.id||currentClock===undefined||t===undefined||t<currentClock;})};
  const earlier=similarWorkouts(historical,w,P.maxHistoryRows);
  if(earlier.length){
    facts.push(fact("history-match","derived","Selected earlier same-sport workouts by volume and recorded context, not by pace or HR outcome."));
    tables.push({title:"Similar earlier activities",columns:["Earlier activity","Volume","Recorded pace / speed","Recorded HR","Context"],rows:earlier.map(c=>[
      c.workout.date+" · "+c.workout.sourceName,
      (c.workout.distanceKm===undefined?"Unknown distance":distance(c.workout.distanceKm*1000,w.sport))+" · "+reportClock(c.workout.durationMin*60),
      summaryPace(c.workout),
      feedbackOf(c.workout)?.hrSensor==="suspect"?"Reported unreliable":value(c.workout.avgHeartRate),
      c.same+" same, "+c.different+" different, "+c.context.filter(x=>x.status==="unknown").length+" unknown; "+c.context.filter(x=>x.status==="different").map(x=>x.field).join(", ")
    ]),note:"Selected workout: "+summaryPace(w)+" · device HR "+(feedbackOf(w)?.hrSensor==="suspect"?"reported unreliable":value(w.avgHeartRate))+". These are descriptive comparisons, not proof of fitness change."});
  }else facts.push(fact("history-none","limitation","No earlier sufficiently similar-volume activity was found."));
  if(scanRoutes&&w.track?.points.some(p=>p.latitude!==undefined)&&feedbackOf(w)?.gpsSensor!=="suspect"){
    const comparison=compareHistoricalRoutes(historical,w);
    const eligible=comparison.matches.filter(m=>feedbackOf(m.workout)?.gpsSensor!=="suspect");
    facts.push(fact("route-scan","derived","Route scan checked "+comparison.scanned+" of "+comparison.eligible+" earlier GPS activities (limit "+ROUTE_POLICY.maxHistory+")."+(comparison.limited?" "+comparison.limited+" searches reached computational limits.":"")));
    if(eligible.length){
      tables.push({title:"Shared same-direction route candidates",columns:["Earlier activity","Shared section","Selected / earlier elapsed pace or speed","Selected / earlier screened HR","Context"],rows:eligible.slice(0,P.maxHistoryRows).map(m=>{
        const a=m.route.current,b=m.route.previous;
        const trust=feedbackOf(w)?.hrSensor!=="suspect"&&feedbackOf(m.workout)?.hrSensor!=="suspect";
        let hr="Withheld";
        if(trust&&!m.route.ambiguous){
          const now=w.track!,old=m.workout.track!;
          const x=sensorWindow(reportSensorTrack(now,"heartRate",analyzeTrackQuality(now,w.sport)),a.startMs,a.endMs);
          const y=sensorWindow(reportSensorTrack(old,"heartRate",analyzeTrackQuality(old,m.workout.sport)),b.startMs,b.endMs);
          const label=(s:ReturnType<typeof sensorWindow>)=>s.sampleMean===undefined?"—":Math.round(s.sampleMean)+" ("+s.samples+"; "+pct(s.coverage)+" supported)";
          hr=label(x)+" / "+label(y);
        }
        return [m.workout.date,km(a.distanceM)+" · mean separation "+m.route.meanSeparationM.toFixed(1)+" m"+(m.route.ambiguous?" · ambiguous repeated path":""),
          m.route.ambiguous?"Withheld":pace((a.endMs-a.startMs)/1000,a.distanceM,w.sport)+" / "+pace((b.endMs-b.startMs)/1000,b.distanceM,w.sport),hr,
          m.context.filter(c=>c.status==="different").map(c=>c.field).join(", ")||"No differing labels recorded; unknown context remains"];
      }),note:"GPS-distance elapsed pace includes stops; nearby parallel paths can match. HR values are screened sample means with sample counts and estimated time support. Ambiguous alignments and athlete-reported suspect sensors are not interpreted."});
    }else facts.push(fact("route-none","limitation","No usable shared route was found in the bounded search; reported unreliable GPS and ambiguous or missing recordings can limit comparisons."));
  }else facts.push(fact("route-withheld","limitation",!scanRoutes?"Route scan not requested.":feedbackOf(w)?.gpsSensor==="suspect"?"Shared-route comparison withheld because you reported suspect GPS.":"No GPS track is available for shared-route matching."));
  return {id:"history",title:"Historical comparison",facts,tables};
}
const questionText:Record<FeedbackQuestion,string>={
  rpe:"How hard did the whole workout feel (0–10)?",
  execution:"Did you follow the intended workout, modify it or stop early?",
  reserve:"How much longer could you have continued at the same effort, and was this the whole session or the quality block?",
  sensor:"Did the flagged sensor readings seem reliable?",
  conditions:"Did wind, terrain or weather affect the session?",
  fueling:"How did energy and fueling feel during the session?"
};

function rangeDistance(spans:DistanceSpan[],start:number,end:number){
  let lo=0,hi=spans.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(spans[mid].endMs<=start)lo=mid+1;else hi=mid;}
  let metres=0,covered=0;
  for(let i=lo;i<spans.length&&spans[i].startMs<end;i++){
    const s=spans[i],dt=Math.min(end,s.endMs)-Math.max(start,s.startMs);
    if(dt>0){metres+=s.distanceM*dt/(s.endMs-s.startMs);covered+=dt;}
  }
  return {metres,coveredMs:covered,coverage:Math.min(1,covered/Math.max(1,end-start))};
}
function intervalRow(track:WorkoutTrack,w:Workout,start:number,end:number,hr:SensorTrack,power:SensorTrack,spans:DistanceSpan[],f:WorkoutFeedback|undefined){
  const d=rangeDistance(spans,start,end),h=sensorWindow(hr,start,end),p=sensorWindow(power,start,end);
  return [
    intervalTime(track,start)+"–"+intervalTime(track,end),
    d.coveredMs>0?distance(d.metres,w.sport)+" · "+pct(d.coverage)+" coverage":"—",
    reportClock((end-start)/1000),
    d.metres>0&&d.coverage>=P.minDistanceTimeCoverage?pace(d.coveredMs/1000,d.metres,w.sport):"Withheld",
    f?.hrSensor==="suspect"?"Withheld":h.sampleMean===undefined?"—":Math.round(h.sampleMean)+" ("+h.samples+"; "+pct(h.coverage)+" supported)",
    f?.powerSensor==="suspect"?"Withheld":p.sampleMean===undefined?"—":Math.round(p.sampleMean)+" ("+p.samples+"; "+pct(p.coverage)+" supported)"
  ];
}
function trackSection(w:Workout,track:WorkoutTrack,q:TrackQualityReport,spans:DistanceSpan[],hr:SensorTrack,power:SensorTrack,f:WorkoutFeedback|undefined):ReportSection{
  const facts:ReportFact[]=[],rows:ReportRow[]=[],tables:ReportTable[]=[];
  const end=trackEnd(track);
  if(end<=track.startMs)return {id:"track",title:"Recording and splits",facts:[fact("zero-elapsed","limitation","The available raw samples do not establish an elapsed recording interval.")]};
  const spanSeconds=spans.reduce((sum,s)=>sum+(s.endMs-s.startMs)/1000,0);
  const measured=spans.reduce((sum,s)=>sum+s.distanceM,0);
  const elapsed=(end-track.startMs)/1000;
  rows.push({label:"Raw elapsed interval",value:reportClock(elapsed),note:track.workoutEndMs!==undefined?"Recorded HealthKit workout start/end, not inferred moving time":"From recording start to final sample/interval end, not inferred moving time"});
  rows.push({label:"Usable recorded-distance time",value:pct(Math.min(1,spanSeconds/elapsed)),note:spanSeconds>0?distance(measured,w.sport)+" measured over "+reportClock(spanSeconds):"No usable continuous recorded-distance intervals"});
  if(w.distanceKm!==undefined&&spanSeconds/elapsed>=.99&&Math.abs(measured-w.distanceKm*1000)>Math.max(P.distanceToleranceM,w.distanceKm*1000*P.volumeToleranceFraction))
    facts.push(fact("distance-disagreement","derived","Raw recorded-distance intervals and the saved workout total disagree beyond the report's volume tolerance. Neither total is overwritten.","review"));
  if(elapsed>w.durationMin*60+Math.max(60,w.durationMin*60*.05))
    facts.push(fact("timer-difference","derived","The raw elapsed span exceeds the recorded workout duration. Pauses, recording gaps or timer behavior may contribute; the report does not infer a moving-time total."));
  if(f?.stops==="none"&&new Set(track.points.map(p=>p.segment)).size>1)
    facts.push(fact("stop-review","limitation","You reported no stops, but the file has multiple recording segments. A segment boundary does not necessarily indicate a stop; review if important."));
  for(const [key,label,unit,series] of [["hrSensor","Screened HR","bpm",hr],["powerSensor","Screened power","W",power]] as const){
    if(key==="powerSensor"&&w.sport==="swim")continue;
    if(f?.[key]==="suspect"){rows.push({label,value:"Withheld",note:"Athlete reported unreliable readings"});continue;}
    const stats=sensorWindow(series,track.startMs,end);
    rows.push({label,value:stats.sampleMean===undefined?"Not recorded":Math.round(stats.sampleMean)+" "+unit,note:stats.samples+" distinct usable sample times; "+pct(stats.coverage)+" estimated/recorded time support"});
    if(stats.timeMean!==undefined)rows.push({label:label+" supported-time mean",value:Math.round(stats.timeMean)+" "+unit,note:"Weighted only over supported time, not a corrected full-workout average"});
  }
  rows.push(...rawMechanics(track,w));
  if(f?.gpsSensor==="suspect")facts.push(fact("distance-caution","limitation","Distance and pace derived from the recorded distance stream are descriptive only; its device distance may depend on the reported suspect GPS."));
  const split=reportDistanceSplits(spans,w.sport);
  if(split.splits.length){
    tables.push({title:"Estimated "+distance(split.stepM,w.sport)+" distance splits",columns:["Split in continuous section","Elapsed boundaries","Measured distance","Elapsed","Covered pace / speed","Screened HR (samples; support)","Screened power (samples; support)"],rows:split.splits.map(s=>[
      "Section "+s.chain+" · "+s.ordinal,...intervalRow(track,w,s.startMs,s.endMs,hr,power,spans,f)
    ]),note:"Derived from recorded distance, not reconstructed GPS distance. Boundaries are interpolated within usable intervals. No gaps or recording breaks are stitched. Each section starts its own distance count. Showing "+split.splits.length+" of "+split.total+" full splits; "+distance(split.discardedTailM,w.sport)+" in incomplete tails is not represented in these rows."});
    if(split.chains===1&&split.total===split.splits.length&&split.splits.length>=4&&f?.gpsSensor!=="suspect"){
      const n=Math.floor(split.splits.length/2),first=split.splits.slice(0,n),last=split.splits.slice(-n);
      const secs=(s:Split[])=>s.reduce((t,x)=>t+(x.endMs-x.startMs)/1000,0);
      const a=secs(first),b=secs(last);
      facts.push(fact("split-progression","derived","First "+n+" full splits: "+pace(a,n*split.stepM,w.sport)+". Last "+n+": "+pace(b,n*split.stepM,w.sport)+". Different terrain, planned intensity and interruptions may explain the difference; this is not a fatigue or aerobic-decoupling test."));
    }
  }else facts.push(fact("splits-unavailable","limitation","There is not enough uninterrupted recorded distance for a full standard distance split."));
  const healthWindows=recordedHealthWindows(track);
  if(healthWindows.length){
    tables.push({title:"Apple Health recorded laps and segments",columns:["Event","Elapsed boundaries","Measured distance","Elapsed","Covered pace / speed","Screened HR (samples; support)","Screened power (samples; support)","Source interval summary"],rows:healthWindows.slice(0,P.maxLapRows).map((e,i)=>[
      (e.legacy?"Legacy lap":e.kind==="activity"?"Activity part":e.kind==="lap"?"Lap":"Segment")+" "+(i+1),
      ...intervalRow(track,w,e.startMs,e.endMs,hr,power,spans,f),
      [e.distanceM===undefined?"":distance(e.distanceM,w.sport),e.durationSec===undefined?"":reportClock(e.durationSec)+" recorded timer",e.avgHeartRate===undefined?"":f?.hrSensor==="suspect"?"HR withheld":Math.round(e.avgHeartRate)+" bpm recorded HR",e.avgPowerWatts===undefined?"":f?.powerSensor==="suspect"?"Power withheld":Math.round(e.avgPowerWatts)+" W recorded power"].filter(Boolean).join(" · ")||"—"
    ]),note:"Original HealthKit event intervals (legacy lap endpoints interpreted separately). Segments may overlap; they are not automatically labeled as warm-up or threshold. Elapsed and source activity timer are separate. Showing "+Math.min(healthWindows.length,P.maxLapRows)+" of "+healthWindows.length+" intervals."});
  }
  const markers=(track.events??[]).filter(e=>e.endMs===e.startMs&&e.kind!=="lap");
  if(markers.length)tables.push({title:"Apple Health event markers",columns:["Event","Elapsed time"],rows:markers.slice(0,P.maxLapRows).map(e=>[text(e.kind),intervalTime(track,e.startMs)]),note:"Recorded markers are not inferred stops or interval durations. Showing "+Math.min(markers.length,P.maxLapRows)+" of "+markers.length+" markers."});
  if(track.laps.length){
    tables.push({title:"Device-recorded laps",columns:["Lap","Start elapsed","Recorded timer","Recorded distance","Recorded pace / speed"],rows:track.laps.slice(0,P.maxLapRows).map((l,i)=>[
      String(i+1),intervalTime(track,l.startMs),l.durationSec===undefined?"—":reportClock(l.durationSec),l.distanceM===undefined?"—":distance(l.distanceM,w.sport),
      l.durationSec!==undefined&&l.distanceM!==undefined?pace(l.durationSec,l.distanceM,w.sport):"—"
    ]),note:"These are recorded device lap totals, separate from estimated distance splits. Showing "+Math.min(track.laps.length,P.maxLapRows)+" of "+track.laps.length+" laps."});
  }
  return {id:"track",title:"Recording, splits and mechanics",facts,rows,tables};
}
function blockSection(w:Workout,track:WorkoutTrack|undefined,p:PlanContext,spans:DistanceSpan[],hr:SensorTrack,power:SensorTrack,f:WorkoutFeedback|undefined,excluded:boolean,planConflict:boolean):ReportSection{
  const facts:ReportFact[]=[],rows:ReportRow[]=[],tables:ReportTable[]=[];
  const prescription=!p.stale&&!p.differentSport&&p.outcome!=="substitution"&&!excluded&&!planConflict?p.prescription:undefined;
  if(!track)return {id:"blocks",title:"Workout blocks and intensity",facts:[fact("blocks-no-track","limitation","A raw recording is needed to analyze individual blocks. Whole-workout averages do not establish interval execution.")]};
  const reviewed=reviewedWindows(w);
  if(w.segmentReview?.windows.length&&!reviewed.length)facts.push(fact("stale-block-review","limitation","Previously reviewed blocks no longer match this recording and are not applied.","review"));
  if(reviewed.length){
    tables.push({title:"Athlete-confirmed block boundaries",columns:["Role","Elapsed boundaries","Measured distance","Elapsed","Covered pace / speed","Screened HR (samples; support)","Screened power (samples; support)"],rows:reviewed.slice(0,P.maxBlockRows).map(b=>[roleName[b.role],...intervalRow(track,w,b.startMs,b.endMs,hr,power,spans,f)]),note:"Labels are confirmed by you, not proof of intensity. Showing "+Math.min(reviewed.length,P.maxBlockRows)+" of "+reviewed.length+" reviewed blocks."});
    const labeled=reviewed.reduce((s,b)=>s+b.endMs-b.startMs,0),elapsed=trackEnd(track)-track.startMs;
    rows.push({label:"Reviewed recording time",value:reportClock(labeled/1000)+" / "+reportClock(elapsed/1000),note:"Unlabeled time remains unknown"});
  }else{
    const candidates=prescription?proposeSegments(w,prescription):[];
    if(candidates.length)facts.push(fact("block-candidates","derived",candidates.length+" source-based block candidates are available. Confirm the actual boundaries in Workout blocks; candidate windows are not counted as executed work."));
    else facts.push(fact("block-unknown","limitation","No reviewed block boundaries. The report will not infer a warm-up, quality effort, recovery or cool-down solely from total pace."));
  }
  const quality=reviewed.filter(b=>b.role==="quality");
  const targets=prescription?.blocks.filter(b=>b.role==="quality")??[];
  if(quality.length){
    const aggregate=quality.map(b=>({window:b,d:rangeDistance(spans,b.startMs,b.endMs)}));
    const elapsed=quality.reduce((s,b)=>s+b.endMs-b.startMs,0),observed=aggregate.reduce((s,b)=>s+b.d.metres,0),supported=aggregate.reduce((s,b)=>s+b.d.coveredMs,0);
    rows.push({label:"Reviewed quality windows",value:quality.length+" labeled windows · "+reportClock(elapsed/1000)+" elapsed",note:"Window count is not a verified repetition count"});
    rows.push({label:"Measured quality distance",value:supported>0?distance(observed,w.sport):"Not recorded",note:pct(Math.min(1,supported/elapsed))+" of labeled elapsed time covered by usable distance"});
    if(targets.length&&targets.every(b=>b.distanceM!==undefined)){
      const expected=targets.reduce((s,b)=>s+b.distanceM!*(b.repetitions??1),0);
      rows.push({label:"Source quality distance",value:distance(expected,w.sport),note:"Excludes between-repetition recovery"});
      if(supported/elapsed>=.99&&f?.gpsSensor!=="suspect"){
        const tolerance=Math.max(P.blockDistanceToleranceM,expected*P.blockDistanceToleranceFraction);
        const delta=observed-expected;
        facts.push(fact("quality-volume","derived","Reviewed quality distance is "+(Math.abs(delta)<=tolerance?"within the descriptive tolerance of":delta<0?"below":"above")+" the source quality-distance target ("+distance(observed,w.sport)+" / "+distance(expected,w.sport)+"). This does not establish the prescribed intensity.",Math.abs(delta)>tolerance?"review":undefined));
      }else facts.push(fact("quality-volume-withheld","limitation","Quality-distance comparison is withheld because recorded coverage is incomplete or GPS was reported suspect."));
    }
    if(targets.length&&targets.every(b=>b.durationSec!==undefined))rows.push({label:"Source quality duration",value:reportClock(targets.reduce((s,b)=>s+b.durationSec!*(b.repetitions??1),0)),note:"Prescribed time; reviewed windows are elapsed, not verified active time"});
  }
  // Explicit numeric HR/power targets only: one quality prescription, and the
  // athlete has reviewed exactly the expected number of windows. The alignment
  // is still descriptive; never resolve race pace from an unvalidated estimate.
  if(targets.length){
    const target=targets.length===1?targets[0].target:undefined;
    if(target&&(target.kind==="heart-rate"||target.kind==="power")&&quality.length===(targets[0].repetitions??1)&&!excluded){
      const isHr=target.kind==="heart-rate",series=isHr?hr:power,trust=isHr?f?.hrSensor!=="suspect":f?.powerSensor!=="suspect";
      const stats=quality.map(b=>sensorWindow(series,b.startMs,b.endMs,target));
      const enough=trust&&stats.every(s=>s.coverage>=P.minTargetCoverage&&s.inRangeFraction!==undefined);
      if(enough){
        tables.push({title:"Explicit source "+(isHr?"HR":"power")+" target",columns:["Reviewed window","Target","Time support","Within range of supported time"],rows:stats.map((s,i)=>[
          String(i+1),target.min+"–"+target.max+(isHr?" bpm":" W"),pct(s.coverage),pct(s.inRangeFraction!)
        ]),note:"Descriptive range occupancy, not a pass/fail judgment. Explicit quantity intervals and short left-hold point-sample estimates are used; missing time is not assumed in or out of range."});
      }else facts.push(fact("numeric-target-withheld","limitation","Numeric target occupancy requires readings not reported unreliable and at least "+pct(P.minTargetCoverage)+" time support in every reviewed quality window."));
    }else facts.push(fact("intensity-unresolved","limitation","Source intensity is symbolic, ambiguous or lacks an aligned numeric HR/power target and reviewed windows. No race pace, threshold, Zone 2 or interval compliance is inferred."));
  }else if(prescription)facts.push(fact("no-quality-target","limitation","No explicit quality-block intensity comparison is available for this source."));
  if(excluded)facts.push(fact("blocks-excluded","limitation","Recorded and athlete-labeled sections are shown for inspection only; the activity remains excluded from plan and progress analysis."));
  else if(planConflict)facts.push(fact("blocks-plan-conflict","limitation","Prescribed-block comparison is withheld until the conflicting or stale plan link is reviewed."));
  return {id:"blocks",title:"Workout blocks and intensity",facts,rows,tables};
}
function terrainSection(w:Workout,track:WorkoutTrack|undefined,q:TrackQualityReport|undefined,f:WorkoutFeedback|undefined):ReportSection{
  if(!track||!q)return {id:"terrain",title:"Terrain and gradient",facts:[fact("terrain-missing","limitation","Raw elevation and distance are needed to classify terrain within the workout.")]};
  const r=terrainAnalysis(track,w.sport,q),s=summarizeTerrain(r);
  if(!s.windows)return {id:"terrain",title:"Terrain and gradient",facts:[fact("terrain-insufficient","limitation","Not enough usable continuous elevation and distance for sustained gradient windows. Unknown terrain is not assumed flat.")]};
  if(f?.gpsSensor==="suspect"&&r.source==="gps-horizontal")return {id:"terrain",title:"Terrain and gradient",facts:[fact("terrain-suspect","limitation","GPS-derived slope is withheld because you reported unreliable GPS.","review")]};
  const facts=[fact("terrain-coverage","derived",distance(s.coveredDistanceM,w.sport)+" of usable terrain windows; "+reportClock(s.coveredSeconds)+" of covered elapsed time. Distance basis: "+(r.source==="gps-horizontal"?"GPS horizontal":"recorded distance (approximate horizontal distance)")+".")];
  if(f?.gpsSensor==="suspect")facts.push(fact("terrain-distance-caution","limitation","Recorded device distance may itself depend on GPS; gradient estimates require review."));
  const rows=s.byDirection.map(d=>({label:d.direction==="level"?"Near-level":text(d.direction),value:distance(d.distanceM,w.sport),note:reportClock(d.seconds)+(d.meanGradePct===undefined?"":" · "+signed(d.meanGradePct,1)+"% mean grade")}));
  if(s.longestUphill)rows.push({label:"Longest continuous climb",value:distance(s.longestUphill.distanceM,w.sport),note:signed(s.longestUphill.meanGradePct,1)+"% mean grade"});
  if(s.steepestUphill)rows.push({label:"Steepest analyzed uphill window",value:signed(s.steepestUphill.gradePct,1)+"%",note:Math.round(s.steepestUphill.distanceM)+" m window"});
  if(s.longestDownhill)rows.push({label:"Longest continuous descent",value:distance(s.longestDownhill.distanceM,w.sport),note:signed(s.longestDownhill.meanGradePct,1)+"% mean grade"});
  if(s.steepestDownhill)rows.push({label:"Steepest analyzed downhill window",value:signed(s.steepestDownhill.gradePct,1)+"%",note:Math.round(s.steepestDownhill.distanceM)+" m window"});
  const reviewed=reviewedWindows(w),tables:ReportTable[]=[];
  if(reviewed.length)tables.push({title:"Terrain inside reviewed blocks",columns:["Role / elapsed boundaries","Analyzed","Uphill","Near-level","Downhill"],rows:reviewed.slice(0,P.maxBlockRows).map(b=>{
    const x=summarizeTerrain(r,b);
    return [roleName[b.role]+" · "+intervalTime(track,b.startMs)+"–"+intervalTime(track,b.endMs),x.windows?distance(x.coveredDistanceM,w.sport):"Insufficient coverage",...x.byDirection.map(d=>x.windows?distance(d.distanceM,w.sport):"—")];
  }),note:"Only full contained terrain windows; unknown and boundary-straddling windows are not assigned."});
  facts.push(fact("terrain-method","limitation","Sustained "+TERRAIN_POLICY.windowM+" m windows (minimum "+TERRAIN_POLICY.minTailM+" m tails) use ±"+TERRAIN_POLICY.flatGradePct+"% descriptive cutoffs. No grade-adjusted pace or weather correction is applied."));
  return {id:"terrain",title:"Terrain and gradient",facts,rows,tables};
}
function recordedMetrics(w:Workout,f:WorkoutFeedback|undefined):ReportRow[]{
  const rows:ReportRow[]=[
    {label:"Recorded duration",value:reportClock(w.durationMin*60),note:"Saved activity total"},
    {label:"Recorded distance",value:w.distanceKm===undefined?"Not recorded":distance(w.distanceKm*1000,w.sport)},
    {label:w.sport==="bike"?"Average speed from totals":"Average pace from totals",value:summaryPace(w),note:"Recorded duration / distance; not inferred moving time"},
  ];
  for(const key of workoutMetricKeys){
    const def=workoutMetricDefinitions[key],n=w[key];
    if(!def.sports.includes(w.sport)||n===undefined)continue;
    const caution=(key.toLowerCase().includes("heartrate")&&f?.hrSensor==="suspect")||(key.toLowerCase().includes("power")&&f?.powerSensor==="suspect");
    rows.push({label:key==="avgCadence"&&w.sport==="run"?"Recorded average cadence / step-rate estimate":def.label,value:n.toFixed(key==="runningStrideLengthM"?2:key==="runningVerticalOscillationCm"?1:0)+" "+def.unit,
      note:caution?"Reported unreliable; original device value retained":key==="avgCadence"&&w.sport==="run"?"Device/aggregate estimate, not raw cadence units":"Saved device or manual summary"});
  }
  return rows;
}

/** Earlier recorded days only; no same-day recovery or later activity is
 * assumed to have happened before the selected workout. */
function recentContext(state:AppState,w:Workout):ReportSection{
  const context=buildTrainingLoadContext(state,w.date),prior=context.recent,from=prior.start;
  const rows:ReportRow[]=[
    {label:"Recorded activity in preceding 7 calendar days",value:prior.sessions+" activities · "+reportClock(prior.minutes*60),note:from+" to the day before this workout; "+prior.recordedDays+"/7 days with records"},
    {label:"Rated session load",value:prior.load===undefined?"Not recorded":prior.load.toFixed(0)+" AU",note:prior.ratedCount+" of "+prior.sessions+" activities rated; "+(prior.minutes?Math.round(prior.ratedMinutes/prior.minutes*100):0)+"% recorded minutes rated"},
  ];
  for(const s of prior.sports){
    if(!s.sessions)continue;
    rows.push({label:names[s.sport],value:s.sessions+" activities · "+reportClock(s.minutes*60),note:s.distanceKm!==undefined?distance(s.distanceKm*1000,s.sport)+" ("+s.distanceCount+"/"+s.sessions+" distances recorded)":"Distance not recorded"});
  }
  if(prior.strengthBlocks){
    const strength=strengthRecordedSummary(state.athlete,prior.start,prior.end);
    rows.push({label:"Strength logged / marked done",value:prior.strengthBlocks+" blocks",note:prior.strengthBookedMinutes+" booked minutes; "+strength.full+" full and "+strength.partial+" partial set logs"});
    if(strength.logged)rows.push({label:"Strength actual duration / sets",value:strength.actualDurationCount?reportClock(strength.actualMinutes*60)+" · "+strength.recordedSets+" set entries":strength.recordedSets+" set entries",note:strength.actualDurationCount+"/"+strength.logged+" durations recorded; separate from endurance session-RPE load"});
  }
  if(context.earlierWeeklyMedianMinutes!==undefined)rows.push({label:"Earlier weekly median recorded time",value:reportClock(context.earlierWeeklyMedianMinutes*60),note:"Four disjoint weeks before the recent seven-day window"});
  const earlierCheck=state.checkIns.filter(x=>x.date>=from&&x.date<w.date).sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(earlierCheck)rows.push({label:"Most recent earlier check-in",value:earlierCheck.date,note:"Fatigue "+earlierCheck.fatigue+"/5 · soreness "+earlierCheck.soreness+"/5 · stress "+earlierCheck.stress+"/5"+(earlierCheck.sleepHours===undefined?"":" · reported sleep "+earlierCheck.sleepHours+" h")});
  const facts=[fact("recent-limit","limitation","This is recorded history, not a complete activity count or a recovery/readiness decision. Missing days do not establish rest. Same-day and later data are not used here.")];
  if(prior.duplicateReview)facts.push(fact("recent-duplicates","limitation","Possible duplicate recordings may inflate earlier volume and load; review the activity log.","review"));
  return {id:"recent-context",title:"Recent recorded training context",rows,facts};
}

/** One deterministic report. It is computed from current inputs, never persisted
 * as a stale conclusion. No clock, network, LLM or state mutation is used. */
export function buildWorkoutReport(state:AppState,schedule:ScheduledSession[],workoutId:string,options:ReportOptions={}):WorkoutReport{
  const w=state.workouts.find(x=>x.id===workoutId);
  if(!w)throw new Error("This activity is no longer available.");
  const excluded=state.insights?.excludedWorkoutIds.includes(w.id)===true;
  const f=feedbackOf(w),p=matchedPlan(state,schedule,w),plan=planSection(w,p,excluded,f);
  const track=validWorkoutTrack(w.track)?w.track:undefined;
  const q=track?analyzeTrackQuality(track,w.sport):undefined;
  const spans=track&&q?distanceSpans(track,w.sport,q):[];
  const hr=track&&q?reportSensorTrack(track,"heartRate",q):{spans:[],points:[]};
  const power=track&&q?reportSensorTrack(track,"watts",q):{spans:[],points:[]};
  const recording=qualitySection(w,track,q,f),blocks=blockSection(w,track,p,spans,hr,power,f,excluded,plan.status==="needs-review"),context=contextSection(w,f,state),terrain=terrainSection(w,track,q,f);
  const sections:ReportSection[]=[plan.section,recording,blocks,terrain,context,fuelSection(state,w,p)];
  if(track&&q)sections.splice(2,0,trackSection(w,track,q,spans,hr,power,f));
  if(!excluded)sections.push(recentContext(state,w));
  sections.push(historicalSection(state,w,options.scanRoutes!==false,excluded));
  const summary:ReportFact[]=[fact("recorded-summary","recorded",names[w.sport]+" · "+reportClock(w.durationMin*60)+(w.distanceKm===undefined?"":" · "+distance(w.distanceKm*1000,w.sport)+" · "+summaryPace(w))+".")];
  const preferred=["execution-conflict","volume-difference","quality-volume","quality-volume-withheld","hrSensor-suspect","gpsSensor-suspect","powerSensor-suspect","hr-disagreement","hr-flagged","quality-flags","block-candidates","stale-block-review","blocks-no-track","conditions-context","fuel-review","terrain-coverage","summary-only"];
  for(const id of preferred){
    const item=sections.flatMap(s=>s.facts).find(x=>x.id===id);
    if(item&&summary.length<7&&(item.id!=="quality-flags"||item.tone==="review"))summary.push(item);
  }
  if(w.rpe!==undefined&&summary.length<7)summary.push(fact("rpe-summary","athlete","Whole-session RPE "+w.rpe+"/10"+(f?.reserve?" · reserve reported for "+text(f.reserveScope??"unknown scope"):"")+"."));
  const questions:{id:string;text:string}[]=feedbackQuestions(w,{matchedPrescription:!!p.session&&!p.stale,qualityBlock:!!p.prescription?.blocks.some(b=>b.role==="quality"),hrFlags:!!q&&countFlags(q,"heartRate")>0,gpsFlags:!!q&&countFlags(q,"gps")>0,powerFlags:!!q&&countFlags(q,"power")>0}).map(id=>({id,text:questionText[id]}));
  if(plan.status==="needs-review")questions.unshift({id:"plan-review",text:"Review the accepted plan link and actual execution before interpreting the workout."});
  if(!excluded&&plan.status!=="needs-review"&&plan.status!=="substitution"&&p.prescription?.blocks.some(b=>b.role==="quality")&&!reviewedWindows(w).some(b=>b.role==="quality"))questions.unshift({id:"block-review",text:"Confirm the actual quality-block boundaries in Workout blocks."});
  return {version:P.version,workoutId:w.id,date:w.date,sport:w.sport,title:p.session?.title??w.benchmark??names[w.sport]+" activity",status:plan.status,headline:plan.headline,summary,metrics:recordedMetrics(w,f),sections,questions:excluded?[]:questions.slice(0,4),methods:[{name:"Workout report",version:P.version},{name:"Recording quality",version:TRACK_QUALITY_POLICY.version},{name:"Terrain",version:TERRAIN_POLICY.version},{name:"Route matching",version:ROUTE_POLICY.version}]};
}
