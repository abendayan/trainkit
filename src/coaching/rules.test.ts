import {describe,it,expect} from "vitest";
import type {AppState,Workout,ScheduledSession} from "../types";
import {initialState,parseBackup} from "../lib/storage";
import {evaluateCoachingRules,decideCoachingRule,pendingCoachingRules} from "./rules";
import {journalFor,appendReviewedRule,recordManualObservation,removeManualDecision} from "./journal";
import {buildFeedback} from "./feedback";
import type {FeedbackDraft} from "./feedback";
import {civilDay,dateString} from "../lib/planner";

const today="2026-12-06",now=new Date(2026,11,6,12);
const date=(days:number)=>dateString(civilDay(today)!+days*86400000);
const workout=(id:string,days:number,km=6,extra:Partial<Workout>={}):Workout=>({id,date:date(days),sport:"run",durationMin:40,distanceKm:km,intent:"easy",source:"manual",sourceName:"Manual",rpe:3,...extra});
const session=(id="quality",days=0,km=12):ScheduledSession=>({id,enrollmentId:"e",templateId:"t",sport:"run",date:date(days),week:1,sequence:1,title:"Quality run",distanceKm:km,status:"planned",detail:"",sourceUrl:"",prescription:{version:1,purpose:"threshold",layout:"within-session",coverage:"partial",provenance:"athlete",blocks:[{role:"quality",movement:"run",distanceM:4000}]}});
const state=(workouts:Workout[]=[]):AppState=>({...initialState(),workouts});
const fb=(draft:FeedbackDraft)=>buildFeedback(draft,now);
const rule=(s:AppState,schedule:ScheduledSession[],id:string)=>evaluateCoachingRules(s,schedule,today).find(r=>r.ruleId===id);
describe("deterministic coaching rules",()=>{
  it("does not manufacture readiness or missing-data recommendations when there are no relevant records or plans",()=>{
    expect(evaluateCoachingRules(state(),[],today)).toEqual([]);
    const s=state();const rec=evaluateCoachingRules(s,[session()],today);
    expect(rec.map(r=>r.ruleId)).toEqual(["checkin"]);
    expect(rec[0].requiresApproval).toBe(true);
    expect(rec[0].limitations).toContain("not a medical screening");
  });
  it("prioritizes today's reported symptoms without reviving old reports or allowing acknowledgement to imply clearance",()=>{
    const s=state();s.checkIns=[{date:date(-1),fatigue:5,soreness:4,stress:4,illness:true},{date:today,fatigue:5,soreness:2,stress:2,pain:3}];
    const schedule=[session()];
    const rec=evaluateCoachingRules(s,schedule,today);
    expect(rec.map(r=>r.ruleId)).toEqual(["symptoms"]);
    const accepted=decideCoachingRule(s,schedule,today,rec[0],"accepted","Review before running",now);
    expect(rule(accepted,schedule,"symptoms")?.reviewed).toBe("accepted");
    expect(accepted.overrides).toEqual(s.overrides);
    const normal={...s,checkIns:[s.checkIns[0],{date:today,fatigue:2,soreness:2,stress:2,illness:false,pain:0}]};
    expect(rule(normal,schedule,"symptoms")).toBeUndefined();
  });
  it("uses current reported fatigue and actual uncompleted plan sessions",()=>{
    const s=state();s.checkIns=[{date:today,fatigue:4,soreness:2,stress:2}];
    expect(rule(s,[session()],"recovery")?.evidence.some(e=>e.label==="Today's fatigue")).toBe(true);
    const w=workout("w",0);
    const linked={...s,workouts:[w],insights:{matches:[{sessionId:"quality",workoutId:w.id,outcome:"full" as const}],perWorkout:{},excludedWorkoutIds:[],ftpHistory:[]}};
    expect(rule(linked,[session()],"recovery")).toBeUndefined();
    expect(rule(s,[{...session(),status:"skipped"}],"recovery")).toBeUndefined();
    expect(rule(s,[{...session(),progression:"skills"}],"recovery")).toBeUndefined();
  });
  it("uses distinct personal recovery signals rather than counting duplicate sensor sources as separate metrics",()=>{
    const s=state();s.checkIns=Array.from({length:16},(_,i)=>({date:date(-i-3),fatigue:i%2?2:3,soreness:2,stress:2}));
    s.checkIns.push({date:date(-1),fatigue:4,soreness:2,stress:2},{date:today,fatigue:3,soreness:2,stress:2});
    // Two current metrics from different types, not two HR sources.
    for(const source of ["A","B"]){s.dailyMetrics.push(...Array.from({length:16},(_,i)=>({date:date(-i-3),restingHeartRate:i%2?55:60,source})),{date:date(-1),restingHeartRate:70,source},{date:today,restingHeartRate:70,source});}
    expect(rule(s,[session()],"recovery")).toBeDefined();
    s.checkIns=s.checkIns.map(c=>({...c,fatigue:2}));
    expect(rule(s,[session()],"recovery")).toBeUndefined();
  });
  it("compares the planned longer run only with sufficiently covered past running, never a future or excluded run",()=>{
    const runs=[-22,-18,-14,-10,-5,-1].map((d,i)=>workout("r"+i,d,10));
    const s=state([...runs,workout("future",1,100),workout("excluded",-2,100)]);
    s.insights={matches:[],perWorkout:{},excludedWorkoutIds:["excluded"],ftpHistory:[]};
    expect(rule(s,[session("next",0,11),session("long",2,12)],"distance")?.sessionId).toBe("long");
    expect(rule(s,[session("next",0,11)],"distance")).toBeUndefined();
    expect(rule(state(runs.slice(0,4)),[session("next",0,20)],"distance")).toBeUndefined();
    expect(rule(state([...runs,workout("missing",-3,6,{distanceKm:undefined})]),[session("next",0,20)],"distance")).toBeUndefined();
    expect(rule(state([...runs,workout("duplicate",-1,10)]),[session("next",0,20)],"distance")).toBeUndefined();
    expect(rule(s,[{...session("bike",0,20),sport:"bike"}],"distance")).toBeUndefined();
  });
  it("keeps athlete-reported fueling, execution and sensor evidence separate from estimates and ignores excluded/future data",()=>{
    const w=workout("w",0,10,{feedback:fb({execution:"stopped-early",energy:"dipped",hrSensor:"suspect"})});
    const s=state([w,workout("later",1,8,{feedback:w.feedback}),workout("ignored",-1,8,{feedback:w.feedback})]);
    s.insights={matches:[{sessionId:"quality",workoutId:"w",outcome:"full"}],perWorkout:{},excludedWorkoutIds:["ignored"],ftpHistory:[]};
    const rec=evaluateCoachingRules(s,[session()],today);
    expect(rec.map(r=>r.ruleId)).toEqual(["execution","fueling","sensor"]);
    expect(rec.every(r=>r.workoutId==="w")).toBe(true);
    expect(rec.find(r=>r.ruleId==="fueling")?.evidence.some(e=>e.text.includes("intake unknown"))).toBe(true);
    expect(rec.find(r=>r.ruleId==="execution")?.title).toContain("completion link");
  });
  it("preserves zero RPE and reports missing effort without treating it as zero",()=>{
    const s=state([workout("rated",-1,6,{rpe:0}),workout("missing",-2,6,{rpe:undefined})]);
    expect(rule(s,[],"loadCoverage")?.evidence.some(e=>e.text.includes("1 of 2"))).toBe(true);
    expect(rule(state([workout("rated",-1,6,{rpe:0})]),[],"loadCoverage")).toBeUndefined();
  });
  it("is deterministic, nonmutating, persists reviews and reopens only changed evidence",()=>{
    const w=workout("w",0,6,{feedback:fb({hrSensor:"suspect"})});
    const s=state([w]),before=JSON.stringify(s),rec=evaluateCoachingRules(s,[],today);
    expect(evaluateCoachingRules(s,[],today)).toEqual(rec);
    expect(JSON.stringify(s)).toBe(before);
    const chosen=rec.find(x=>x.ruleId==="sensor")!;
    const next=decideCoachingRule(s,[],today,chosen,"declined","Already checked",now);
    expect(next.workouts).toBe(s.workouts);expect(next.overrides).toBe(s.overrides);
    expect(pendingCoachingRules(evaluateCoachingRules(next,[],today))).toEqual([]);
    expect(decideCoachingRule(next,[],today,chosen,"accepted","",now)).toBe(next);
    const saved=parseBackup(JSON.stringify(next));
    expect(journalFor(saved).decisions[0]).toMatchObject({origin:"rule-review",rule:{id:"sensor",version:1},disposition:"declined",evidence:chosen.evidence});
    const withNote=recordManualObservation(s,{date:today,topic:"training",title:"Other observation",note:"Kept"},now);
    const merged=appendReviewedRule(withNote,journalFor(next).decisions[0]);
    expect(journalFor(merged).observations).toHaveLength(1);
    const changed={...saved,workouts:[{...w,feedback:fb({hrSensor:"suspect",gpsSensor:"suspect"})}]};
    expect(rule(changed,[],"sensor")?.reviewed).toBeUndefined();
    expect(()=>decideCoachingRule(changed,[],today,chosen,"accepted","",now)).toThrow("evidence changed");
    expect(rule(removeManualDecision(saved,journalFor(saved).decisions[0].id),[],"sensor")?.reviewed).toBeUndefined();
  });
});
