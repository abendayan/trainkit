import type {AppState,Sport,Workout,CheckIn} from "../types";
import {civilDay,dateString} from "../lib/planner";
import {recoverySources,recoverySeries} from "../lib/recovery";
import type {RecoveryMetricKey,RecoveryPoint} from "../lib/recovery";
import {duplicateCandidates} from "../features/insights/model";

/** Monitoring conventions, not physiological limits or a risk model.
 * A date without a record is unknown, not confirmed rest. */
export const LOAD_POLICY=Object.freeze({version:1,historyDays:35,recentDays:7,baselineWeeks:4,recoveryRecentDays:3,recoveryBaselineDays:28,minRecentObservations:2,minBaselineObservations:7,minDistributionObservations:14});
const P=LOAD_POLICY,DAY=86400000;
const median=(values:number[])=>quantile(values,.5);
function quantile(values:number[],p:number):number{
  const a=[...values].sort((x,y)=>x-y),index=(a.length-1)*p,i=Math.floor(index);
  return a[i]+(a[Math.min(a.length-1,i+1)]-a[i])*(index-i);
}
const validRpe=(w:Workout)=>typeof w.rpe==="number"&&Number.isFinite(w.rpe)&&w.rpe>=0&&w.rpe<=10;
const addDays=(day:string,days:number)=>dateString(civilDay(day)!+days*DAY);
export type LoadSport={sport:Sport;sessions:number;minutes:number;distanceKm?:number;distanceCount:number;ratedCount:number;ratedMinutes:number;load?:number};
export interface LoadWindow {
  start:string;end:string;days:number;recordedDays:number;sessions:number;minutes:number;
  ratedCount:number;ratedMinutes:number;load?:number;strengthBlocks:number;strengthBookedMinutes:number;
  intents:Record<Workout["intent"],number>;hardDays:number;sports:LoadSport[];
  duplicatePairs:number;duplicateReview:boolean;
}
export interface DailyLoad {
  date:string;sessions:number;minutes:number;ratedCount:number;ratedMinutes:number;load?:number;
  strengthBlocks:number;strengthBookedMinutes:number;runKm?:number;runDistanceCount:number;
  hardIntent:boolean;
}
export interface LoadComparison {
  recent:LoadWindow;previous:LoadWindow;baseline:LoadWindow;today:LoadWindow;
  days:DailyLoad[];baselineWeeks:LoadWindow[];sources:string[];source:string;
  excludedCount:number;duplicatePairs:{a:string;b:string;date:string}[];
  earlierWeeklyMedianMinutes?:number;earlierWeeklyMedianRunKm?:number;
  loadChange?:number;loadChangeReason:string;
}
function selectWorkouts(state:AppState,start:string,end:string,source:string){
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]),seen=new Set<string>();
  let excludedCount=0;
  const workouts=state.workouts.filter(w=>{
    if(w.date<start||w.date>end||civilDay(w.date)===null||w.source==="demo"&&source!=="all"&&w.sourceName!==source||source!=="all"&&w.sourceName!==source)return false;
    if(ignored.has(w.id)||seen.has(w.id)){excludedCount++;return false;}
    seen.add(w.id);
    return Number.isFinite(w.durationMin)&&w.durationMin>0;
  });
  return {workouts,excludedCount};
}
function possibleDuplicates(workouts:Workout[]){
  const byDay=new Map<string,Workout[]>();
  for(const w of workouts){const key=w.date+":"+w.sport;const list=byDay.get(key)??[];list.push(w);byDay.set(key,list);}
  let count=0,limited=false;
  const examples:{a:string;b:string;date:string}[]=[];
  for(const group of byDay.values()){
    if(group.length>200){limited=true;continue;}
    const pairs=duplicateCandidates(group);
    count+=pairs.length;
    for(const [a,b] of pairs.slice(0,Math.max(0,40-examples.length)))examples.push({a:a.id,b:b.id,date:a.date});
  }
  return {count,limited,examples};
}
function summarizeSport(workouts:Workout[],sport:Sport):LoadSport{
  const all=workouts.filter(w=>w.sport===sport),distances=all.filter(w=>w.distanceKm!==undefined&&Number.isFinite(w.distanceKm)&&w.distanceKm>0),rated=all.filter(validRpe);
  return {sport,sessions:all.length,minutes:all.reduce((n,w)=>n+w.durationMin,0),
    ...(distances.length?{distanceKm:distances.reduce((n,w)=>n+w.distanceKm!,0)}:{}),distanceCount:distances.length,
    ratedCount:rated.length,ratedMinutes:rated.reduce((n,w)=>n+w.durationMin,0),
    ...(rated.length?{load:rated.reduce((n,w)=>n+w.durationMin*w.rpe!,0)}:{})};
}
function summarize(state:AppState,workouts:Workout[],start:string,end:string):LoadWindow{
  const selected=workouts.filter(w=>w.date>=start&&w.date<=end),rated=selected.filter(validRpe),duplicates=possibleDuplicates(selected);
  const strength=(state.athlete?.strength??[]).filter(s=>s.status==="done"&&s.date>=start&&s.date<=end);
  const intents:LoadWindow["intents"]={easy:0,moderate:0,hard:0,unspecified:0};
  for(const w of selected)intents[w.intent]++;
  return {start,end,days:Math.round((civilDay(end)!-civilDay(start)!)/DAY)+1,
    recordedDays:new Set(selected.map(w=>w.date)).size,sessions:selected.length,minutes:selected.reduce((n,w)=>n+w.durationMin,0),
    ratedCount:rated.length,ratedMinutes:rated.reduce((n,w)=>n+w.durationMin,0),...(rated.length?{load:rated.reduce((n,w)=>n+w.durationMin*w.rpe!,0)}:{}),
    strengthBlocks:strength.length,strengthBookedMinutes:strength.reduce((n,s)=>n+s.durationMin,0),intents,
    hardDays:new Set(selected.filter(w=>w.intent==="hard").map(w=>w.date)).size,sports:(["run","bike","swim"] as const).map(s=>summarizeSport(selected,s)),
    duplicatePairs:duplicates.count,duplicateReview:duplicates.count>0||duplicates.limited};
}
/** Bounded recorded-only civil-date summary for calendar-week coaching. */
export function buildRecordedLoadWindow(state:AppState,start:string,end:string):LoadWindow{
  const first=civilDay(start),last=civilDay(end);
  if(first===null||last===null||last<first||last-first>6*DAY)throw new Error("Choose a valid recorded window of at most seven days.");
  return summarize(state,selectWorkouts(state,start,end,"all").workouts,start,end);
}
/** Previous seven complete calendar days, disjoint prior seven, and four
 * baseline weeks before the recent period. Today is displayed separately.
 * No planned minutes, imputed effort, ACWR, or estimated injury probability. */
