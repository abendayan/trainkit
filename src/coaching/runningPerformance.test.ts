import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "../lib/storage";
import {emptyInsights} from "../features/insights/model";
import {captureCoachingState} from "../features/connections/coachingState";
import {buildRunningPerformance,sessionRunningTarget,riegelSeconds,performanceVdot,marathonSeconds} from "./runningPerformance";
import {emptyRunningCalibration,parseRaceTime,validRunningAnchors,validateRunningCalibration,upsertRaceResult} from "./runningCalibration";
import type {RaceResult,RunningCalibration} from "./runningCalibration";
import type {AppState,ScheduledSession,Workout} from "../types";
const today="2026-12-08";
const race:RaceResult={id:"5k",date:"2026-12-01",distanceKm:5,timeSec:1500,confirmed:true};
const workout=(id:string,date:string,extra:Partial<Workout>={}):Workout=>({id,date,sport:"run",source:"manual",sourceName:"Manual",intent:"easy",durationMin:56,distanceKm:8,avgHeartRate:138,...extra});
const state=(cal:RunningCalibration=emptyRunningCalibration(),workouts:Workout[]=[]):AppState=>({...initialState(),insights:{...emptyInsights(),runningCalibration:cal},workouts});
const session=(title:string,extra:Partial<ScheduledSession>={}):ScheduledSession=>({id:"s",enrollmentId:"e",templateId:"t",week:1,sequence:1,sport:"run",title,date:today,status:"planned",detail:"",sourceUrl:"",...extra});
describe("running performance equations",()=>{
 it("uses the published 1.07 Riegel exponent and Daniels oxygen-cost/duration units",()=>{
   expect(riegelSeconds(1500,5,10)).toBeCloseTo(1500*2**1.07,8);
   expect(performanceVdot(5,1500)).toBeCloseTo(38.3,1);
   expect(performanceVdot(0,1500)).toBeUndefined();
   expect(marathonSeconds(race,40)).toBeCloseTo(15599,0);
   expect(marathonSeconds(race,80)!).toBeLessThan(marathonSeconds(race,40)!);
   expect(marathonSeconds(race,5)).toBeUndefined();
 });
 it("does not mistake ordinary runs, future efforts or old PRs for maximal races",()=>{
   const cal={...emptyRunningCalibration(),races:[{...race,id:"old",date:"2026-07-01"},{...race,id:"future",date:"2026-12-09"}]};
   const p=buildRunningPerformance(state(cal,[workout("w",today,{intent:"hard"})]),[],today);
   expect(p.reference).toBeUndefined();expect(p.estimates).toEqual([]);expect(p.targets.threshold.pace).toBeUndefined();
 });
 it("keeps actual race results separate and withholds a marathon training pace for unadjusted equivalence",()=>{
   const p=buildRunningPerformance(state({version:1,races:[race]}),[],today);
   expect(p.estimates.find(e=>e.distanceKm===5)).toMatchObject({kind:"recorded",seconds:1500});
   expect(p.estimates.find(e=>e.distanceKm===42.195)?.kind).toBe("equivalent-only");
   expect(p.targets["marathon-pace"].pace).toBeUndefined();
   const q=buildRunningPerformance(state({version:1,races:[race],mileage:{date:today,kmPerWeek:40}}),[],today);
   expect(q.estimates.find(e=>e.distanceKm===42.195)?.kind).toBe("mileage-model");
   expect(q.targets["marathon-pace"].pace).toBeDefined();
 });
 it("uses a closer recent race for marathon, excludes a superseded fitness period and excluded linked race",()=>{
   const half:RaceResult={id:"hm",date:"2026-11-25",distanceKm:21.0975,timeSec:6600,confirmed:true,workoutId:"half"};
   const old10:RaceResult={id:"10",date:"2026-09-20",distanceKm:10,timeSec:3100,confirmed:true};
   const st=state({version:1,races:[race,half,old10],mileage:{date:today,kmPerWeek:60}});
   const p=buildRunningPerformance(st,[],today);
   expect(p.reference?.id).toBe("5k");expect(p.races.map(r=>r.id)).toEqual(["5k","hm"]);expect(p.estimates.find(e=>e.distanceKm===42.195)?.source.id).toBe("hm");
   st.insights!.excludedWorkoutIds=["half"];expect(buildRunningPerformance(st,[],today).estimates.find(e=>e.distanceKm===42.195)?.source.id).toBe("5k");
 });
 it("uses four completed recorded seven-day periods without assuming missing weeks or ambiguous duplicate mileage",()=>{
   const dates=["2026-12-01","2026-12-03","2026-11-25","2026-11-27","2026-11-18","2026-11-20","2026-11-11","2026-11-13"];
   const records=dates.map((d,i)=>workout(String(i),d,{distanceKm:15,durationMin:105}));
   const st=state({version:1,races:[race]},records);
   expect(buildRunningPerformance(st,[],today).mileage).toMatchObject({kmPerWeek:30,basis:"recorded"});
   expect(buildRunningPerformance({...st,workouts:records.slice(0,6)},[],today).mileage).toBeUndefined();
   expect(buildRunningPerformance({...st,workouts:[...records,{...records[0],id:"dup"}]},[],today).mileage).toBeUndefined();
 });
 it("learns observed easy pace from independent days and excludes poor-quality, contradictory and duplicate records",()=>{
   const st=state({version:1,races:[],hr:{date:today,easyCap:145,recoveryCap:140,thresholdHr:172,maxHr:190}},[
     workout("a","2026-12-01"),workout("b","2026-12-02",{durationMin:57}),workout("c","2026-12-03",{durationMin:55}),
     workout("fast","2026-12-04",{durationMin:35,avgHeartRate:160}),workout("hard","2026-12-05",{intent:"hard"}),
     workout("d","2026-12-06"),workout("d2","2026-12-06"),workout("suspect","2026-12-07",{feedback:{version:1,reportedAt:"2026-12-07T08:00:00.000Z",hrSensor:"suspect"}})
   ]);
   const p=buildRunningPerformance(st,[],today);
   expect(p.easy?.days).toBe(3);expect(p.easy?.pace.fast).toBeCloseTo(416.25,8);expect(p.easy?.pace.slow).toBeCloseTo(423.75,8);
   expect(p.targets.recovery.hr).toMatchObject({max:140,approximate:false});expect(p.targets.easy.hr).toMatchObject({max:145,approximate:false});expect(p.targets.threshold.hr?.max).toBe(172);
   expect(p.targets.vo2max.hr).toBeUndefined();
   expect(buildRunningPerformance(state({version:1,races:[race]}),[],today).targets.easy.hr).toBeUndefined();
 });
 it("preserves source race pace, separates quality blocks and refuses mixed or ambiguous instructions",()=>{
   const p=buildRunningPerformance(state({version:1,races:[race]}),[],today);
   const s=session("Lactate threshold 13 km",{prescription:{version:1,purpose:"threshold",layout:"within-session",coverage:"partial",provenance:"published",blocks:[{role:"quality",movement:"run",distanceM:8000,target:{kind:"race-pace",distancesM:[15000,21097.5]}}]}});
   const t=sessionRunningTarget(s,p)!;expect(t.qualityOnly).toBe(true);expect(t.pace?.fast).toBeCloseTo(riegelSeconds(1500,5,15)!/15,8);expect(t.pace?.slow).toBeCloseTo(riegelSeconds(1500,5,21.0975)!/21.0975,8);
   expect(sessionRunningTarget({...s,sport:"bike"},p)).toBeUndefined();
   expect(sessionRunningTarget({...s,status:"done"},p)).toBeUndefined();
   expect(sessionRunningTarget(session("Recovery 6 km a.m. 4 km p.m."),p)).toBeUndefined();
   expect(sessionRunningTarget(session("Long run · distance needs review"),p)).toBeUndefined();
   expect(sessionRunningTarget(session("Easy run 8 km"),p)?.kind).toBe("easy");
   expect(sessionRunningTarget({...s,prescription:{...s.prescription!,blocks:[{role:"quality",movement:"run",distanceM:8000,target:{kind:"heart-rate",min:150,max:170}}]}},p)).toBeUndefined();
 });
 it("validates persisted inputs, preserves backup/cloud data, and never changes the plan",()=>{
   expect(parseRaceTime("1:59:03")).toBe(7143);expect(parseRaceTime("25:00")).toBe(1500);expect(parseRaceTime("25:99")).toBeUndefined();
   expect(validRunningAnchors({date:today,easyCap:160,thresholdHr:150})).toBe(false);
   expect(validateRunningCalibration({version:1,races:[{...race,confirmed:false}]})).toBe(false);
   const cal=upsertRaceResult(emptyRunningCalibration(),race);
   const st=state(cal);
   expect(parseBackup(JSON.stringify(st)).insights?.runningCalibration).toEqual(cal);
   expect(captureCoachingState(st).insights.runningCalibration).toEqual(cal);
   const before=JSON.stringify(st);buildRunningPerformance(st,[],today);expect(JSON.stringify(st)).toBe(before);
 });
});
