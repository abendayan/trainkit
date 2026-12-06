import type {AppState,ScheduledSession,Sport,Workout} from "../types";
import type {StrengthBooking} from "../features/athlete/model";
import type {StrengthRoutine,StrengthEmphasis} from "./strengthTraining";
import {buildSchedule,civilDay,dateString} from "../lib/planner";
import {completionIndex} from "../lib/sessionCompletion";
import {applyAlternatives} from "../features/planning/model";
import {effectivePrescription,duplicateCandidates} from "../features/insights/model";

/** Civil-day review conventions, not measured recovery intervals. */
export const CONCURRENT_POLICY=Object.freeze({version:1,recentDays:7,upcomingDays:7,adjacentDays:1,maxReviewRows:24});
const P=CONCURRENT_POLICY,DAY=86400000;
const add=(date:string,n:number)=>dateString(civilDay(date)!+n*DAY);
const delta=(a:string,b:string)=>(civilDay(a)!-civilDay(b)!)/DAY;
const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const validRpe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=10;
export type Demand="demanding"|"easy"|"unknown";
export type ConcurrentEndurance={
  id:string;date:string;sport:Sport;title:string;kind:"recorded"|"planned";
  demand:Demand;basis:string;minutes?:number;distanceKm?:number;
};
export type ConcurrentStrength={
  id:string;date:string;title:string;kind:"logged"|"marked-done"|"planned";emphasis:StrengthEmphasis;
  emphasisBasis:"reported"|"prescribed"|"unknown";bookedMinutes:number;actualMinutes?:number;rpe?:number;setEntries:number;
};
export type ConcurrentReview={
  id:string;kind:"strength-endurance"|"endurance-endurance";
  firstId:string;secondId:string;firstDate:string;secondDate:string;
  text:string;uncertain:boolean;firstKind:ConcurrentEndurance["kind"]|ConcurrentStrength["kind"];
  secondKind:ConcurrentEndurance["kind"];
};
export type ConcurrentDay={
  date:string;endurance:ConcurrentEndurance[];strength:ConcurrentStrength[];
  unresolvedPlans:string[];duplicateReview:boolean;
};
export type ConcurrentContext={
  version:1;asOf:string;days:ConcurrentDay[];reviews:ConcurrentReview[];
  totalReviews:number;reviewScanLimited:boolean;recent:{
    start:string;end:string;enduranceMinutes:number;enduranceSessions:number;
    sports:{sport:Sport;sessions:number;minutes:number;distanceKm?:number;distanceCount:number}[];
    strengthLogged:number;strengthMarkedDone:number;strengthBookedMinutes:number;strengthActualMinutes?:number;
    strengthDurationCount:number;strengthSetEntries:number;strengthRpeLoad?:number;strengthRatedCount:number;bothDays:number;
    duplicateReviewDays:number;
  };upcoming:{start:string;end:string;plannedEndurance:number;plannedStrength:number;unresolvedPlans:number;unknownEnduranceDuration:number};
};
export const emphasisLabels:Record<StrengthEmphasis,string>={upper:"Upper body",lower:"Lower body",full:"Full body",unknown:"Focus unknown"};
const demandingPurposes=new Set(["threshold","marathon-pace","vo2max","intervals","race","long","medium-long","strides"]);
const easyPurposes=new Set(["easy","recovery","aerobic","run-walk","technique"]);
export function plannedEnduranceDemand(state:AppState,s:ScheduledSession):{demand:Demand;basis:string}{
  const purpose=(effectivePrescription(state,s)?.prescription??s.prescription);
  const effort=state.planning?.sessionEffort?.[s.id];
  if(effort==="hard"||effort==="moderate")return {demand:"demanding",basis:"Saved "+effort+" session intent"};
  if(purpose&&(demandingPurposes.has(purpose.purpose)||purpose.blocks.some(b=>b.role==="quality")))
    return {demand:"demanding",basis:"Source "+purpose.purpose.replace(/-/g," ")+" or quality work"};
  if(effort==="easy"||purpose&&easyPurposes.has(purpose.purpose))return {demand:"easy",basis:effort==="easy"?"Saved easy intent":"Source "+purpose!.purpose.replace(/-/g," ")};
  if(s.progression==="skills")return {demand:"unknown",basis:"Skills lesson; physical demand not established"};
  return {demand:"unknown",basis:"Source demand not established"};
}
function actualEndurance(w:Workout):ConcurrentEndurance{
  return {id:w.id,date:w.date,sport:w.sport,title:w.benchmark??({run:"Run",bike:"Ride",swim:"Swim"}[w.sport]),kind:"recorded",
    demand:w.intent==="hard"||w.intent==="moderate"?"demanding":w.intent==="easy"?"easy":"unknown",basis:"Recorded "+w.intent+" intention; actual intensity not inferred",
    minutes:w.durationMin,...(positive(w.distanceKm)?{distanceKm:w.distanceKm}:{})};
}
function plannedEndurance(state:AppState,s:ScheduledSession):ConcurrentEndurance{
  return {id:s.id,date:s.date,sport:s.sport,title:s.title,kind:"planned",...plannedEnduranceDemand(state,s),
    ...(positive(s.durationMin)?{minutes:s.durationMin}:{}),...(positive(s.distanceKm)?{distanceKm:s.distanceKm}:{})};
}
function bookingRow(b:StrengthBooking):ConcurrentStrength{
  const log=b.status==="done"?b.log:undefined;
  // An authored focus is not a measured anatomical demand. Partial work
  // and modified setups do not establish the actual performed focus.
  const emphasis=log?.emphasis??(b.status==="planned"?b.routine?.emphasis:undefined)??"unknown";
  return {id:b.id,date:b.date,title:b.routine?.name??"Strength foundations",
    kind:b.status==="planned"?"planned":log?"logged":"marked-done",emphasis,
    emphasisBasis:log?.emphasis?"reported":b.status==="planned"&&b.routine?.emphasis?"prescribed":"unknown",
    bookedMinutes:b.durationMin,...(positive(log?.durationMin)?{actualMinutes:log.durationMin}:{}),
    ...(validRpe(log?.sessionRpe)?{rpe:log.sessionRpe}:{}),
    setEntries:log?.exercises.reduce((n,e)=>n+e.sets.length,0)??0};
}
/** Use the same source/substitution schedule and completion projection as Today.
 * No original or moved session is inserted as a second planned workout. */
