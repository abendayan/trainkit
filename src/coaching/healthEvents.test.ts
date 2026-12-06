import {describe,it,expect} from "vitest";
import type {Workout,AppState} from "../types";
import type {WorkoutTrack} from "./tracks";
import {validWorkoutTrack,trackCoverage} from "./tracks";
import {recordedHealthWindows,trackEnd,distanceSpans} from "./segmentation";
import {buildWorkoutReport} from "./workoutReport";
import {initialState,parseBackup} from "../lib/storage";
const start=Date.parse("2026-12-06T06:00:00Z");
const track:WorkoutTrack={version:1,format:"healthkit",startMs:start,workoutEndMs:start+3600000,points:[],laps:[],events:[
  {kind:"segment",startMs:start,endMs:start+600000},
  {kind:"lap",startMs:start,endMs:start+1200000,distanceM:2000},
  {kind:"activity",startMs:start+600000,endMs:start+1800000,durationSec:1100,distanceM:3000,avgHeartRate:155},
  {kind:"marker",startMs:start+1800000,endMs:start+1800000},
],nativeRead:{version:2,routeRequested:false}};
const w:Workout={id:"healthkit-00000000-0000-4000-8000-000000000001",date:"2026-12-06",startDate:new Date(start).toISOString(),sport:"run",durationMin:60,distanceKm:10,source:"apple-health",sourceName:"Watch",intent:"easy",track};
describe("HealthKit recorded workout intervals",()=>{
  it("preserves source events even if no time series was shared",()=>{
    expect(validWorkoutTrack(track)).toBe(true);
    expect(trackCoverage(track)).toMatchObject({points:0,events:4,intervals:3});
    expect(trackEnd(track)).toBe(start+3600000);
    const state:AppState={...initialState(),workouts:[w]};
    expect(parseBackup(JSON.stringify(state)).workouts[0].track).toEqual(track);
    const r=buildWorkoutReport(state,[],w.id);
    expect(r.sections.flatMap(s=>s.facts).some(f=>f.id==="events-only")).toBe(true);
    const table=r.sections.flatMap(s=>s.tables??[]).find(t=>t.title==="Apple Health recorded laps and segments")!;
    expect(table.rows).toHaveLength(3);
    expect(table.rows[2].at(-1)).toContain("155 bpm recorded HR");
    expect(table.rows[2][5]).toBe("—");
    expect(r.sections.flatMap(s=>s.tables??[]).find(t=>t.title==="Apple Health event markers")?.rows).toHaveLength(1);
  });
  it("keeps overlapping segments separate and interprets only legacy lap endpoints",()=>{
    const legacy:WorkoutTrack={...track,events:[
      {kind:"lap",startMs:start+300000,endMs:start+300000},
      {kind:"segment",startMs:start+400000,endMs:start+800000},
      {kind:"lap",startMs:start+600000,endMs:start+600000},
      {kind:"marker",startMs:start+900000,endMs:start+900000}
    ]};
    expect(recordedHealthWindows(legacy).filter(e=>e.kind==="lap").map(e=>[e.startMs,e.endMs,e.legacy])).toEqual([[start,start+300000,true],[start+300000,start+600000,true]]);
    expect(recordedHealthWindows(legacy).filter(e=>e.kind==="segment")).toHaveLength(1);
  });
  it("rejects invalid event bounds and coarse distance aggregates as usable splits",()=>{
    expect(validWorkoutTrack({...track,events:[{kind:"segment",startMs:start,endMs:start+3600001}]})).toBe(false);
    expect(validWorkoutTrack({...track,events:[{kind:"activity",startMs:start,endMs:start+1000,durationSec:500}]})).toBe(false);
    const coarse:WorkoutTrack={...track,points:[{timeMs:start,sampleEndMs:start+3600000,segment:0,distanceDeltaM:10000}]};
    expect(distanceSpans(coarse,"run")).toEqual([]);
  });
});
