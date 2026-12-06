import { describe,it,expect } from "vitest";
import { analyzeTrackQuality,gpsDistanceM } from "./trackQuality";
import type { TrackPoint,WorkoutTrack } from "./tracks";
const startMs=Date.parse("2026-12-06T06:00:00Z");
const make=(points:TrackPoint[]):WorkoutTrack=>({version:1,format:"tcx",startMs,points,laps:[]});
const p=(seconds:number,values:Partial<TrackPoint>,segment=0):TrackPoint=>({timeMs:startMs+seconds*1000,segment,...values});
describe("raw track quality",()=>{
  it("flags isolated HR spikes and implausible values without mutating the raw track",()=>{
    const track=make([p(0,{heartRate:138}),p(1,{heartRate:190}),p(2,{heartRate:140}),p(3,{heartRate:0}),p(4,{heartRate:141})]);
    const original=JSON.stringify(track);
    const report=analyzeTrackQuality(track,"run");
    expect(report.flags).toEqual(expect.arrayContaining([expect.objectContaining({code:"hr-spike",pointIndex:1,level:"suspect"}),expect.objectContaining({code:"outside-hr-bounds",pointIndex:3,level:"invalid"})]));
    expect(report.metrics.heartRate.invalidSamples).toBe(1);
    expect(report.flags.some(f=>f.metric==="heartRate"&&f.pointIndex===2)).toBe(false);
    expect(report.metrics.gps.samples).toBe(0);
    expect(JSON.stringify(track)).toBe(original);
  });
  it("measures gaps in each sparse series, not in unrelated measurements or across explicit segments",()=>{
    const track=make([p(0,{heartRate:138}),p(1,{distanceM:3}),p(2,{heartRate:139}),p(4,{heartRate:140}),p(5,{watts:200}),p(70,{heartRate:142}),p(200,{heartRate:140},1)]);
    const r=analyzeTrackQuality(track,"run");
    expect(r.metrics.heartRate.gapCount).toBe(1);
    expect(r.metrics.heartRate.largestGapSec).toBe(66);
    expect(r.flags.filter(f=>f.code==="sampling-gap").map(f=>f.pointIndex)).toEqual([5]);
  });
  it("flags impossible-looking GPS movement and same-segment distance resets, not normal small changes",()=>{
    const r=analyzeTrackQuality(make([p(0,{latitude:32,longitude:34,distanceM:10}),p(1,{latitude:32.001,longitude:34,distanceM:30}),p(2,{latitude:32.00101,longitude:34,distanceM:1}),p(3,{distanceM:0},1)]),"run");
    expect(r.flags).toEqual(expect.arrayContaining([expect.objectContaining({code:"gps-speed",pointIndex:1}),expect.objectContaining({code:"distance-reset",pointIndex:2})]));
    expect(r.flags.some(f=>f.pointIndex===3)).toBe(false);
    expect(gpsDistanceM({latitude:0,longitude:179.999},{latitude:0,longitude:-179.999})).toBeCloseTo(222.39,1);
  });
  it("uses recorded accuracy and interval endpoints conservatively",()=>{
    const r=analyzeTrackQuality(make([p(0,{latitude:32,longitude:34,horizontalAccuracyM:60,distanceDeltaM:4,sampleEndMs:startMs+3000}),p(1,{latitude:32.0004,longitude:34,horizontalAccuracyM:60}),p(2,{distanceDeltaM:3,sampleEndMs:startMs+4000})]),"run");
    expect(r.flags.filter(f=>f.code==="gps-poor-accuracy")).toHaveLength(2);
    expect(r.flags.some(f=>f.code==="gps-speed")).toBe(false);
    expect(r.flags.some(f=>f.code==="distance-overlap")).toBe(true);
  });
});