export function concurrentSchedule(state:AppState){
  return applyAlternatives(buildSchedule(state.enrollments,state.overrides,state.personalPlans),state.planning,state.personalPlans);
}
function isOverlap(focus:StrengthEmphasis,sport:Sport){
  // Broad emphasis labels are not anatomical exercise analysis. Swimming
  // primarily prompts review for upper/full-body work; kick-dominant
  // sessions may still overlap with lower work and need manual judgment.
  return focus==="unknown"||focus==="full"||(sport==="swim"?focus==="upper":focus==="lower");
}
function relative(a:string,b:string){
  const d=delta(a,b);return d===0?"same calendar day":d<0?"the preceding calendar day":"the following calendar day";
}
export function strengthEnduranceReview(s:ConcurrentStrength,e:ConcurrentEndurance):ConcurrentReview|undefined{
  if(Math.abs(delta(s.date,e.date))>P.adjacentDays||!isOverlap(s.emphasis,e.sport)||e.demand!=="demanding")return;
  // Historical pairings are descriptive, not an intervention target.
  if(s.kind!=="planned"&&e.kind!=="planned")return;
  const uncertain=s.emphasis==="unknown";
  return {id:"strength:"+encodeURIComponent(s.id)+":"+e.kind+":"+encodeURIComponent(e.id),kind:"strength-endurance",firstId:s.id,secondId:e.id,firstDate:s.date,secondDate:e.date,
    firstKind:s.kind,secondKind:e.kind,uncertain,
    text:s.title+" ("+emphasisLabels[s.emphasis]+", "+s.kind+") and "+e.title+" ("+e.kind+"; "+e.basis+") fall on "+relative(s.date,e.date)+" relative to the endurance session. "+
      (uncertain?"Confirm the strength focus and timing before adding workload.":"Review which session has priority and how the two are spaced before adding workload.")+" Actual hours between sessions are unknown."};
}
function enduranceReview(a:ConcurrentEndurance,b:ConcurrentEndurance):ConcurrentReview|undefined{
  if(a.id===b.id&&a.kind===b.kind||Math.abs(delta(a.date,b.date))>P.adjacentDays||a.demand!=="demanding"||b.demand!=="demanding"||
    a.kind!=="planned"&&b.kind!=="planned")return;
  // Multisport and same-sport demanding combinations are both reviewable,
  // including authored bricks. Never infer that a brick should be separated.
  return {id:"endurance:"+a.kind+":"+encodeURIComponent(a.id)+":"+b.kind+":"+encodeURIComponent(b.id),kind:"endurance-endurance",firstId:a.id,secondId:b.id,firstDate:a.date,secondDate:b.date,
    firstKind:a.kind,secondKind:b.kind,uncertain:false,
    text:a.title+" ("+a.kind+") and "+b.title+" ("+b.kind+") are both marked demanding and fall on "+relative(a.date,b.date)+" relative to the second session. Review the combined demand and source intent; a deliberate double or brick may be appropriate. Date proximity alone is not proof of interference."};
}
function dayRows(state:AppState,schedule:ScheduledSession[],start:string,end:string,today:string){
  if([start,end,today].some(x=>civilDay(x)===null)||start>end)throw new Error("Invalid concurrent-training date range.");
  const rows=new Map<string,ConcurrentDay>(),length=Math.round(delta(end,start))+1;
  if(length>366)throw new Error("Concurrent-training range is too large.");
  for(let i=0;i<length;i++){const date=add(start,i);rows.set(date,{date,endurance:[],strength:[],unresolvedPlans:[],duplicateReview:false});}
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]),seen=new Set<string>(),byDay=new Map<string,Workout[]>();
  for(const w of state.workouts){
    const r=rows.get(w.date);
    if(!r||w.date>today||seen.has(w.id)||ignored.has(w.id)||!positive(w.durationMin))continue;
    seen.add(w.id);r.endurance.push(actualEndurance(w));
    const same=byDay.get(w.date)??[];same.push(w);byDay.set(w.date,same);
  }
  for(const [date,workouts] of byDay){rows.get(date)!.duplicateReview=workouts.length>200||duplicateCandidates(workouts).length>0;}
  const candidates=schedule.filter(s=>s.date>=today&&rows.has(s.date)&&!s.beforeContinuation);
  const linkedWorkoutIds=new Set((state.insights?.matches??[]).map(m=>m.workoutId));
  const completion=completionIndex(state,candidates,today);
  for(const s of candidates){
    const r=rows.get(s.date)!;const c=completion.get(s.id);
    if(c?.kind==="planned"){
      // An unlinked same-day same-sport activity may already be the planned
      // workout. Do not imply two separate demands before match review.
      if(r.endurance.some(e=>e.kind==="recorded"&&e.sport===s.sport&&!linkedWorkoutIds.has(e.id)))
        r.unresolvedPlans.push(s.title+" · possible same-day recording; confirm the link");
      else r.endurance.push(plannedEndurance(state,s));
    }
    else if(c&&c.kind!=="linked-full"&&c.kind!=="manual-done"&&c.kind!=="skipped")r.unresolvedPlans.push(s.title+" · "+c.kind);
    else if(c?.kind==="manual-done"&&!c.workout)r.unresolvedPlans.push(s.title+" · marked done without included recording");
  }
  const strengthSeen=new Set<string>();
  for(const b of state.athlete?.strength??[]){
    const r=rows.get(b.date);
    if(!r||strengthSeen.has(b.id)||b.status==="skipped"||b.status==="done"&&b.date>today||b.status==="planned"&&b.date<today)continue;
    strengthSeen.add(b.id);r.strength.push(bookingRow(b));
  }
  for(const r of rows.values()){
    r.endurance.sort((a,b)=>a.kind.localeCompare(b.kind)||a.sport.localeCompare(b.sport)||a.id.localeCompare(b.id));
    r.strength.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));r.unresolvedPlans.sort();
  }
  return [...rows.values()];
}
export function buildConcurrentContext(state:AppState,schedule:ScheduledSession[],today:string):ConcurrentContext{
  if(civilDay(today)===null)throw new Error("Invalid concurrent-training date.");
  const start=add(today,-P.recentDays),end=add(today,P.upcomingDays-1);
  const days=dayRows(state,schedule,start,end,today),reviews:ConcurrentReview[]=[];
  // Only pair neighbors in the bounded date window; keep visible review
  // counts separate from the number of rows displayed.
  let totalReviews=0,reviewScanLimited=false,checks=0;
  const push=(r:ConcurrentReview|undefined)=>{if(r){totalReviews++;if(reviews.length<P.maxReviewRows)reviews.push(r);}};
  scan:for(let i=P.recentDays-1;i<days.length;i++){
    const d=days[i],neighbors=days.slice(Math.max(0,i-1),i+2);
    for(const s of d.strength)for(const other of neighbors)for(const e of other.endurance){if(++checks>20000){reviewScanLimited=true;break scan;}push(strengthEnduranceReview(s,e));}
    for(let j=i;j<=Math.min(days.length-1,i+1);j++){
      for(let a=0;a<d.endurance.length;a++){
        const other=days[j];
        for(let b=j===i?a+1:0;b<other.endurance.length;b++){if(++checks>20000){reviewScanLimited=true;break scan;}push(enduranceReview(d.endurance[a],other.endurance[b]));}
      }
    }
  }
  const past=days.filter(d=>d.date<today),up=days.filter(d=>d.date>=today),actual=past.flatMap(d=>d.endurance.filter(e=>e.kind==="recorded")),strength=past.flatMap(d=>d.strength.filter(s=>s.kind!=="planned"));
  const durations=strength.filter(s=>s.actualMinutes!==undefined),rated=durations.filter(s=>s.rpe!==undefined);
  const sports=(["run","bike","swim"] as const).map(sport=>{
    const list=actual.filter(e=>e.sport===sport),known=list.filter(e=>e.distanceKm!==undefined);
    return {sport,sessions:list.length,minutes:list.reduce((n,e)=>n+e.minutes!,0),...(known.length?{distanceKm:known.reduce((n,e)=>n+e.distanceKm!,0)}:{}),distanceCount:known.length};
  });
  return {version:P.version,asOf:today,days,reviews,totalReviews,reviewScanLimited,recent:{
    start,end:add(today,-1),enduranceMinutes:actual.reduce((n,e)=>n+e.minutes!,0),enduranceSessions:actual.length,sports,
    strengthLogged:strength.filter(s=>s.kind==="logged").length,strengthMarkedDone:strength.filter(s=>s.kind==="marked-done").length,
    strengthBookedMinutes:strength.reduce((n,s)=>n+s.bookedMinutes,0),...(durations.length?{strengthActualMinutes:durations.reduce((n,s)=>n+s.actualMinutes!,0)}:{}),
    strengthDurationCount:durations.length,strengthSetEntries:strength.reduce((n,s)=>n+s.setEntries,0),
    ...(rated.length?{strengthRpeLoad:rated.reduce((n,s)=>n+s.actualMinutes!*s.rpe!,0)}:{}),strengthRatedCount:rated.length,
    bothDays:past.filter(d=>d.endurance.some(e=>e.kind==="recorded")&&d.strength.some(s=>s.kind!=="planned")).length,
    duplicateReviewDays:past.filter(d=>d.duplicateReview).length},
    upcoming:{start:today,end,plannedEndurance:up.flatMap(d=>d.endurance).filter(e=>e.kind==="planned").length,plannedStrength:up.flatMap(d=>d.strength).filter(s=>s.kind==="planned").length,
      unresolvedPlans:up.reduce((n,d)=>n+d.unresolvedPlans.length,0),unknownEnduranceDuration:up.flatMap(d=>d.endurance).filter(e=>e.kind==="planned"&&e.minutes===undefined).length}};
}
/** Check a hypothetical strength booking against current endurance evidence.
 * This is used before suggesting higher strength targets, not to change the
 * existing prescription or decide that a workout is safe. */
export function strengthCalendarReview(state:AppState,routine:StrengthRoutine,date:string,today:string,schedule=concurrentSchedule(state)):ConcurrentReview[]{
  if(civilDay(date)===null||civilDay(today)===null||date<today)return [];
  const days=dayRows(state,schedule,add(date,-1),add(date,1),today);
  const s:ConcurrentStrength={id:"preview:"+routine.id,date,title:routine.name,kind:"planned",emphasis:routine.emphasis??"unknown",
    emphasisBasis:routine.emphasis?"prescribed":"unknown",bookedMinutes:0,setEntries:0};
  const result:ConcurrentReview[]=[];
  for(const d of days)for(const e of d.endurance){
    const review=strengthEnduranceReview(s,e);
    if(review)result.push(review);
    if(result.length>=P.maxReviewRows)return result;
  }
  return result;
}
