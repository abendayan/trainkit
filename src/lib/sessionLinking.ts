import {distanceNeedsReview} from "./explDistance";
import type {AppState,ScheduledSession,Workout} from "../types";
import {civilDay} from "./planner";
import {emptyInsights,duplicateCandidates,matchWorkout,unlinkWorkout} from "../features/insights/model";
import type {SessionMatch} from "../features/insights/model";
import {validateWorkoutFeedback} from "../coaching/feedback";

/** Conservative UX matching tolerances; not evidence of intensity or physiological execution. */
export const AUTO_MATCH_POLICY=Object.freeze({days:7,distanceFraction:.10,durationFraction:.15,maxGroup:100});
const DAY=86400000;
const daySport=(date:string,sport:Workout["sport"])=>date+":"+sport;
const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const feedback=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;
export function compatibleVolume(s:ScheduledSession,w:Workout):boolean{
  if(distanceNeedsReview(s))return false;
  // A distance-based prescription takes precedence over an estimated calendar booking.
  if(positive(s.distanceKm))return positive(w.distanceKm)&&Math.abs(w.distanceKm-s.distanceKm)<=Math.max(s.sport==="swim"?.025:.1,s.distanceKm*AUTO_MATCH_POLICY.distanceFraction)+1e-9;
  return positive(s.durationMin)&&positive(w.durationMin)&&Math.abs(w.durationMin-s.durationMin)<=Math.max(2,s.durationMin*AUTO_MATCH_POLICY.durationFraction)+1e-9;
}
export function suggestedLinkOutcome(s:ScheduledSession,w:Workout):SessionMatch["outcome"]|""{
  if(s.sport!==w.sport)return "substitution";
  const execution=feedback(w)?.execution;
  if(execution==="modified"||execution==="stopped-early")return "partial";
  if(execution==="unplanned")return "";
  return execution==="as-planned"||compatibleVolume(s,w)?"full":"";
}
const eligibleSession=(s:ScheduledSession)=>s.status==="planned"&&!s.beforeContinuation&&s.progression!=="skills";
const eligibleWorkout=(w:Workout)=>w.source!=="demo"&&positive(w.durationMin)&&(!feedback(w)?.execution||feedback(w)?.execution==="as-planned");
export function sameSessionMatch(a:SessionMatch|undefined,b:SessionMatch|undefined):boolean{
  return a?.sessionId===b?.sessionId&&a?.workoutId===b?.workoutId&&a?.outcome===b?.outcome&&a?.origin===b?.origin;
}
/** Recent automatic links are provisional: if a later import introduces ambiguity,
 * withdraw only that automatic link; never change a manual link or calendar status.
 * Missing source/recording on a second device is not proof of deletion. */
export function reconcileAutomaticMatches(state:AppState,schedule:ScheduledSession[],today:string):AppState{
  const now=civilDay(today);
  if(now===null)return state;
  const first=now-(AUTO_MATCH_POLICY.days-1)*DAY;
  const recent=(date:string)=>{const day=civilDay(date);return day!==null&&day>=first&&day<=now;};
  const insights=state.insights??emptyInsights(),matches=insights.matches;
  const sessionsById=new Map(schedule.map(s=>[s.id,s])),workoutsById=new Map(state.workouts.map(w=>[w.id,w]));
  const recheck=new Set(matches.filter(m=>{
    if(m.origin!=="automatic")return false;
    const s=sessionsById.get(m.sessionId),w=workoutsById.get(m.workoutId);
    return !!s&&!!w&&(recent(s.date)||recent(w.date));
  }).map(m=>m.sessionId));
  const retained=matches.filter(m=>!recheck.has(m.sessionId));
  const retainedBySession=new Map(retained.map(m=>[m.sessionId,m])),linkedSessions=new Set(retainedBySession.keys()),linkedWorkouts=new Set(retained.map(m=>m.workoutId));
  const ignored=new Set(insights.excludedWorkoutIds),dismissed=new Set(insights.autoMatchDismissedWorkoutIds??[]);
  const blockedPairs=new Set((insights.autoMatchBlockedPairs??[]).map(p=>JSON.stringify([p.sessionId,p.workoutId])));
  const groups=new Map<string,{sessions:ScheduledSession[];workouts:Workout[]}>();
  const group=(key:string)=>{let g=groups.get(key);if(!g){g={sessions:[],workouts:[]};groups.set(key,g);}return g;};
  // Include done/skills/continuation sessions as blockers when they have no
  // explicit recording. An unlinked recording could belong to one of them.
  for(const s of schedule)if(recent(s.date)&&s.status!=="skipped")group(daySport(s.date,s.sport)).sessions.push(s);
  for(const w of state.workouts)if(recent(w.date)&&!ignored.has(w.id)&&w.source!=="demo")group(daySport(w.date,w.sport)).workouts.push(w);
  const desired=new Map<string,SessionMatch>();
  for(const g of groups.values()){
    if(g.sessions.length>AUTO_MATCH_POLICY.maxGroup||g.workouts.length>AUTO_MATCH_POLICY.maxGroup)continue;
    if(g.sessions.some(s=>{const m=retainedBySession.get(s.id);return !!m&&!workoutsById.has(m.workoutId);}))continue;
    const sessions=g.sessions.filter(s=>!linkedSessions.has(s.id));
    // An incompatible or partial recording is still an ambiguity, not a
    // reason to pick a different one. Explicitly dismissed recordings are excluded.
    const recordings=g.workouts.filter(w=>!linkedWorkouts.has(w.id)&&!dismissed.has(w.id));
    if(sessions.length!==1||recordings.length!==1)continue;
    const [s]=sessions,[w]=recordings;
    if(!eligibleSession(s)||!eligibleWorkout(w)||!compatibleVolume(s,w)||blockedPairs.has(JSON.stringify([s.id,w.id])))continue;
    // A duplicate of a previously manually linked activity may not complete
    // a second session. Include all recordings in this bounded duplicate scan.
    if(duplicateCandidates(g.workouts).some(pair=>pair.some(x=>x.id===w.id)))continue;
    desired.set(s.id,{sessionId:s.id,workoutId:w.id,outcome:"full",origin:"automatic"});
  }
  const next=matches.filter(m=>!recheck.has(m.sessionId)||sameSessionMatch(m,desired.get(m.sessionId)));
  const existing=new Set(next.map(m=>m.sessionId));
  for(const m of desired.values())if(!existing.has(m.sessionId)&&next.length<100000)next.push(m);
  if(next.length===matches.length&&next.every((m,i)=>sameSessionMatch(m,matches[i])))return state;
  return {...state,insights:{...insights,matches:next}};
}
/** Recording choices: same-day/same-sport first; never offer an excluded, future
 * or other-session-linked recording. Other dates/sports remain manual choices. */
