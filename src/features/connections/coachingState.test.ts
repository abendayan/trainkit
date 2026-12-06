import {describe,it,expect} from "vitest";
import {initialState,parseBackup,withoutCoachingSync} from "../../lib/storage";
import type {Workout} from "../../types";
import {captureCoachingState,mergeCoachingState,applyCoachingState,validateCoachingData} from "./coachingState";
import type {CoachingSnapshot,CoachingRemote} from "./coachingState";
import {buildFeedback} from "../../coaching/feedback";
const date="2026-12-06";
const rev="00000000-0000-4000-8000-000000000001",gen="00000000-0000-4000-8000-000000000002";
const remote=(snapshot:CoachingSnapshot):CoachingRemote=>({version:1,enabled:true,generation:gen,revision:rev,snapshot,updatedAt:"2026-12-06T12:00:00Z"});
const w=(id:string,source:Workout["source"]="manual"):Workout=>({id,date,sport:"run",source,sourceName:"Test",durationMin:45,distanceKm:6,intent:"unspecified"});
const check=(date:string,fatigue=2)=>({date,fatigue,stress:2,soreness:2});
describe("coaching state reconciliation",()=>{
  it("does not upload Health summaries, recovery series, raw recording pointers or device settings",()=>{
    const st={...initialState(),workouts:[{...w("health","apple-health"),avgHeartRate:150,rpe:4,notes:"felt good"},{...w("file","file"),avgHeartRate:145,nativeDetailsDisabled:true}],dailyMetrics:[{date,restingHeartRate:50,source:"Watch"}]};
    const s=captureCoachingState(st);
    expect(s.workouts.map(x=>x.id)).toEqual(["file"]);
    expect(s.healthAnnotations).toEqual([{id:"health",intent:"unspecified",rpe:4,notes:"felt good"}]);
    expect(JSON.stringify(s)).not.toMatch(/dailyMetrics|nativeDetailsDisabled|cloudTrack|restingHeartRate/);
    expect(validateCoachingData({...s,workouts:[{...s.workouts[0],track:{points:[]}}]})).toBe(false);
  });
  it("merges distinct initial records and preserves a nonempty remote plan",()=>{
    const a={...initialState(),workouts:[w("a")],checkIns:[check("2026-12-05")]};
    const b={...initialState(),profile:{...initialState().profile,name:"Cloud"},workouts:[w("b")],checkIns:[check(date)]};
    const merged=mergeCoachingState(a,captureCoachingState(a),captureCoachingState(b),undefined);
    expect(merged.conflicts).toEqual([]);expect(merged.snapshot.workouts.map(x=>x.id)).toEqual(["a","b"]);expect(merged.snapshot.plan.profile.name).toBe("Cloud");expect(merged.snapshot.checkIns).toHaveLength(2);
  });
  it("requires explicit choices for edit/edit and edit/delete",()=>{
    const base=captureCoachingState({...initialState(),workouts:[w("a"),w("b")],checkIns:[check(date)]});
    const local={...initialState(),workouts:[{...w("a"),notes:"local"},w("b")],checkIns:[check(date,4)]};
    const device=captureCoachingState(local);
    const cloud={...base,workouts:[w("b")],checkIns:[check(date,5)]};
    const conflict=mergeCoachingState(local,device,cloud,base);
    expect(conflict.conflicts.map(x=>x.key)).toEqual(["Check-in:"+date,"Workout:a"]);
    const resolved=mergeCoachingState(local,device,cloud,base,{["Check-in:"+date]:"cloud","Workout:a":"device"});
    expect(resolved.conflicts).toEqual([]);expect(resolved.snapshot.checkIns[0].fatigue).toBe(5);expect(resolved.snapshot.workouts.find(x=>x.id==="a")?.notes).toBe("local");
  });
  it("keeps a pending Health annotation until the corresponding recording is imported",()=>{
    const health={...w("h","apple-health"),rpe:4,feedback:buildFeedback({energy:"stable"},new Date("2026-12-06T12:00:00Z"))};
    const snap=captureCoachingState({...initialState(),workouts:[health]});
    const first=applyCoachingState(initialState(),snap,remote(snap));
    expect(first.workouts).toEqual([]);expect(first.coachingSync?.pendingHealthIds).toEqual(["h"]);
    const imported={...first,workouts:[w("h","apple-health")]};
    expect(captureCoachingState(imported)).toEqual(snap);
    const applied=applyCoachingState(imported,snap,remote(snap));expect(applied.workouts[0].rpe).toBe(4);expect(applied.coachingSync?.pendingHealthIds).toEqual([]);
    const cleared={...applied,workouts:[w("h","apple-health")]};expect(captureCoachingState(cleared).healthAnnotations).toEqual([]);
    expect(captureCoachingState({...applied,workouts:[]}).healthAnnotations).toEqual(snap.healthAnnotations);
  });
  it("does not recreate cached feedback after an explicit new account generation",()=>{
    const snap=captureCoachingState({...initialState(),workouts:[{...w("h","apple-health"),rpe:4}]});
    const device=applyCoachingState(initialState(),snap,remote(snap));
    expect(captureCoachingState(device).healthAnnotations).toHaveLength(1);
    expect(captureCoachingState(device,false).healthAnnotations).toHaveLength(0);
  });
  it("requires review before changing the identity of a locally attached workout",()=>{
    // Suppression/pointer state is local; a reviewed identity change must not
    // silently retain a recording belonging to another date.
    const base=captureCoachingState({...initialState(),workouts:[w("a")]});
    const local={...initialState(),workouts:[{...w("a"),segmentReview:{}} as Workout]};
    const cloud={...base,workouts:[{...base.workouts[0],date:"2026-12-05"}]};
    const merged=mergeCoachingState(local,captureCoachingState(local),cloud,base);
    expect(merged.conflicts.map(c=>c.key)).toEqual(["Workout:a"]);
  });
  it("does not restore device-local consent from a backup and keeps unrelated device records",()=>{
    const st={...initialState(),dailyMetrics:[{date,restingHeartRate:50,source:"Watch"}],workouts:[w("h","apple-health")]};
    const snapshot=captureCoachingState({...initialState(),workouts:[w("a")]});
    const next=applyCoachingState(st,snapshot,remote(snapshot));
    expect(next.dailyMetrics).toEqual(st.dailyMetrics);expect(next.workouts.map(x=>x.id)).toEqual(["h","a"]);expect(next.coachingSync?.enabled).toBe(true);
    expect(withoutCoachingSync(next).coachingSync).toBeUndefined();expect(parseBackup(JSON.stringify(next)).coachingSync).toBeUndefined();
  });
});