export function buildTrainingLoadContext(state:AppState,asOf:string,source="all"):LoadComparison{
  if(civilDay(asOf)===null)throw new Error("Invalid training context date.");
  const start=addDays(asOf,-35),selection=selectWorkouts(state,start,asOf,source);
  const workouts=selection.workouts,window=(a:number,b:number)=>summarize(state,workouts,addDays(asOf,a),addDays(asOf,b));
  const recent=window(-7,-1),previous=window(-14,-8),baseline=window(-35,-8),today=window(0,0);
  const baselineWeeks=Array.from({length:4},(_,i)=>window(-35+i*7,-29+i*7));
  const days=Array.from({length:36},(_,i)=>{
    const date=addDays(asOf,i-35),selected=workouts.filter(w=>w.date===date),rated=selected.filter(validRpe),run=summarizeSport(selected,"run");
    const strength=(state.athlete?.strength??[]).filter(s=>s.date===date&&s.status==="done");
    return {date,sessions:selected.length,minutes:selected.reduce((n,w)=>n+w.durationMin,0),
      ratedCount:rated.length,ratedMinutes:rated.reduce((n,w)=>n+w.durationMin,0),
      ...(rated.length?{load:rated.reduce((n,w)=>n+w.durationMin*w.rpe!,0)}:{}),
      strengthBlocks:strength.length,strengthBookedMinutes:strength.reduce((n,s)=>n+s.durationMin,0),
      runKm:run.distanceKm,runDistanceCount:run.distanceCount,hardIntent:selected.some(w=>w.intent==="hard")};
  });
  // If a whole earlier week has no recorded activity, it cannot be treated as
  // a documented zero-load week. Report coverage, not an invented baseline.
  const validWeeks=baselineWeeks.every(w=>w.sessions>0&&!w.duplicateReview);
  const runWeeks=baselineWeeks.map(w=>w.sports.find(s=>s.sport==="run")!);
  const canCompare=recent.sessions>0&&previous.sessions>0&&recent.ratedCount===recent.sessions&&previous.ratedCount===previous.sessions&&!recent.duplicateReview&&!previous.duplicateReview;
  const loadChangeReason=canCompare?"Difference between recorded session-RPE totals; all recorded activities in both periods are rated.":"Comparison withheld: both periods need recorded activities, complete RPE coverage and no unresolved duplicate candidates.";
  return {recent,previous,baseline,today,days,baselineWeeks,source,sources:[...new Set(state.workouts.filter(w=>w.date<=asOf).map(w=>w.sourceName))].sort(),
    excludedCount:selection.excludedCount,duplicatePairs:possibleDuplicates(workouts).examples,
    ...(validWeeks?{earlierWeeklyMedianMinutes:median(baselineWeeks.map(w=>w.minutes))}:{}),
    ...(validWeeks&&runWeeks.every(w=>w.sessions>0&&w.distanceCount===w.sessions)?{earlierWeeklyMedianRunKm:median(runWeeks.map(w=>w.distanceKm!))}:{}),
    ...(canCompare?{loadChange:recent.load!-previous.load!}:{}),loadChangeReason};
}

