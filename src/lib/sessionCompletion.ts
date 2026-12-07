import type {AppState,ScheduledSession,Workout} from "../types";
import type {SessionMatch} from "../features/insights/model";
import {validateWorkoutFeedback} from "../coaching/feedback";

/** Calendar completion is a projection of explicit status and accepted actual
 * evidence, not a second persisted "done" flag. Removing a link removes only
 * its derived completion. Never advance a skills lesson from a recording. */
export type CompletionKind="planned"|"manual-done"|"linked-full"|"partial"|"substitution"|"skills-review"|"needs-review"|"skipped";
export interface SessionCompletion {
  session:ScheduledSession;
  kind:CompletionKind;
  match?:SessionMatch;
  workout?:Workout;
  detail?:string;
}
export function completionFor(state:AppState,session:ScheduledSession,asOf:string):SessionCompletion{
  const match=state.insights?.matches.find(m=>m.sessionId===session.id);
  if(!match)return {session,kind:session.status==="done"?"manual-done":session.status==="skipped"?"skipped":"planned"};
  const workout=state.workouts.find(w=>w.id===match.workoutId);
  const result={session,match,workout};
  const review=(detail:string):SessionCompletion=>({...result,kind:"needs-review",detail});
  if(!workout)return review("The linked recording is missing.");
  if(state.insights?.excludedWorkoutIds.includes(workout.id))return review("The linked recording is excluded from analysis.");
  if(workout.date>asOf)return review("The linked activity is dated in the future.");
  if(session.status==="skipped")return review("A recording is linked to a session marked skipped.");
  const feedback=validateWorkoutFeedback(workout.feedback)?workout.feedback:undefined;
  if((match.outcome==="full"&&(feedback?.execution==="modified"||feedback?.execution==="stopped-early"||feedback?.execution==="unplanned"))||
     (match.outcome==="partial"&&feedback?.execution==="as-planned")||
     (match.outcome==="substitution"&&feedback?.execution==="as-planned"))return review("The accepted link and your execution feedback disagree.");
  if(match.outcome!=="substitution"&&workout.sport!==session.sport)return review("The linked sport differs from the planned sport.");
  if(session.progression==="skills"&&session.status!=="done")return {...result,kind:"skills-review",detail:"A recording does not advance a skills lesson. Confirm lesson progress separately."};
  if(match.outcome==="substitution")return {...result,kind:"substitution",detail:"Substitution recorded; original workout completion is not assumed."};
  if(match.outcome==="partial")return {...result,kind:"partial",detail:"Partial workout recorded; full completion is not assumed."};
  if(session.progression==="skills")return {...result,kind:"manual-done",detail:"Lesson completion confirmed separately."};
  return {...result,kind:"linked-full",detail:match.origin==="automatic"?"Automatically linked by matching day, sport and compatible volume. Review or confirm the recording; intensity and execution are not verified.":"Completed according to your accepted full-session link. Intensity is evaluated separately."};
}
export function completionIndex(state:AppState,schedule:ScheduledSession[],asOf:string){
  // Build lookups once; thousands of historical sessions must not repeatedly
  // scan the entire activity log.
  const matches=new Map((state.insights?.matches??[]).map(m=>[m.sessionId,m]));
  const workouts=new Map(state.workouts.map(w=>[w.id,w]));
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]);
  return new Map(schedule.map(session=>{
    const match=matches.get(session.id),workout=match?workouts.get(match.workoutId):undefined;
    const scoped={...state,workouts:workout?[workout]:[],insights:state.insights?{...state.insights,matches:match?[match]:[],excludedWorkoutIds:workout&&ignored.has(workout.id)?[workout.id]:[]}:undefined};
    return [session.id,completionFor(scoped,session,asOf)] as const;
  }));
}
export function displayCompletionSchedule(schedule:ScheduledSession[],index:Map<string,SessionCompletion>):ScheduledSession[]{
  return schedule.map(s=>index.get(s.id)?.kind==="linked-full"&&s.status==="planned"?{...s,status:"done"}:s);
}
export function todayCompletionRows(state:AppState,schedule:ScheduledSession[],index:Map<string,SessionCompletion>,today:string){
  const sessions=schedule.filter(s=>s.date===today||index.get(s.id)?.workout?.date===today)
    .map(s=>index.get(s.id)!).filter(Boolean);
  // A session recorded today but scheduled on another date is still visible,
  // with its scheduled date disclosed. Unlinked activities remain accessible.
  const linked=new Set(sessions.flatMap(s=>s.workout?[s.workout.id]:[]));
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]);
  const seen=new Set<string>();
  const unlinked=state.workouts.filter(w=>{
    if(w.date!==today||linked.has(w.id)||ignored.has(w.id)||seen.has(w.id))return false;
    seen.add(w.id);return true;
  }).sort((a,b)=>(b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id));
  return {sessions,unlinked};
}
export const completionLabels:Record<CompletionKind,string>={
  planned:"Planned","manual-done":"Marked completed","linked-full":"Completed · linked activity",
  partial:"Partial workout","substitution":"Substitution recorded","skills-review":"Lesson review needed",
  "needs-review":"Needs review",skipped:"Skipped"
};

export function completionLabel(row:SessionCompletion){
  return row.kind==="linked-full"&&row.match?.origin==="automatic"?"Completed · automatically linked":completionLabels[row.kind];
}
