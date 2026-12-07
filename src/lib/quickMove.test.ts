import {describe,it,expect} from "vitest";
import {createEnrollment} from "./planner";
import {initialState,parseBackup} from "./storage";
import {currentSessionSchedule,quickMovePreview,applyQuickMove,quickMoveDates} from "./quickMove";
import {planningFor,undoAdaptation} from "../features/planning/model";
import {reconcileAutomaticMatches} from "./sessionLinking";
import type {AppState,Workout} from "../types";
const today="2026-12-07";
const state=():AppState=>({...initialState(),enrollments:[createEnrollment("nhs-c25k",today,[1,3,5])]});
describe("manual quick reschedule",()=>{
  it("moves only the selected ID, preserves existing booking/status/source and records an undoable decision",()=>{
    const st=state(),s=currentSessionSchedule(st)[0];
    st.overrides[s.id]={durationMin:35,status:"planned"};
    const before=currentSessionSchedule(st),preview=quickMovePreview(st,before,s.id,"2026-12-08",today);
    const next=applyQuickMove(st,preview,today),after=currentSessionSchedule(next);
    expect(next.overrides[s.id]).toEqual({durationMin:35,status:"planned",date:"2026-12-08"});
    expect(after.find(x=>x.id===s.id)).toMatchObject({date:"2026-12-08",week:s.week,templateId:s.templateId,detail:s.detail});
    expect(after.filter(x=>x.id!==s.id)).toEqual(before.filter(x=>x.id!==s.id));
    expect(next.planning?.history[0].reason).toBe("Manually rescheduled workout");
    expect(next.coaching?.decisions[0].adaptationId).toBe(next.planning?.history[0].id);
    expect(parseBackup(JSON.stringify(next)).overrides[s.id].date).toBe("2026-12-08");
    expect(undoAdaptation(next,next.planning!.history[0].id,today).state.overrides[s.id]?.date).toBeUndefined();
  });
  it("shows occupied days and rest/availability warnings without swapping any other session",()=>{
    const st=state(),p=planningFor(st);st.planning={...p,restDays:[3]};
    const schedule=currentSessionSchedule(st),s=schedule[0],other=schedule.find(x=>x.date==="2026-12-09")!;
    const preview=quickMovePreview(st,schedule,s.id,other.date,today);
    expect(preview.destination.some(x=>x.id===other.id)).toBe(true);
    expect(preview.warnings.join(" ")).toContain("Protected rest day");
    const moved=applyQuickMove(st,preview,today);
    expect(currentSessionSchedule(moved).find(x=>x.id===other.id)?.date).toBe(other.date);
  });
  it("does not auto-link a pre-existing recording merely because a session was moved onto that day",()=>{
    const st=state(),s=currentSessionSchedule(st).find(x=>x.date==="2026-12-09")!;
    const recording:Workout={id:"earlier",date:today,sport:"run",durationMin:s.durationMin??30,...(s.distanceKm===undefined?{}:{distanceKm:s.distanceKm}),intent:"easy",source:"manual",sourceName:"Manual"};
    // Clear the original Monday session to isolate the moved booking.
    const original=currentSessionSchedule(st).find(x=>x.date===today)!;
    st.overrides[original.id]={status:"skipped"};
    st.workouts=[recording];
    const preview=quickMovePreview(st,currentSessionSchedule(st),s.id,today,today);
    expect(preview.blockedRecordingIds).toEqual([recording.id]);
    const next=applyQuickMove(st,preview,today);
    expect(next.insights?.autoMatchBlockedPairs).toEqual([{sessionId:s.id,workoutId:recording.id}]);
    expect(parseBackup(JSON.stringify(next)).insights?.autoMatchBlockedPairs).toEqual(next.insights?.autoMatchBlockedPairs);
    expect(reconcileAutomaticMatches(next,currentSessionSchedule(next),today).insights?.matches).toEqual([]);
  });
  it("rejects stale previews, past dates, linked and completed workouts",()=>{
    const st=state(),s=currentSessionSchedule(st)[0],preview=quickMovePreview(st,currentSessionSchedule(st),s.id,"2026-12-08",today);
    const changed={...st,overrides:{[s.id]:{durationMin:40}}};
    expect(()=>applyQuickMove(changed,preview,today)).toThrow("changed");
    expect(()=>quickMovePreview(st,currentSessionSchedule(st),s.id,"2026-12-06",today)).toThrow("future date");
    const linked={...st,insights:{matches:[{sessionId:s.id,workoutId:"w",outcome:"full" as const}],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]}};
    expect(()=>quickMovePreview(linked,currentSessionSchedule(linked),s.id,"2026-12-08",today)).toThrow("unlinked");
    const done={...st,overrides:{[s.id]:{status:"done" as const}}};
    expect(()=>quickMovePreview(done,currentSessionSchedule(done),s.id,"2026-12-08",today)).toThrow("unfinished");
    expect(quickMoveDates(s,today)).toContain("2026-12-08");
    expect(quickMoveDates(s,today)).not.toContain(s.date);
  });
});