export type SubjectiveKey="fatigue"|"stress"|"soreness"|"sleepQuality"|"mood"|"motivation";
export type ContextMetricKey=RecoveryMetricKey|SubjectiveKey;
export interface PersonalObservation {
  key:ContextMetricKey;source:string;latest?:RecoveryPoint;
  recentStart:string;recentEnd:string;baselineStart:string;baselineEnd:string;
  recentDays:number;baselineDays:number;recentMedian?:number;baselineMedian?:number;difference?:number;
  baselineQ1?:number;baselineQ3?:number;
  status:"comparable"|"stale"|"insufficient";reason:string;
}
/** Two nonoverlapping date windows. Baseline never uses the current/recent
 * observations. A central range is descriptive distribution, not a normal
 * health range. Comparisons remain separate for every metric and source. */
export function personalObservation(points:RecoveryPoint[],key:ContextMetricKey,source:string,asOf:string):PersonalObservation{
  if(civilDay(asOf)===null)throw new Error("Invalid recovery context date.");
  const recentStart=addDays(asOf,1-P.recoveryRecentDays),baselineStart=addDays(recentStart,-P.recoveryBaselineDays),baselineEnd=addDays(recentStart,-1);
  const ordered=[...new Map(points.filter(p=>civilDay(p.date)!==null&&p.date<=asOf&&Number.isFinite(p.value)).map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const latest=ordered.at(-1),recent=ordered.filter(p=>p.date>=recentStart).map(p=>p.value),baseline=ordered.filter(p=>p.date>=baselineStart&&p.date<=baselineEnd).map(p=>p.value);
  const result:PersonalObservation={key,source,latest,recentStart,recentEnd:asOf,baselineStart,baselineEnd,recentDays:recent.length,baselineDays:baseline.length,
    ...(recent.length?{recentMedian:median(recent)}:{}),...(baseline.length>=P.minBaselineObservations?{baselineMedian:median(baseline)}:{}),
    ...(baseline.length>=P.minDistributionObservations?{baselineQ1:quantile(baseline,.25),baselineQ3:quantile(baseline,.75)}:{}),
    status:"insufficient",reason:"Need at least two observed recent days and seven earlier baseline days."};
  if(!latest||latest.date<addDays(asOf,-1)){
    result.status=latest?"stale":"insufficient";result.reason=latest?"Latest reading is older than yesterday; no current comparison.":"No recorded readings.";return result;
  }
  if(recent.length<P.minRecentObservations||baseline.length<P.minBaselineObservations)return result;
  result.status="comparable";result.difference=result.recentMedian!-result.baselineMedian!;
  result.reason="Median of recorded recent days versus a separate 28-day baseline; missing days are excluded.";
  return result;
}
export interface RecoveryReviewItem {
  id:string;kind:"reported"|"comparison"|"coverage";text:string;
}
export interface RecoveryContext {
  version:1;asOf:string;load:LoadComparison;metrics:PersonalObservation[];subjective:PersonalObservation[];
  review:RecoveryReviewItem[];checkin?:CheckIn;contextNotes:{date:string;kind:string;notes:string}[];
}
const labels:Record<ContextMetricKey,string>={sleep:"Sleep duration",restingHeartRate:"Resting heart rate",hrv:"HRV SDNN",fatigue:"Fatigue",stress:"Stress",soreness:"Soreness",sleepQuality:"Sleep quality",mood:"Mood",motivation:"Motivation"};
const adverseHigher=new Set<ContextMetricKey>(["restingHeartRate","fatigue","stress","soreness"]);
export function buildRecoveryContext(state:AppState,asOf:string,source="all"):RecoveryContext{
  const load=buildTrainingLoadContext(state,asOf,source);
  const checks=[...new Map(state.checkIns.filter(c=>c.date<=asOf&&civilDay(c.date)!==null).map(c=>[c.date,c])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const metrics=(["sleep","restingHeartRate","hrv"] as const).flatMap(key=>recoverySources(state,key).map(s=>personalObservation(recoverySeries(state,key,s),key,s,asOf)));
  const subjective=(["fatigue","stress","soreness","sleepQuality","mood","motivation"] as const).map(key=>personalObservation(checks.flatMap(c=>c[key]===undefined?[]:[{date:c.date,value:c[key]!}]),key,"Manual check-in",asOf));
  const recentChecks=checks.filter(c=>c.date>=addDays(asOf,-2)),review:RecoveryReviewItem[]=[];
  for(const c of recentChecks.slice(-3).reverse()){
    if(c.illness===true)review.push({id:"illness:"+c.date,kind:"reported",text:"Feeling unwell was reported on "+c.date+". Review current symptoms before interpreting training tolerance."});
    if(c.pain!==undefined&&c.pain>0)review.push({id:"pain:"+c.date,kind:"reported",text:"Pain "+c.pain+"/10 was reported on "+c.date+". This is a recorded report, not a diagnosis or assumption that it persists."});
  }
  // Only flag movement outside the athlete's own central observed range after
  // enough baseline observations. Do not collapse signals or infer causation.
  for(const v of [...metrics,...subjective]){
    if(v.status!=="comparable"||v.baselineQ1===undefined||v.baselineQ3===undefined||v.recentMedian===undefined||v.baselineQ1===v.baselineQ3)continue;
    const outside=adverseHigher.has(v.key)?v.recentMedian>v.baselineQ3:v.recentMedian<v.baselineQ1;
    if(outside)review.push({id:v.key+":"+v.source,kind:"comparison",text:labels[v.key]+" recent median is "+(adverseHigher.has(v.key)?"above":"below")+" the earlier central observed range ("+v.source+"). Review alongside conditions and how you feel; this is not a readiness cutoff."});
  }
  if(load.recent.duplicateReview||load.previous.duplicateReview)review.push({id:"duplicate-load",kind:"coverage",text:"Possible duplicate workout recordings need review in Progress; load changes may be inflated."});
  if(load.recent.sessions&&load.recent.ratedCount<load.recent.sessions)review.push({id:"rpe-coverage",kind:"coverage",text:(load.recent.sessions-load.recent.ratedCount)+" recent recorded activities have no RPE. Internal load is partial."});
  if(!checks.some(c=>c.date===asOf))review.push({id:"today-checkin",kind:"coverage",text:"No check-in recorded for today. Current subjective recovery is unknown."});
  const contextNotes=(state.athlete?.context??[]).filter(c=>c.date>=addDays(asOf,-6)&&c.date<=asOf).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20).map(c=>({date:c.date,kind:c.kind,notes:c.notes}));
  return {version:P.version,asOf,load,metrics,subjective,review,checkin:checks.find(c=>c.date===asOf),contextNotes};
}
