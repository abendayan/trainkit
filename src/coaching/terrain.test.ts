import {describe,it,expect} from "vitest";
import {terrainAnalysis,summarizeTerrain,terrainRuns} from "./terrain";
import type {TrackPoint,WorkoutTrack} from "./tracks";
const start=Date.parse("2026-12-06T06:00:00Z");
const point=(sec:number,attrs:Partial<TrackPoint>,segment=0):TrackPoint=>({timeMs:start+sec*1000,segment,...attrs});
const make=(points:TrackPoint[]):WorkoutTrack=>({version:1,format:"tcx",startMs:start,points,laps:[]});
describe("terrain analysis",()=>{
  it("measures uphill and downhill grades over sustained recorded distance windows",()=>{
    const track=make(Array.from({length:21},(_,i)=>point(i*5,{distanceM:i*10,altitudeM:i<=10?20+i*.5:25-(i-10)*.5})));
    const r=terrainAnalysis(track,"run"),s=summarizeTerrain(r);
    expect(r.source).toBe("recorded-distance");
    expect(r.windows.map(w=>[w.distanceM,w.gradePct,w.direction])).toEqual([[100,5,"uphill"],[100,-5,"downhill"]]);
    expect(s.coveredDistanceM).toBe(200);expect(s.netElevationChangeM).toBe(0);
    expect(s.longestUphill?.distanceM).toBe(100);expect(s.steepestDownhill?.gradePct).toBe(-5);
    expect(summarizeTerrain(r,{startMs:start,endMs:start+50000}).byDirection[0].distanceM).toBe(100);
    expect(summarizeTerrain(r,{startMs:start+1000,endMs:start+50000}).windows).toBe(0);
  });
  it("never invents a climb through a gap or across a recording boundary",()=>{
    const points=Array.from({length:6},(_,i)=>point(i*5,{distanceM:i*10,altitudeM:i*.5}));
    points.push(...Array.from({length:6},(_,i)=>point(100+i*5,{distanceM:100+i*10,altitudeM:20+i*.5},1)));
    const r=terrainAnalysis(make(points),"run");
    expect(r.windows.map(w=>w.distanceM)).toEqual([50,50]);
    expect(r.windows.every(w=>Math.abs(w.gradePct-5)<1e-6)).toBe(true);
    expect(terrainRuns(r.windows)).toHaveLength(2);
  });
  it("can fall back to GPS-only horizontal distance and reject poor elevation accuracy",()=>{
    const points=Array.from({length:21},(_,i)=>point(i*5,{latitude:32+i*10/111194.9266,longitude:34,altitudeM:i*.5,horizontalAccuracyM:5,verticalAccuracyM:5}));
    const r=terrainAnalysis(make(points),"run");
    expect(r.source).toBe("gps-horizontal");
    expect(r.windows[0].gradePct).toBeCloseTo(5,1);
    expect(terrainAnalysis(make(points.map(p=>({...p,verticalAccuracyM:60}))),"run").windows).toEqual([]);
    expect(terrainAnalysis(make(points.map(p=>({...p,altitudeM:undefined}))),"run").source).toBeUndefined();
  });
  it("merges contiguous windows on the same slope and keeps source measurements unchanged",()=>{
    const track=make(Array.from({length:31},(_,i)=>point(i*5,{distanceM:i*10,altitudeM:i*.3})));
    const before=JSON.stringify(track),r=terrainAnalysis(track,"run");
    expect(summarizeTerrain(r).longestUphill?.distanceM).toBeCloseTo(300,6);
    expect(summarizeTerrain(r).longestUphill?.meanGradePct).toBeCloseTo(3,6);
    expect(JSON.stringify(track)).toBe(before);
  });
});
