import type {AppState,ScheduledSession} from "../types";
import {civilDay,dateString,buildSchedule} from "./planner";
import {getWeekStart} from "./week";
import {applyAlternatives,conflicts,decideProposal,planningFor} from "../features/planning/model";
import type {Proposal} from "../features/planning/model";
import {displayCompletionSchedule,completionIndex} from "./sessionCompletion";
import {plannedEnduranceDemand} from "../coaching/concurrentTraining";
import {plans} from "../data/plans";
import {emptyInsights} from "../features/insights/model";
const DAY=86400000;
export const currentSessionSchedule=(state:AppState)=>applyAlternatives(buildSchedule(state.enrollments,state.overrides,state.personalPlans),state.planning,state.personalPlans);
export function canQuickMove(state:AppState,s:ScheduledSession){
  return s.status==="planned"&&!s.beforeContinuation&&!state.insights?.matches.some(m=>m.sessionId===s.id);
}
export interface QuickMovePreview{
  sessionId:string;from:string;to:string;title:string;warnings:string[];
  destination:{id:string;title:string;status:string;kind:"endurance"|"strength"|"recorded"}[];
  /** Existing destination recordings are not evidence that the moved session was completed. */
  blockedRecordingIds:string[];
  proposal:Proposal;
}
export function quickMovePreview(state:AppState,schedule:ScheduledSession[],sessionId:string,to:string,today:string):QuickMovePreview{
  if(civilDay(today)===null||civilDay(to)===null||to<today)throw new Error("Choose today or a future date.");
  const session=schedule.find(s=>s.id===sessionId);
  if(!session||!canQuickMove(state,session))throw new Error("Only an unlinked, unfinished active session can be rescheduled. Review its link or status first.");
  if(session.date===to)throw new Error("Choose a different date.");
  const p=planningFor(state),index=completionIndex(state,schedule,today),shown=displayCompletionSchedule(schedule,index);
  const destination:QuickMovePreview["destination"]=shown.filter(s=>s.id!==sessionId&&s.date===to&&s.status!=="skipped"&&!s.beforeContinuation)
    .map(s=>({id:s.id,title:s.title,status:index.get(s.id)?.kind??s.status,kind:"endurance"}));
  for(const b of state.athlete?.strength??[])if(b.date===to&&b.status!=="skipped")destination.push({id:b.id,title:b.routine?.name??"Strength training",status:b.status,kind:"strength"});
  const linked=new Set(state.insights?.matches.map(m=>m.workoutId)??[]),excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  for(const w of state.workouts)if(w.date===to&&w.date<=today&&!linked.has(w.id)&&!excluded.has(w.id))destination.push({id:w.id,title:w.benchmark??({run:"Run",bike:"Ride",swim:"Swim"}[w.sport])+" · "+Math.round(w.durationMin)+" min",status:"recorded",kind:"recorded"});
  const projected=shown.map(s=>s.id===sessionId?{...s,date:to}:s);
  const warnings:string[]=[];
  if(destination.length)warnings.push("This date already has training or recorded activity. Only the selected workout moves; existing sessions stay where they are.");
  warnings.push(...conflicts(projected,p,to,state.athlete?.strength)[0].messages);
  const target=civilDay(to)!;
  if(plannedEnduranceDemand(state,session).demand!=="easy"&&projected.some(s=>s.id!==sessionId&&s.status==="planned"&&!s.beforeContinuation&&Math.abs(civilDay(s.date)!-target)<=DAY&&plannedEnduranceDemand(state,s).demand!=="easy"))
    warnings.push("Demanding or unknown-effort workouts are on the same or adjacent day. Review recovery spacing.");
  if((state.athlete?.strength??[]).some(b=>b.status!=="skipped"&&Math.abs(civilDay(b.date)!-target)<=DAY)&&plannedEnduranceDemand(state,session).demand!=="easy")
    warnings.push("Strength training is on the same or adjacent day. Review combined workload.");
  if(schedule.some(s=>s.id!==sessionId&&s.enrollmentId===session.enrollmentId&&s.status!=="skipped"&&!s.beforeContinuation&&(s.week<session.week&&s.date>=to||s.week>session.week&&s.date<=to)))
    warnings.push("This crosses a source-plan week boundary. The original workout, source week and other dates are unchanged.");
  const plan=[...plans,...(state.personalPlans??[])].find(q=>q.id===state.enrollments.find(e=>e.id===session.enrollmentId)?.planId);
  const fixedGoal=plan?.calendarMode==="fixed"&&(session.week-1)*7+(session.dayOffset??-1)===(plan.goalDayOffset??(plan.totalDays??0)-1);
  if(fixedGoal||session.prescription?.purpose==="race"||/\b(race|event|time trial|test day|brick)\b/i.test(session.title))
    warnings.push("This may be a race, goal or linked workout. Moving its booking does not shift the rest of the plan or your saved race event.");
  if((state.athlete?.events??[]).some(e=>e.priority==="A"&&(e.sport===session.sport||e.sport==="triathlon")&&Math.abs(civilDay(e.date)!-target)<=14*DAY))
    warnings.push("A priority-A event is within 14 days of the destination. Review the taper before moving.");
  if(state.workouts.some(w=>w.date===session.date&&w.sport===session.sport&&w.date<=today&&!linked.has(w.id)&&!excluded.has(w.id)))
    warnings.push("An unlinked recording exists on the original date. Link it instead if it is the workout you already completed.");
  const blockedRecordingIds=state.workouts.filter(w=>w.date===to&&w.sport===session.sport&&w.date<=today&&!linked.has(w.id)&&!excluded.has(w.id)).map(w=>w.id).sort();
  if(blockedRecordingIds.length)warnings.push("Existing same-sport recordings on the new date will not be automatically linked to this moved workout.");
  const unique=[...new Set(warnings)];
  const before=state.overrides[sessionId];
  const after={...before,date:to};
  // The existing adaptive history/undo mechanism protects against later edits,
  // completed work, and unsafe restoration; this is a manual choice, not an
  // automatically recommended date.
  const proposal:Proposal={week:getWeekStart(session.date,state.profile.weekStartsOn??1),reason:"Manually rescheduled workout",notes:[session.title+" · "+session.date+" → "+to,"Only this calendar booking moves. Original prescription, session identity, fueling preparation and other workouts stay unchanged.",...unique],
    patches:[{sessionId,date:session.date,title:session.title,before,after}],adaptive:{version:1,key:"quick-move:"+session.date+":"+to,kind:"move"}};
  return {sessionId,from:session.date,to,title:session.title,warnings:unique,destination,blockedRecordingIds,proposal};
}
export function applyQuickMove(state:AppState,shown:QuickMovePreview,today:string):AppState{
  const current=quickMovePreview(state,currentSessionSchedule(state),shown.sessionId,shown.to,today);
  if(JSON.stringify(current)!==JSON.stringify(shown))throw new Error("The calendar or its conflicts changed. Review the new date before moving.");
  const next=decideProposal(state,current.proposal,"accepted");
  if(!current.blockedRecordingIds.length)return next;
  const insights=next.insights??emptyInsights(),pairs=new Map((insights.autoMatchBlockedPairs??[]).map(p=>[JSON.stringify([p.sessionId,p.workoutId]),p]));
  for(const workoutId of current.blockedRecordingIds)pairs.set(JSON.stringify([current.sessionId,workoutId]),{sessionId:current.sessionId,workoutId});
  if(pairs.size>100000)throw new Error("Too many protected workout links. Review existing records before moving.");
  return {...next,insights:{...insights,autoMatchBlockedPairs:[...pairs.values()]}};

}
export function quickMoveDates(s:ScheduledSession,today:string):string[]{
  const stamp=civilDay(today),from=civilDay(s.date);
  if(stamp===null||from===null)return [];
  const start=Math.max(stamp,from-DAY);
  const dates=[today,dateString(stamp+DAY),...Array.from({length:7},(_,i)=>dateString(start+i*DAY))];
  return [...new Set(dates)].filter(d=>d!==s.date&&civilDay(d)!==null&&d>=today);
}
