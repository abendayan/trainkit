import {describe,it,expect} from "vitest";
import {distanceSpans,proposeSegments,reviewSegments,reviewedWindows,summarizeSegment,trackEnd} from "./segmentation";
import type {Workout} from "../types";
import type {WorkoutPrescription} from "./prescriptions";
import type {TrackPoint,WorkoutTrack} from "./tracks";
const start=Date.parse("2026-12-06T06:00:00Z");
const point=(sec:number,attrs:Partial<TrackPoint>,segment=0):TrackPoint=>({timeMs:start+sec*1000,segment,...attrs});
const make=(points:TrackPoint[],laps:WorkoutTrack["laps"]=[]):WorkoutTrack=>({version:1,format:"tcx",startMs:start,points,laps});
const workout=(track:WorkoutTrack,durationMin=1):Workout=>({id:"test",sport:"run",date:"2026-12-06",source:"file",sourceName:"TCX",durationMin,intent:"unspecified",track});
const ordered:WorkoutPrescription={version:1,purpose:"threshold",layout:"ordered",coverage:"complete",provenance:"athlete",blocks:[{role:"warmup",movement:"run",distanceM:60},{role:"quality",movement:"run",distanceM:120},{role:"cooldown",movement:"run",distanceM:60}]};
describe("workout segmentation",()=>{
  it("proposes source-ordered distance blocks only with continuous distance coverage",()=>{
    const track=make(Array.from({length:61},(_,i)=>point(i,{distanceM:i*4,heartRate:140})));
    const w=workout(track);
    const blocks=proposeSegments(w,ordered);
    expect(blocks.map(b=>[b.role,(b.startMs-start)/1000,(b.endMs-start)/1000])).toEqual([["warmup",0,15],["quality",15,45],["cooldown",45,60]]);
    const summary=summarizeSegment(track,"run",blocks[1]);
    expect(summary).toMatchObject({measuredDistanceM:120,distanceCoverage:1,elapsedSec:30,avgHeartRate:140,recordedDistancePaceSecKm:250});
    expect(proposeSegments(workout({...track,points:track.points.filter((_,i)=>i>0)}),ordered)).toEqual([]);
  });
  it("does not bridge gaps, distance resets or segments",()=>{
    const track=make([point(0,{distanceM:0}),point(1,{distanceM:4}),point(2,{distanceM:8}),point(60,{distanceM:200}),point(61,{distanceM:0}),point(62,{distanceM:4},1)]);
    expect(distanceSpans(track,"run").map(s=>s.distanceM)).toEqual([4,4]);
    const summary=summarizeSegment(track,"run",{startMs:start,endMs:trackEnd(track)});
    expect(summary.measuredDistanceM).toBe(8);
    expect(summary.recordedDistancePaceSecKm).toBeUndefined();
  });
  it("preserves interval quantities and refuses overlapping native distances",()=>{
    const track:WorkoutTrack={...make([point(0,{distanceDeltaM:4,sampleEndMs:start+1000}),point(1,{distanceDeltaM:5,sampleEndMs:start+2000}),point(3,{distanceDeltaM:6,sampleEndMs:start+5000}),point(4,{distanceDeltaM:6,sampleEndMs:start+6000})]),format:"healthkit"};
    expect(distanceSpans(track,"run").map(s=>s.distanceM)).toEqual([4,5]);
  });
  it("suggests recorded quality lap groups without assuming the other roles",()=>{
    const durations=[360,300,300,360],laps=durations.map((d,i)=>({startMs:start+durations.slice(0,i).reduce((a,b)=>a+b,0)*1000,durationSec:d,distanceM:1000}));
    const track=make([point(0,{distanceM:0}),point(1320,{distanceM:4000})],laps);
    const partial:WorkoutPrescription={...ordered,layout:"within-session",coverage:"partial",blocks:[{role:"quality",movement:"run",distanceM:2000}]};
    const candidates=proposeSegments(workout(track,22),partial);
    expect(candidates[0]).toMatchObject({role:"quality",startMs:start+360000,endMs:start+960000,method:"recorded-laps"});
    expect(candidates.every(c=>c.role==="quality")).toBe(true);
  });
  it("excludes flagged HR and keeps athlete review separate and tied to the recording",()=>{
    const track=make([point(0,{heartRate:140}),point(1,{heartRate:190}),point(2,{heartRate:140}),point(3,{heartRate:141})]);
    const w=workout(track),win={role:"quality" as const,startMs:start,endMs:start+3000};
    const summary=summarizeSegment(track,"run",win);
    expect(summary.avgHeartRate).toBe(140);
    expect(summary.excludedHrSamples).toBe(1);
    const review=reviewSegments(w,[win]);
    expect(reviewedWindows({...w,segmentReview:review})).toEqual([win]);
    expect(reviewedWindows({...w,segmentReview:review,track:{...track,points:[...track.points,point(4,{heartRate:142})]}})).toEqual([]);
    expect(()=>reviewSegments(w,[win,win])).toThrow(/overlap/);
  });
});
