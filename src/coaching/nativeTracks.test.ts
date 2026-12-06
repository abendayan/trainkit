import { describe, expect, it } from "vitest";
import { attachNativeTrack, validateNativeTrackResult, validWorkoutTrack, trackCoverage } from "./tracks";
import type { NativeTrackResult } from "./tracks";
import { initialState, parseBackup } from "../lib/storage";
import type { Workout } from "../types";
const workout: Workout = {id:"healthkit-00000000-0000-4000-8000-000000000001",sport:"run",date:"2026-12-06",startDate:"2026-12-06T06:00:00Z",durationMin:30,distanceKm:5,source:"apple-health",sourceName:"Watch",intent:"easy",notes:"Windy"};
const startMs = Date.parse(workout.startDate!);
const result: NativeTrackResult = {workoutId:workout.id,sport:"run",warnings:[],track:{version:1,format:"healthkit",startMs,points:[{timeMs:startMs,segment:0,heartRate:130,sampleEndMs:startMs+1000},{timeMs:startMs+1000,segment:0,distanceDeltaM:3, sampleEndMs:startMs+2000},{timeMs:startMs+2000,segment:1,latitude:32,longitude:34,horizontalAccuracyM:5,gpsSpeedMps:3}],laps:[],seriesSources:{heartRate:"associated:com.apple.health",distanceDeltaM:"associated:com.apple.health",gps:"associated:com.apple.health"}}};
describe("native raw track import", () => {
  it("preserves sparse quantity intervals, provenance and existing workout identity", () => {
    const state = {...initialState(),workouts:[workout]};
    expect(validateNativeTrackResult(workout,result)).toBe(true);
    const next = attachNativeTrack(state,workout.id,result);
    expect(next.workouts[0]).toEqual({...workout,track:result.track});
    expect(parseBackup(JSON.stringify(next))).toEqual(next);
    expect(trackCoverage(result.track)).toMatchObject({points:3,heartRate:1,distance:1,gps:1,speed:1});
  });
  it("rejects unrelated or stale responses and invalid quantity intervals", () => {
    expect(validateNativeTrackResult(workout,{...result,workoutId:"other"})).toBe(false);
    expect(validateNativeTrackResult({...workout,startDate:"2026-12-06T07:00:00Z"},result)).toBe(false);
    expect(validateNativeTrackResult({...workout,source:"manual"},result)).toBe(false);
    expect(validWorkoutTrack({...result.track,points:[{timeMs:startMs,segment:0,sampleEndMs:startMs-1,heartRate:140}]})).toBe(false);
    expect(validWorkoutTrack({...result.track,seriesSources:{bogus:"source"}})).toBe(false);
    expect(()=>attachNativeTrack(initialState(),workout.id,result)).toThrow();
  });
});
