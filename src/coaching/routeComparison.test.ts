import {describe,it,expect} from "vitest";
import {routeAnchors,matchRoutes,similarWorkouts,compareHistoricalRoutes} from "./routeComparison";
import type {Workout} from "../types";
import type {TrackPoint,WorkoutTrack} from "./tracks";
import {initialState} from "../lib/storage";
const start=Date.parse("2026-12-06T06:00:00Z");
const north=(m:number)=>32+m/111194.9266;
const make=(date:number,offset:number,length:number,reverse=false,shift=0):WorkoutTrack=>{
  const points:TrackPoint[]=Array.from({length:length/10+1},(_,i)=>({timeMs:date+i*4000,segment:0,latitude:north(offset+(reverse?length-i*10:i*10)),longitude:34+shift,distanceM:i*10,heartRate:140}));
  return {version:1,format:"fit",startMs:date,points,laps:[]};
};
const w=(id:string,track:WorkoutTrack):Workout=>({id,sport:"run",date:new Date(track.startMs).toISOString().slice(0,10),startDate:new Date(track.startMs).toISOString(),durationMin:(track.points.at(-1)!.timeMs-track.startMs)/60000,distanceKm:track.points.at(-1)!.distanceM!/1000,source:"file",sourceName:"FIT",intent:"easy",track});
describe("historical route matching",()=>{
  it("finds shared same-direction geometry within different-length runs",()=>{
    const a=make(start,0,3000),b=make(start-86400000,500,2000,false,.00004);
    const result=matchRoutes(routeAnchors(a,"run"),routeAnchors(b,"run"));
    expect(result.limited).toBe(false);
    expect(result.match?.current.distanceM).toBeGreaterThanOrEqual(1900);
    expect((result.match!.current.startMs-start)/1000).toBeCloseTo(200,-1);
    expect(result.match?.meanSeparationM).toBeLessThan(10);
    expect(result.match?.ambiguous).toBe(false);
  });
  it("rejects reversed direction, crossing points, and incomplete GPS",()=>{
    const a=make(start,0,1000);
    expect(matchRoutes(routeAnchors(a,"run"),routeAnchors(make(start-86400000,0,1000,true),"run")).match).toBeUndefined();
    expect(matchRoutes(routeAnchors(a,"run"),routeAnchors(make(start-86400000,0,1000,false,.005),"run")).match).toBeUndefined();
    const interrupted={...a,points:a.points.map((p,i)=>i===50?{...p,horizontalAccuracyM:100}:p)};
    // Neither continuous side reaches the required shared length after breaking.
    expect(matchRoutes(routeAnchors(a,"run"),routeAnchors(interrupted,"run")).match).toBeUndefined();
  });
  it("does not treat an explicit recording boundary as a shared continuous path",()=>{
    const a=make(start,0,1000);
    const b={...a,points:a.points.map((p,i)=>({...p,segment:Math.floor(i/40)}))};
    expect(matchRoutes(routeAnchors(a,"run"),routeAnchors(b,"run")).match).toBeUndefined();
  });
  it("flags repeated-path ambiguity",()=>{
    const a=make(start,0,1000);
    const past=make(start-86400000,0,1000);
    const repeated={...past,points:[...past.points,...past.points.map(p=>({...p,timeMs:p.timeMs+600000,segment:1}))]};
    expect(matchRoutes(routeAnchors(a,"run"),routeAnchors(repeated,"run")).match?.ambiguous).toBe(true);
  });
  it("ranks context independently of measured pace or HR and excludes future and ignored activities",()=>{
    const now=w("now",make(start,0,1000)),past=w("past",make(start-86400000,0,1000));
    const future=w("future",make(start+86400000,0,1000));
    const excluded=w("excluded",make(start-2*86400000,0,1000));
    const state={...initialState(),workouts:[now,past,future,excluded],insights:{matches:[],excludedWorkoutIds:["excluded"],perWorkout:{now:{conditions:"wind"},past:{conditions:"calm"}},ftpHistory:[]}};
    expect(similarWorkouts(state,now).map(x=>x.workout.id)).toEqual(["past"]);
    expect(similarWorkouts(state,now)[0].context.find(x=>x.field==="Conditions")?.status).toBe("different");
    const compared=compareHistoricalRoutes(state,now);
    expect(compared.scanned).toBe(1);
    expect(compared.matches[0].previousMetrics.avgHeartRate).toBe(140);
    expect(compared.matches[0].route.current.distanceM).toBeGreaterThanOrEqual(950);
  });
});
