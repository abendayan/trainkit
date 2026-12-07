import type {AppState,ScheduledSession,Sport,Workout} from "../types";
import type {StrengthBooking,RaceEvent} from "../features/athlete/model";
import type {SessionCompletion} from "./sessionCompletion";
import {completionIndex} from "./sessionCompletion";
import {civilDay,dateString} from "./planner";
export type WeekRow={kind:"session";session:ScheduledSession;completion:SessionCompletion}|{kind:"strength";booking:StrengthBooking}|{kind:"recording";workout:Workout;linkedSession?:ScheduledSession}|{kind:"event";event:RaceEvent};
export interface WeekDay{date:string;rows:WeekRow[]}
export function buildWeekOverview(state:AppState,schedule:ScheduledSession[],week:string,today:string){
  const start=civilDay(week);
  if(start===null)throw new Error("Invalid calendar week");
  const days:WeekDay[]=Array.from({length:7},(_,i)=>({date:dateString(start+i*86400000),rows:[]}));
  const byDay=new Map(days.map(d=>[d.date,d]));
  const index=completionIndex(state,schedule,today),sessionsById=new Map(schedule.map(s=>[s.id,s]));
  const linkedByWorkout=new Map((state.insights?.matches??[]).map(m=>[m.workoutId,m.sessionId]));
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  const totals=Object.fromEntries((["run","bike","swim"] as const).map(s=>[s,{sessions:0,completed:0,knownKm:0,distanceCount:0,knownMinutes:0,durationCount:0,actualKm:0,actualDistanceCount:0,actualCount:0}])) as Record<Sport,{sessions:number;completed:number;knownKm:number;distanceCount:number;knownMinutes:number;durationCount:number;actualKm:number;actualDistanceCount:number;actualCount:number}>;
  let strengthCount=0,strengthDone=0,strengthMinutes=0;
  for(const s of schedule){
    const day=byDay.get(s.date);if(!day)continue;
    const completion=index.get(s.id)!;
    day.rows.push({kind:"session",session:s,completion});
    if(s.status==="skipped"||s.beforeContinuation&&completion.kind==="planned")continue;
    const total=totals[s.sport];total.sessions++;
    if(completion.kind==="linked-full"||completion.kind==="manual-done")total.completed++;
    if(s.distanceKm!==undefined){total.knownKm+=s.distanceKm;total.distanceCount++;}
    if(s.durationMin!==undefined){total.knownMinutes+=s.durationMin;total.durationCount++;}
  }
  for(const b of state.athlete?.strength??[]){
    const day=byDay.get(b.date);if(!day)continue;
    day.rows.push({kind:"strength",booking:b});
    if(b.status!=="skipped"){strengthCount++;strengthMinutes+=b.durationMin;if(b.status==="done"&&b.log?.outcome!=="partial")strengthDone++;}
  }
  for(const e of state.athlete?.events??[])byDay.get(e.date)?.rows.push({kind:"event",event:e});
  for(const w of state.workouts){
    const day=byDay.get(w.date);if(!day||w.date>today||excluded.has(w.id))continue;
    const total=totals[w.sport];total.actualCount++;
    if(w.distanceKm!==undefined){total.actualKm+=w.distanceKm;total.actualDistanceCount++;}
    const linkedSession=sessionsById.get(linkedByWorkout.get(w.id)??"");
    // A same-date linked recording belongs inside the planned row. If the
    // activity happened on another day, show the recorded day too, clearly
    // labeled, without incrementing planned distance or completion twice.
    if(linkedSession?.date===w.date)continue;
    day.rows.push({kind:"recording",workout:w,...(linkedSession?{linkedSession}:{})});
  }
  return {days,totals,strengthCount,strengthDone,strengthMinutes,plannedCount:Object.values(totals).reduce((n,t)=>n+t.sessions,0)+strengthCount,
    completedCount:Object.values(totals).reduce((n,t)=>n+t.completed,0)+strengthDone};
}
