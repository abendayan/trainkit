import {describe,it,expect} from "vitest";
import type {AppState,Workout,CheckIn} from "../types";
import {initialState} from "../lib/storage";
import {buildTrainingLoadContext,buildRecoveryContext,personalObservation} from "./trainingContext";
const end=Date.parse("2026-12-06T00:00:00Z"),day=(n:number)=>new Date(end-n*86400000).toISOString().slice(0,10);
const w=(id:string,n:number,minutes=40,rpe?:number,sport:Workout["sport"]="run"):Workout=>({id,date:day(n),sport,durationMin:minutes,distanceKm:sport==="run"?6:undefined,rpe,intent:"easy",source:"manual",sourceName:"Manual"});
const check=(n:number,fatigue=2):CheckIn=>({date:day(n),fatigue,stress:2,soreness:2});
const state=(workouts:Workout[]):AppState=>({...initialState(),workouts});
describe("coverage-aware training and recovery context",()=>{
  it("uses disjoint complete-day windows, leaves today separate and preserves zero RPE",()=>{
    const s=state([w("today",0,90,9),w("last",1,40,0),w("recent",7,50,5),w("prior",8,60,4),w("older",35,30,3),w("outside",36,100,10),w("future",-1,200,10)]);
    const r=buildTrainingLoadContext(s,day(0));
    expect(r.recent).toMatchObject({minutes:90,sessions:2,ratedCount:2,load:250});
    expect(r.previous).toMatchObject({minutes:60,load:240});
    expect(r.today.minutes).toBe(90);expect(r.baseline.minutes).toBe(90);expect(r.loadChange).toBe(10);
    expect(r.earlierWeeklyMedianMinutes).toBeUndefined();
    expect(r.days.find(x=>x.date===day(2))?.load).toBeUndefined();
  });
  it("does not impute RPE, count calendar plans, or combine strength bookings with actual load",()=>{
    const s=state([w("rated",1,40,4),w("missing",2,60),w("prior",8,60,4),w("excluded",3,900,10)]);
    s.insights={matches:[],excludedWorkoutIds:["excluded"],perWorkout:{},ftpHistory:[]};
    s.athlete={events:[],equipment:[],fuel:[],context:[],strength:[{id:"s",date:day(1),durationMin:50,status:"done",routineId:"nhs-foundations"},{id:"p",date:day(2),durationMin:100,status:"planned",routineId:"nhs-foundations"}]};
    const r=buildTrainingLoadContext(s,day(0));
    expect(r.recent).toMatchObject({minutes:100,ratedMinutes:40,ratedCount:1,load:160,strengthBlocks:1,strengthBookedMinutes:50});
    expect(r.loadChange).toBeUndefined();expect(r.excludedCount).toBe(1);
  });
  it("discloses possible duplicates and withholds comparisons rather than silently dropping records",()=>{
    const s=state([w("one",1,40,4),{...w("two",1,40,4),sourceName:"Watch"},w("prior",8,40,4)]);
    const r=buildTrainingLoadContext(s,day(0));
    expect(r.recent).toMatchObject({sessions:2,duplicatePairs:1,duplicateReview:true});
    expect(r.loadChange).toBeUndefined();
    expect(buildTrainingLoadContext(s,day(0),"Manual").recent.sessions).toBe(1);
  });
  it("requires observed earlier weeks for a descriptive baseline",()=>{
    const runs=[w("a",8,40),w("b",15,50),w("c",22,60),w("d",29,70)];
    expect(buildTrainingLoadContext(state(runs),day(0)).earlierWeeklyMedianMinutes).toBe(55);
  });
  it("uses separate recent and baseline windows and rejects stale or insufficient data",()=>{
    const points=[...Array.from({length:14},(_,i)=>({date:day(i+3),value:140+i})),{date:day(0),value:130},{date:day(1),value:132},{date:day(-1),value:999}];
    const r=personalObservation(points,"restingHeartRate","Watch",day(0));
    expect(r).toMatchObject({status:"comparable",recentMedian:131,baselineDays:14,baselineMedian:146.5,recentDays:2});
    expect(r.baselineQ1).toBeCloseTo(143.25);expect(r.difference).toBe(-15.5);
    expect(personalObservation(points.filter(p=>p.date<day(2)),"hrv","Watch",day(0)).status).toBe("stale");
    expect(personalObservation([{date:day(0),value:10}],"sleep","Manual",day(0)).status).toBe("insufficient");
  });
  it("keeps sources distinct and review items dated, without reading future symptoms",()=>{
    const s=state([w("recent",1,40)]);
    s.checkIns=[...Array.from({length:14},(_,i)=>check(i+3,i%2?2:3)),{...check(0,5),illness:true,pain:2},check(1,5),{...check(-1,5),illness:true}];
    s.recoveryMetrics=[{date:day(0),source:"A",hrvMs:45},{date:day(0),source:"B",hrvMs:70}];
    const r=buildRecoveryContext(s,day(0));
    expect(r.metrics.filter(x=>x.key==="hrv")).toHaveLength(2);
    expect(r.review.map(x=>x.id)).toEqual(expect.arrayContaining(["illness:"+day(0),"pain:"+day(0),"fatigue:Manual check-in","rpe-coverage"]));
    expect(r.review.some(x=>x.id==="illness:"+day(-1))).toBe(false);
    expect(r).not.toHaveProperty("readiness");
  });
});
