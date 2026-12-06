import {describe,it,expect} from "vitest";
import {completionFor,completionIndex,displayCompletionSchedule,todayCompletionRows} from "./sessionCompletion";
import {initialState} from "./storage";
import type {AppState,ScheduledSession,Workout} from "../types";
const today="2026-12-06";
const session:ScheduledSession={id:"e:s",enrollmentId:"e",templateId:"s",sport:"run",week:1,sequence:1,title:"Recovery run",distanceKm:6,detail:"",sourceUrl:"",date:today,status:"planned"};
const workout:Workout={id:"w",date:today,sport:"run",distanceKm:6,durationMin:45,intent:"easy",source:"apple-health",sourceName:"Watch"};
const state=(outcome:"full"|"partial"|"substitution"="full"):AppState=>({...initialState(),workouts:[workout],insights:{matches:[{sessionId:session.id,workoutId:workout.id,outcome}],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]}});
describe("linked session completion",()=>{
  it("projects existing accepted full matches as completed without changing overrides",()=>{
    const s=state(),before=JSON.stringify(s);
    const index=completionIndex(s,[session],today);
    expect(index.get(session.id)?.kind).toBe("linked-full");
    expect(displayCompletionSchedule([session],index)[0].status).toBe("done");
    expect(todayCompletionRows(s,[session],index,today).sessions[0].workout?.id).toBe("w");
    expect(JSON.stringify(s)).toBe(before);
    s.insights!.matches=[];
    expect(displayCompletionSchedule([session],completionIndex(s,[session],today))[0].status).toBe("planned");
  });
  it("keeps partial, substitution, lesson and manual completion separate",()=>{
    expect(completionFor(state("partial"),session,today).kind).toBe("partial");
    expect(completionFor(state("substitution"),session,today).kind).toBe("substitution");
    expect(completionFor(state(),{...session,progression:"skills"},today).kind).toBe("skills-review");
    expect(completionFor(initialState(),{...session,status:"done"},today).kind).toBe("manual-done");
  });
  it("does not silently complete an excluded, missing, skipped, future or conflicting recording",()=>{
    const s=state();s.insights!.excludedWorkoutIds=["w"];
    expect(completionFor(s,session,today).kind).toBe("needs-review");
    s.insights!.excludedWorkoutIds=[];s.workouts=[];
    expect(completionFor(s,session,today).kind).toBe("needs-review");
    s.workouts=[{...workout,date:"2026-12-07"}];
    expect(completionFor(s,session,today).kind).toBe("needs-review");
    s.workouts=[{...workout,feedback:{version:1,reportedAt:"2026-12-06T07:00:00.000Z",execution:"stopped-early"}}];
    expect(completionFor(s,session,today).kind).toBe("needs-review");
    expect(completionFor(state(),{...session,status:"skipped"},today).kind).toBe("needs-review");
  });
  it("shows all today's linked and unlinked recordings without duplicating or hiding moved sessions",()=>{
    const s=state();s.workouts.push({...workout,id:"extra"},{...workout,id:"ignored"});
    s.insights!.excludedWorkoutIds=["ignored"];
    const moved={...session,date:"2026-12-05"};
    const rows=todayCompletionRows(s,[moved],completionIndex(s,[moved],today),today);
    expect(rows.sessions.map(x=>x.workout?.id)).toEqual(["w"]);
    expect(rows.unlinked.map(w=>w.id)).toEqual(["extra"]);
  });
});
