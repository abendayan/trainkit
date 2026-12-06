import {describe,it,expect} from "vitest";
import {buildFeedback,validateWorkoutFeedback,saveWorkoutFeedback,feedbackQuestions,feedbackObservations} from "./feedback";
import type {Workout} from "../types";
import {initialState,parseBackup,mergeWorkouts} from "../lib/storage";
import {mergeHealthCloud} from "../features/connections/healthCloud";
const at=new Date("2026-12-06T09:00:00.000Z");
const w:Workout={id:"w",date:"2026-12-06",sport:"run",durationMin:100,distanceKm:16,intent:"hard",source:"manual",sourceName:"Manual",notes:"Existing notes"};
describe("structured workout feedback",()=>{
  it("keeps unknown separate from explicit negative or positive answers and preserves RPE zero",()=>{
    expect(buildFeedback({},at)).toBeUndefined();
    const f=buildFeedback({stops:"none",gut:"no-issues",hrSensor:"suspect",weather:["rain"],wind:"headwind",reserve:"5-to-15-min",reserveScope:"quality-block"},at)!;
    expect(validateWorkoutFeedback(f)).toBe(true);
    const state=saveWorkoutFeedback({...initialState(),workouts:[w]},w.id,f,0);
    expect(state.workouts[0]).toMatchObject({id:"w",rpe:0,notes:"Existing notes",feedback:f});
    expect(parseBackup(JSON.stringify(state)).workouts[0].feedback).toEqual(f);
    expect(feedbackObservations(state.workouts[0])).toContainEqual({field:"stops",value:"none",source:"athlete"});
    expect(feedbackObservations(state.workouts[0]).some(o=>o.field==="energy")).toBe(false);
    expect(mergeWorkouts(state.workouts,[{...w,avgHeartRate:140}])[0].feedback).toEqual(f);
  });
  it("rejects contradictory, fabricated or malformed inputs",()=>{
    expect(()=>buildFeedback({reserve:"none"},at)).toThrow();
    expect(()=>buildFeedback({stops:"none",stopReasons:["traffic"]},at)).toThrow();
    expect(validateWorkoutFeedback({version:1,reportedAt:at.toISOString(),weather:["rain","rain"]})).toBe(false);
    expect(validateWorkoutFeedback({version:1,reportedAt:"invalid"})).toBe(false);
    expect(()=>saveWorkoutFeedback({...initialState(),workouts:[w]},w.id,undefined,11)).toThrow();
  });
  it("asks only unanswered contextual questions, without asserting anything from flags",()=>{
    expect(feedbackQuestions(w,{matchedPrescription:true,qualityBlock:true,hrFlags:true})).toEqual(["sensor","execution","rpe","reserve","conditions","fueling"]);
    const f=buildFeedback({execution:"as-planned",reserve:"over-15-min",reserveScope:"quality-block",hrSensor:"suspect",wind:"headwind",energy:"stable"},at);
    expect(feedbackQuestions({...w,rpe:5,feedback:f},{matchedPrescription:true,qualityBlock:true,hrFlags:true})).toEqual([]);
    expect(feedbackQuestions({...w,intent:"easy",durationMin:20},{})).toEqual(["rpe"]);
  });
  it("retains athlete observations when native aggregate measurements are refreshed",()=>{
    const sample={id:"00000000-0000-4000-8000-000000000001",type:"workout" as const,sourceName:"Watch",sourceBundle:"test.watch",start:"2026-12-06T06:00:00Z",end:"2026-12-06T06:30:00Z",day:"2026-12-06",sport:"run" as const,durationMin:30};
    const initial=mergeHealthCloud(initialState(),{records:[sample],lastSyncedAt:null});
    const f=buildFeedback({wind:"headwind",stops:"occurred",stopReasons:["traffic"]},at);
    const state=saveWorkoutFeedback(initial,initial.workouts[0].id,f,4);
    expect(mergeHealthCloud(state,{records:[{...sample,avgHeartRate:140}],lastSyncedAt:null}).workouts[0]).toMatchObject({feedback:f,rpe:4,avgHeartRate:140});
  });
});