export function sessionLinkCandidates(state:AppState,s:ScheduledSession,today:string):Workout[]{
  const used=new Set((state.insights?.matches??[]).filter(m=>m.sessionId!==s.id).map(m=>m.workoutId));
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]),day=civilDay(s.date);
  const rank=(w:Workout)=>w.date===s.date?(w.sport===s.sport?0:2):w.sport===s.sport?1:3;
  const gap=(w:Workout)=>day===null?Infinity:Math.abs((civilDay(w.date)??Infinity)-day);
  return state.workouts.filter(w=>civilDay(w.date)!==null&&w.date<=today&&positive(w.durationMin)&&!used.has(w.id)&&!excluded.has(w.id))
    .sort((a,b)=>rank(a)-rank(b)||gap(a)-gap(b)||Number(compatibleVolume(s,b))-Number(compatibleVolume(s,a))||
      (b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id));
}
export function workoutPlanCandidates(state:AppState,schedule:ScheduledSession[],w:Workout,today:string):ScheduledSession[]{
  const used=new Set((state.insights?.matches??[]).filter(m=>m.workoutId!==w.id).map(m=>m.sessionId));
  if(w.date>today||state.insights?.excludedWorkoutIds.includes(w.id))return [];
  const day=civilDay(w.date),rank=(s:ScheduledSession)=>s.date===w.date?(s.sport===w.sport?0:2):s.sport===w.sport?1:3;
  const gap=(s:ScheduledSession)=>day===null?Infinity:Math.abs((civilDay(s.date)??Infinity)-day);
  return schedule.filter(s=>s.status!=="skipped"&&!used.has(s.id)&&civilDay(s.date)!==null)
    .sort((a,b)=>rank(a)-rank(b)||gap(a)-gap(b)||Number(compatibleVolume(b,w))-Number(compatibleVolume(a,w))||a.id.localeCompare(b.id));
}
export interface SessionLinkInput{
  sessionId:string;workoutId:string;outcome:SessionMatch["outcome"];expected?:SessionMatch;
}
export function saveSessionLink(state:AppState,schedule:ScheduledSession[],input:SessionLinkInput,today:string):AppState{
  const insights=state.insights??emptyInsights();
  const current=insights.matches.find(m=>m.sessionId===input.sessionId);
  if(!sameSessionMatch(current,input.expected))throw new Error("The link changed. Review the current recording before saving.");
  const session=schedule.find(s=>s.id===input.sessionId);
  if(!session||session.status==="skipped")throw new Error("Choose an existing non-skipped planned session.");
  const otherLinks=new Set(insights.matches.filter(m=>m.sessionId!==session.id).map(m=>m.workoutId));
  const workout=state.workouts.find(w=>w.id===input.workoutId&&civilDay(w.date)!==null&&w.date<=today&&positive(w.durationMin)&&!otherLinks.has(w.id)&&!insights.excludedWorkoutIds.includes(w.id));
  if(!workout)throw new Error("That recording is no longer available to link.");
  if(!["full","partial","substitution"].includes(input.outcome))throw new Error("Choose an outcome.");
  const remaining=current&&current.workoutId!==workout.id?unlinkWorkout(insights,session.id):{...insights,matches:insights.matches.filter(m=>m.sessionId!==session.id)};
  // Saving an automatic link explicitly confirms it, even if the choice is unchanged.
  const next=matchWorkout(remaining,session,workout,input.outcome);
  return {...state,insights:next};
}
export function removeSessionLink(state:AppState,expected:SessionMatch):AppState{
  const insights=state.insights??emptyInsights(),current=insights.matches.find(m=>m.sessionId===expected.sessionId);
  if(!sameSessionMatch(current,expected))throw new Error("The link changed. Review the current recording before removing it.");
  return {...state,insights:unlinkWorkout(insights,expected.sessionId)};
}
