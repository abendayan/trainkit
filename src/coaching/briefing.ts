import type {AppState,ScheduledSession} from "../types";
import {civilDay,dateString} from "../lib/planner";
import {getWeekStart} from "../lib/week";
import {completionIndex} from "../lib/sessionCompletion";
import type {CompletionKind} from "../lib/sessionCompletion";
import {buildRecordedLoadWindow,buildRecoveryContext} from "./trainingContext";
import type {LoadWindow} from "./trainingContext";
import {buildConcurrentContext} from "./concurrentTraining";
import type {ConcurrentDay,ConcurrentReview} from "./concurrentTraining";
import {evaluateCoachingRules,pendingCoachingRules} from "./rules";
import type {CoachingRecommendation} from "./rules";
import {dueJournalReviews} from "./journal";
import type {JournalEvidence} from "./journal";
import {structuredFuel,fuelPlanCurrent,fuelTotals} from "./fueling";

/** Orchestration conventions, not physiological thresholds. */
export const BRIEFING_POLICY=Object.freeze({version:1,reportDays:3,maxReports:3,maxHighlights:4,weeklyReviewDay:5});
const DAY=86400000,P=BRIEFING_POLICY;
const add=(d:string,n:number)=>dateString(civilDay(d)!+n*DAY);
const round=(n:number)=>Math.round(n*10)/10;
const unique=<T extends {id:string}>(list:T[])=>[...new Map(list.map(x=>[x.id,x])).values()];
export interface BriefingDay extends ConcurrentDay{
  preparations:{sessionId:string;status:"not-recorded"|"needs-review"|"saved";carbsGph?:number;fluidMlph?:number}[];
}
export interface WeeklyReview {
  start:string;end:string;partialDay:boolean;
  recorded:LoadWindow;prior:LoadWindow;
  completion:Record<CompletionKind,number>;
  pastUnconfirmed:number;
  strength:{logged:number;markedDone:number;actualMinutes?:number;durationCount:number;setEntries:number};
}
export interface CoachingBriefing {
  version:1;date:string;today:BriefingDay;tomorrow:BriefingDay;
  reviewItems:ReturnType<typeof buildRecoveryContext>["review"];
  checkin:ReturnType<typeof buildRecoveryContext>["checkin"];
  recommendations:CoachingRecommendation[];pendingCount:number;dueCount:number;
  conflicts:ConcurrentReview[];conflictScanLimited:boolean;
  week:WeeklyReview;friday:WeeklyReview;fridayDue:boolean;weekEnd:string;
  remaining:{endurance:number;strength:number;unknownDuration:number;needsReview:number};
  reportIds:string[];recentReportCount:number;
}
function weeklyReview(state:AppState,schedule:ScheduledSession[],start:string,end:string,today:string):WeeklyReview{
  const recorded=buildRecordedLoadWindow(state,start,end);
  const prior=buildRecordedLoadWindow(state,add(start,-7),add(end,-7));
  const sessions=schedule.filter(s=>!s.beforeContinuation&&s.date>=start&&s.date<=end);
  const outcomes=completionIndex(state,sessions,end);
  const completion:WeeklyReview["completion"]={planned:0,"manual-done":0,"linked-full":0,partial:0,substitution:0,"skills-review":0,"needs-review":0,skipped:0};
  let pastUnconfirmed=0;
  for(const s of sessions){
    const kind=outcomes.get(s.id)?.kind;
    if(!kind)continue;
    completion[kind]++;
    if(kind==="planned"&&s.date<today)pastUnconfirmed++;
  }
  const strength=unique((state.athlete?.strength??[]).filter(b=>b.date>=start&&b.date<=end&&b.status==="done"));
  const logged=strength.filter(b=>!!b.log),durations=logged.flatMap(b=>b.log?.durationMin===undefined?[]:[b.log.durationMin]);
  return {start,end,partialDay:end===today,recorded,prior,completion,pastUnconfirmed,
    strength:{logged:logged.length,markedDone:strength.length-logged.length,durationCount:durations.length,
      ...(durations.length?{actualMinutes:durations.reduce((a,b)=>a+b,0)}:{}),
      setEntries:logged.reduce((n,b)=>n+(b.log?.exercises.reduce((m,e)=>m+e.sets.length,0)??0),0)}};
}
export function recentReportCandidates(state:AppState,today:string){
  if(civilDay(today)===null)throw new Error("Invalid coaching date.");
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  return unique(state.workouts.filter(w=>w.date>=add(today,1-P.reportDays)&&w.date<=today&&!excluded.has(w.id)&&Number.isFinite(w.durationMin)&&w.durationMin>0))
    .sort((a,b)=>b.date.localeCompare(a.date)||(b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id));
}
function prepareDay(state:AppState,schedule:ScheduledSession[],day:ConcurrentDay):BriefingDay{
  const byId=new Map(schedule.map(s=>[s.id,s]));
  return {...day,preparations:day.endurance.filter(e=>e.kind==="planned").map(e=>{
    const s=byId.get(e.id),plan=structuredFuel(state.athlete?.fuel??[],{kind:"plan",id:e.id});
    if(!plan||!s)return {sessionId:e.id,status:"not-recorded" as const};
    if(!fuelPlanCurrent(plan,s))return {sessionId:e.id,status:"needs-review" as const};
    const totals=fuelTotals(plan);
    return {sessionId:e.id,status:"saved" as const,carbsGph:totals.carbsG.perHour,fluidMlph:totals.fluidMl.perHour};
  })};
}
/** Pure local projection; tomorrow uses today's evidence, not predicted measurements. */
export function buildCoachingBriefing(state:AppState,schedule:ScheduledSession[],today:string,recommendations=evaluateCoachingRules(state,schedule,today)):CoachingBriefing{
  const stamp=civilDay(today);
  if(stamp===null)throw new Error("Invalid coaching date.");
  const tomorrow=add(today,1),weekStart=getWeekStart(today,state.profile.weekStartsOn??1),weekEnd=add(weekStart,6);
  const friday=add(today,-((new Date(stamp).getUTCDay()-P.weeklyReviewDay+7)%7));
  const fridayStart=getWeekStart(friday,state.profile.weekStartsOn??1);
  const week=weeklyReview(state,schedule,weekStart,today,today);
  const recovery=buildRecoveryContext(state,today),combined=buildConcurrentContext(state,schedule,today);
  const days=combined.days.filter(d=>d.date>=today&&d.date<=weekEnd);
  const pending=pendingCoachingRules(recommendations);
  const highlights=recommendations.filter(r=>!r.reviewed||r.ruleId==="symptoms").slice(0,P.maxHighlights);
  const recent=recentReportCandidates(state,today);
  return {version:P.version,date:today,
    today:prepareDay(state,schedule,combined.days.find(d=>d.date===today)!),
    tomorrow:prepareDay(state,schedule,combined.days.find(d=>d.date===tomorrow)!),
    reviewItems:recovery.review,checkin:recovery.checkin,recommendations:highlights,pendingCount:pending.length,dueCount:dueJournalReviews(state,today).length,
    conflicts:combined.reviews.filter(r=>[r.firstDate,r.secondDate].some(d=>d===today||d===tomorrow)),conflictScanLimited:combined.reviewScanLimited||combined.totalReviews>combined.reviews.length,
    week,friday:friday===today?week:weeklyReview(state,schedule,fridayStart,friday,today),fridayDue:friday===today,weekEnd,
    remaining:{endurance:days.flatMap(d=>d.endurance).filter(e=>e.kind==="planned").length,
      strength:days.flatMap(d=>d.strength).filter(s=>s.kind==="planned").length,
      unknownDuration:days.flatMap(d=>d.endurance).filter(e=>e.kind==="planned"&&e.minutes===undefined).length,
      needsReview:days.reduce((n,d)=>n+d.unresolvedPlans.length,0)},
    reportIds:recent.slice(0,P.maxReports).map(w=>w.id),recentReportCount:recent.length};
}
export function briefingEvidence(b:CoachingBriefing,kind:"daily"|"weekly"):JournalEvidence[]{
  const evidence=(source:JournalEvidence["source"],label:string,text:string):JournalEvidence=>({source,label:label.slice(0,200),text:text.slice(0,2000),methodVersion:P.version});
  const rows:JournalEvidence[]=[];
  if(kind==="daily"){
    for(const d of [b.today,b.tomorrow]){
      for(const e of d.endurance.slice(0,8))rows.push({...evidence(e.kind==="planned"?"plan":"recorded",d.date+" · "+e.title,e.kind+" · "+(e.minutes===undefined?"Duration unknown":round(e.minutes)+" min")+" · "+e.basis),ref:{kind:e.kind==="planned"?"plan-session":"workout",id:e.id,date:d.date}});
      for(const s of d.strength.slice(0,4))rows.push({...evidence(s.kind==="planned"?"plan":s.kind==="logged"?"recorded":"athlete",d.date+" · "+s.title,s.kind+" · "+s.bookedMinutes+" min booked; "+(s.actualMinutes===undefined?"actual duration unknown":round(s.actualMinutes)+" min recorded")),ref:{kind:"strength-booking",id:s.id,date:d.date}});
      for(const issue of d.unresolvedPlans.slice(0,3))rows.push(evidence("limitation","Link needs review",issue));
      for(const p of d.preparations.slice(0,8))rows.push({...evidence("plan","Fueling preparation",p.status+(p.carbsGph===undefined?"":" · listed "+round(p.carbsGph)+" g/h")+(p.fluidMlph===undefined?"":" · listed "+round(p.fluidMlph)+" ml/h")),ref:{kind:"plan-session",id:p.sessionId,date:d.date}});
    }
    if(b.checkin)rows.push({...evidence("athlete","Today check-in","Fatigue "+b.checkin.fatigue+"/5 · soreness "+b.checkin.soreness+"/5 · stress "+b.checkin.stress+"/5"),ref:{kind:"check-in",id:b.date,date:b.date}});
    for(const r of b.reviewItems.slice(0,6))rows.push(evidence(r.kind==="reported"?"athlete":r.kind==="comparison"?"derived":"limitation","Recovery context",r.text));
  }else{
    const w=b.friday;
    rows.push(evidence("derived","Friday checkpoint",w.start+" to "+w.end+": "+w.recorded.sessions+" recorded endurance activities, "+round(w.recorded.minutes)+" min; "+w.recorded.ratedCount+"/"+w.recorded.sessions+" with RPE."));
    rows.push(evidence("derived","Same weekdays, previous week",w.prior.start+" to "+w.prior.end+": "+w.prior.sessions+" recorded activities, "+round(w.prior.minutes)+" min."));
    for(const s of w.recorded.sports)rows.push(evidence("derived",s.sport+" recorded",s.sessions+" activities, "+round(s.minutes)+" min; "+(s.distanceKm===undefined?"distance unknown":round(s.distanceKm)+" km known")+" ("+s.distanceCount+"/"+s.sessions+" with distance)"));
    rows.push(evidence("derived","Plan completion",Object.entries(w.completion).map(([key,value])=>key+": "+value).join(" · ")));
    rows.push(evidence("derived","Strength records",w.strength.logged+" logged, "+w.strength.markedDone+" marked done without log; "+w.strength.setEntries+" set entries; "+(w.strength.actualMinutes===undefined?"actual minutes unknown":round(w.strength.actualMinutes)+" known actual minutes")+" ("+w.strength.durationCount+"/"+w.strength.logged+" logs with duration)."));
    if(w.recorded.duplicateReview||w.prior.duplicateReview)rows.push(evidence("limitation","Duplicate review","Possible duplicate recordings may inflate the displayed totals."));
  }
  for(const r of b.recommendations)rows.push(evidence("derived","Current recommendation · "+r.title,r.recommendation));
  return [...rows.slice(0,59),evidence("limitation","Snapshot boundary","Current saved data and plan, not a frozen historical prescription. Missing data do not establish rest, readiness or adherence. Current-day values may be incomplete. No plan changes are authorized by this snapshot.")];
}
