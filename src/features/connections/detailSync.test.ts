import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "../../lib/storage";
import type {AppState,Workout} from "../../types";
import type {WorkoutTrack} from "../../coaching/tracks";
import {reviewSegments,reviewedWindows} from "../../coaching/segmentation";
import {applyAutomaticDetail,detailCandidates,defaultDetailPreferences,nativeDetailCoverage} from "./detailSync";
const start=Date.parse("2026-12-06T06:00:00Z"),id="healthkit-00000000-0000-4000-8000-000000000001";
const workout:Workout={id,date:"2026-12-06",startDate:new Date(start).toISOString(),sport:"run",durationMin:30,distanceKm:5,source:"apple-health",sourceName:"Watch",intent:"easy",notes:"Kept"};
const settings={...defaultDetailPreferences(),enabled:true};
const state=(w=workout):AppState=>({...initialState(),workouts:[w],connections:{healthEnabled:true,healthStatus:"ready",healthCloud:{workoutIds:[id],dailyKeys:[],recoveryKeys:[]}}});
const track:WorkoutTrack={version:1,format:"healthkit",startMs:start,workoutEndMs:start+1800000,points:[{timeMs:start,segment:0,heartRate:140},{timeMs:start+1000,segment:0,heartRate:141}],laps:[],events:[{kind:"segment",startMs:start,endMs:start+600000}],nativeRead:{version:2,routeRequested:false}};
const result={workoutId:id,sport:"run",track,warnings:[]};
describe("automatic native workout details",()=>{
  it("prioritizes recent and explicitly opened cloud-owned records, not arbitrary backups",()=>{
    expect(detailCandidates(state(),settings,"2026-12-06").map(w=>w.id)).toEqual([id]);
    expect(detailCandidates(state(),settings,"2027-02-06")).toEqual([]);
    expect(detailCandidates(state(),settings,"2027-02-06",id)).toHaveLength(1);
    expect(detailCandidates({...state(),connections:undefined},settings,"2026-12-06")).toEqual([]);
    expect(detailCandidates(state({...workout,nativeDetailsDisabled:true}),settings,"2026-12-06")).toEqual([]);
  });
  it("attaches raw series and actual events to the same workout without touching annotations",()=>{
    const next=applyAutomaticDetail(state(),id,undefined,result,false);
    expect(next.outcome).toBe("saved");
    expect(next.state.workouts[0]).toMatchObject({id,notes:"Kept",track});
    expect(parseBackup(JSON.stringify(next.state)).workouts[0].track).toEqual(track);
    expect(nativeDetailCoverage(next.state)).toMatchObject({raw:1,events:1,hr:1,gps:0});
    expect(detailCandidates(next.state,settings,"2026-12-06")).toEqual([]);
  });
  it("does not replace user-selected TCX tracks, removed data, or a changed workout",()=>{
    const file={...track,format:"tcx" as const,events:undefined,nativeRead:undefined,workoutEndMs:undefined};
    expect(applyAutomaticDetail(state({...workout,track:file}),id,file,result,false).outcome).toBe("changed");
    expect(applyAutomaticDetail(state({...workout,nativeDetailsDisabled:true}),id,undefined,result,false).outcome).toBe("changed");
    expect(applyAutomaticDetail({...state(),workouts:[]},id,undefined,result,false).outcome).toBe("changed");
    expect(applyAutomaticDetail(state({...workout,track}),id,undefined,result,false).outcome).toBe("changed");
  });
  it("adds source event metadata and missing streams to a legacy track while preserving reviewed times and old HR",()=>{
    const old:WorkoutTrack={version:1,format:"healthkit",startMs:start,points:[{timeMs:start,segment:0,heartRate:130},{timeMs:start+600000,segment:0,heartRate:135}],laps:[]};
    const w={...workout,track:old};
    const windows=[{role:"quality" as const,startMs:start,endMs:start+600000}];
    const withReview={...w,segmentReview:reviewSegments(w,windows)};
    const r={...result,track:{...track,points:[...track.points,{timeMs:start+2000,segment:0,watts:200}]}};
    const next=applyAutomaticDetail(state(withReview),id,old,r,false);
    expect(next.outcome).toBe("saved");
    expect(next.state.workouts[0].track?.points.filter(p=>p.heartRate!==undefined).map(p=>p.heartRate)).toEqual([130,135]);
    expect(next.state.workouts[0].track?.points.some(p=>p.watts===200)).toBe(true);
    expect(reviewedWindows(next.state.workouts[0])).toEqual(windows);
  });
  it("requires matching GPS consent and can recheck an upgraded route separately",()=>{
    const routed={...result,track:{...track,points:[{timeMs:start,segment:0,latitude:32,longitude:34}],nativeRead:{version:2 as const,routeRequested:true}}};
    expect(applyAutomaticDetail(state(),id,undefined,routed,false).outcome).toBe("invalid");
    expect(applyAutomaticDetail(state(),id,undefined,routed,true).outcome).toBe("saved");
    expect(detailCandidates(state({...workout,track}),{...settings,includeRoute:true},"2026-12-06")).toHaveLength(1);
  });
});
