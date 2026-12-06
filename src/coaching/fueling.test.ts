import {describe,it,expect} from "vitest";
import type {AppState,Workout,ScheduledSession} from "../types";
import type {FuelEntry} from "../features/athlete/model";
import {emptyAthlete,validateAthlete} from "../features/athlete/model";
import {initialState,parseBackup} from "../lib/storage";
import {buildFeedback} from "./feedback";
import {defaultPlanning} from "../features/planning/model";
import {exportCalendar} from "../features/planning/calendar";
import {buildWorkoutReport} from "./workoutReport";
import {evaluateCoachingRules} from "./rules";
import {fuelGuidance,saveStructuredFuel,fuelTotals,fuelPlanCurrent,fuelPlanCalendarText,comparableFuelHistory,fuelReview,fuelComparisonSession,validFuelDetail} from "./fueling";
import type {FuelDraft,FuelItem} from "./fueling";
const today="2026-12-06",now=new Date(2026,11,6,12);
const s:ScheduledSession={id:"e:s",templateId:"s",enrollmentId:"e",sport:"run",week:1,sequence:1,title:"Long run",date:today,status:"planned",distanceKm:20,detail:"Source workout",sourceUrl:""};
const w:Workout={id:"w",date:today,sport:"run",durationMin:120,distanceKm:20,intent:"easy",source:"manual",sourceName:"Manual",rpe:3,feedback:buildFeedback({energy:"stable",gut:"no-issues"},now)};
const state=():AppState=>({...initialState(),athlete:emptyAthlete()});
const gel:FuelItem={id:"gel",name:"Label gel",phase:"during",quantity:1,carbsG:25,fluidMl:0,sodiumMg:50,minute:25,repeat:{count:4,everyMin:25}};
const drink:FuelItem={id:"drink",name:"Label drink",phase:"during",quantity:2,carbsG:20,fluidMl:250,sodiumMg:100};
const meal:FuelItem={id:"meal",name:"Breakfast",phase:"before",quantity:1,carbsG:50,fluidMl:200};
const plan:FuelDraft={durationMin:120,carbTargetGph:70,fluidTargetMlph:300,items:[gel,drink,meal],notes:"Practice on long run"};
function planned(base=state(),draft=plan,expected?:FuelEntry,session=s){
  return {...base,athlete:saveStructuredFuel(base,base.athlete!,[session],{kind:"plan",id:session.id},draft,expected,today)};
}
const actual:FuelDraft={durationMin:120,items:[{...gel,repeat:undefined,minute:undefined,quantity:3},drink,meal],completeCarbs:true,completeFluid:true,completeSodium:true,tolerance:5,notes:"Felt good"};
function consumed(base:AppState,workout=w,draft=actual,expected?:FuelEntry){
  return {...base,athlete:saveStructuredFuel(base,base.athlete!,[s],{kind:"actual",id:workout.id},draft,expected,today)};
}
const linked=(base:AppState):AppState=>({...base,workouts:[w],insights:{matches:[{sessionId:s.id,workoutId:w.id,outcome:"full"}],perWorkout:{},excludedWorkoutIds:[],ftpHistory:[]}});
describe("structured workout fueling",()=>{
 it("keeps general carbohydrate references duration-sensitive without prescribing an individual dose",()=>{
  expect(fuelGuidance(undefined).kind).toBe("unknown");
  expect(fuelGuidance(40).kind).toBe("brief");
  expect(fuelGuidance(50).kind).toBe("short");
  expect(fuelGuidance(60).kind).toBe("overlap");
  expect(fuelGuidance(120)).toMatchObject({kind:"endurance",min:30,max:60});
  expect(fuelGuidance(151)).toMatchObject({kind:"prolonged",max:90});
 });
 it("expands explicit repeated servings and counts drink carbohydrate once, excluding pre/post exercise",()=>{
  const base=planned(),entry=base.athlete!.fuel[0],t=fuelTotals(entry);
  expect(t.carbsG).toMatchObject({known:140,complete:true,perHour:70});
  expect(t.fluidMl).toMatchObject({known:500,complete:true,perHour:250});
  expect(t.sodiumMg).toMatchObject({known:400,complete:true,perHour:200});
  expect(fuelTotals(entry,"before").carbsG.known).toBe(50);
  expect(fuelTotals(entry,"before").carbsG.perHour).toBeUndefined();
  expect(base.overrides).toEqual({});
  expect(base.athlete!.fuel[0].durationMin).toBe(120);
 });
 it("withholds unknown or incomplete actual totals, preserving explicitly confirmed zero",()=>{
  const base=linked(state()),partial=consumed(base,w,{...actual,completeCarbs:false,completeFluid:false});
  expect(fuelTotals(partial.athlete!.fuel[0]).carbsG).toMatchObject({known:115,complete:false});
  expect(fuelTotals(partial.athlete!.fuel[0]).carbsG.perHour).toBeUndefined();
  const none=consumed(base,w,{durationMin:120,items:[],completeCarbs:true,completeFluid:false,completeSodium:false,notes:"No carbs during"});
  expect(fuelTotals(none.athlete!.fuel[0]).carbsG).toMatchObject({known:0,complete:true,perHour:0});
  expect(fuelTotals(none.athlete!.fuel[0]).fluidMl.known).toBeUndefined();
  expect(()=>consumed(base,w,{...actual,items:[{...drink,carbsG:undefined}]})).toThrow("complete actual totals");
 });
 it("rejects repeated actual servings, impossible times, invalid measurements and duplicate structured records",()=>{
  const base=state();
  expect(()=>planned(base,{...plan,items:[{...gel,repeat:{count:6,everyMin:25}}]})).toThrow();
  expect(()=>planned(base,{...plan,items:[{...gel,quantity:-1}]})).toThrow();
  expect(()=>planned(base,{...plan,items:[{...gel,carbsG:-2}]})).toThrow();
  expect(()=>consumed(linked(base),w,{...actual,items:[gel]})).toThrow();
  const saved=planned();
  const e=saved.athlete!.fuel[0];
  expect(validFuelDetail({...e,detail:{...e.detail,version:2}})).toBe(false);
  expect(validateAthlete({...saved.athlete!,fuel:[e,{...e,id:"duplicate"}]})).toBe(false);
  expect(()=>planned(saved,plan,undefined)).toThrow("changed");
 });
 it("keeps exact original source identity through a date move and withholds changed-source preparation",()=>{
  const base=planned(),e=base.athlete!.fuel[0],moved={...s,date:"2026-12-08"};
  expect(fuelPlanCurrent(e,moved)).toBe(true);
  expect(fuelPlanCurrent(e,{...s,distanceKm:24})).toBe(false);
  expect(fuelPlanCalendarText(e,{...s,distanceKm:24})).toContain("needs review");
  expect(fuelPlanCalendarText(e,moved)).toContain("repeat every 25 min");
  expect(()=>planned(linked(base),plan,e)).toThrow("uncompleted");
  const updated=planned(base,{...plan,carbTargetGph:60},e);
  expect(updated.athlete!.fuel).toHaveLength(1);
  expect(updated.athlete!.fuel[0].id).toBe(e.id);
 });
 it("compares actual during-exercise rates only with a current valid linked preparation",()=>{
  const base=consumed(linked(planned())),session=fuelComparisonSession(base,[s],w);
  expect(session?.id).toBe(s.id);
  const r=fuelReview(base,w,session);
  expect(r.comparison).toEqual({actualGph:57.5,targetGph:70,difference:-12.5});
  expect(r.fluidComparison).toEqual({actualMlph:250,targetMlph:300,difference:-50});
  expect(fuelReview(base,w,{...s,distanceKm:25}).comparison).toBeUndefined();
  expect(fuelReview(base,w).comparison).toBeUndefined();
  expect(fuelReview(base,{...w,date:"2026-12-05"},s).totals).toBeUndefined();
  const changed={...base,insights:{...base.insights!,matches:[{sessionId:s.id,workoutId:w.id,outcome:"partial" as const}]}};
  expect(fuelComparisonSession(changed,[s],w)).toBeUndefined();
 });
 it("uses the same accepted-link guard in the fueling review and workout report",()=>{
  const base=consumed(linked(planned()));
  const reportFuel=(st:AppState,session:ScheduledSession)=>buildWorkoutReport(st,[session],w.id,{scanRoutes:false}).sections.find(x=>x.id==="fuel")!;
  const valid=reportFuel(base,s);
  expect(valid.rows?.find(x=>x.label==="Actual versus saved carbohydrate target")?.value).toBe("57.5 vs 70 g/h");
  const excluded={...base,insights:{...base.insights!,excludedWorkoutIds:[w.id]}};
  const contradicted={...base,workouts:[{...w,feedback:buildFeedback({execution:"modified"},now)}]};
  const partial={...base,insights:{...base.insights!,matches:[{sessionId:s.id,workoutId:w.id,outcome:"partial" as const}]}};
  const cases:[AppState,ScheduledSession][]=[
    [excluded,s],[contradicted,s],[partial,s],
    [base,{...s,status:"skipped"}],[base,{...s,progression:"skills"}],
    [base,{...s,sport:"bike"}],
  ];
  for(const [st,session] of cases){
    const workout=st.workouts[0];
    expect(fuelComparisonSession(st,[session],workout)).toBeUndefined();
    const review=fuelReview(st,workout,session);
    expect(review.comparison).toBeUndefined();
    expect(review.fluidComparison).toBeUndefined();
    expect(review.totals?.carbsG.known).toBe(115);
    const section=reportFuel(st,session);
    expect(section.rows?.some(x=>x.label.startsWith("Actual versus saved"))).toBe(false);
    expect(section.facts.some(x=>x.id==="fuel-match-review")).toBe(true);
    expect(section.rows?.find(x=>x.label==="Carbohydrate during exercise")?.value).toBe("115 g");
  }
 });
 it("does not sum a legacy entry again, and retains unscoped notes across backup and export",()=>{
  const base=consumed(linked(planned()));
  base.athlete!.fuel.push({id:"legacy",kind:"actual",date:today,workoutId:w.id,foods:"Older duplicate note",carbsG:115,notes:""});
  base.athlete!.fuel.push({id:"legacy-plan",kind:"plan",date:today,sessionId:s.id,foods:"Old plan",carbsG:100,notes:""});
  const saved=parseBackup(JSON.stringify(base));
  expect(saved.athlete).toEqual(JSON.parse(JSON.stringify(base.athlete)));
  expect(fuelReview(saved,w,s).totals?.carbsG.known).toBe(115);
  expect(fuelReview(saved,w,s).legacy).toHaveLength(1);
  const report=buildWorkoutReport(saved,[s],w.id,{scanRoutes:false}),fuel=report.sections.find(x=>x.id==="fuel")!;
  expect(fuel.rows?.find(x=>x.label==="Carbohydrate during exercise")?.value).toBe("115 g");
  expect(fuel.facts.some(x=>x.id==="fuel-legacy")).toBe(true);
  const ics=exportCalendar([s],defaultPlanning(saved),false,{fuel:saved.athlete!.fuel}).replace(/\r\n /g,"");
  expect(ics).toContain("Label gel");expect(ics).toContain("70 g/h");expect(ics).not.toContain("Older duplicate note");expect(ics).not.toContain("Old plan");
 });
 it("compares earlier same-intent same-sport structured observations without treating favorable feedback as a prescription",()=>{
  const older={...w,id:"prior",date:"2026-12-02"},poor={...w,id:"poor",date:"2026-12-03",feedback:buildFeedback({energy:"dipped",gut:"mild-issues"},now)},unknown={...w,id:"unknown",date:"2026-12-04",feedback:undefined},different={...w,id:"bike",date:"2026-12-01",sport:"bike" as const};
  let base={...state(),workouts:[older,poor,unknown,different,w,{...w,id:"future",date:"2026-12-07"}]};
  for(const x of [older,poor,unknown,different,w])base=consumed(base,x) as typeof base;
  const rows=comparableFuelHistory(base,"run",120,"easy",today,w.id);
  expect(rows.map(x=>x.workout.id)).toEqual(["unknown","poor","prior"]);
  expect(rows.filter(x=>x.supported).map(x=>x.workout.id)).toEqual(["prior"]);
  expect(rows.find(x=>x.workout.id==="poor")?.concern).toBe(true);
  expect(comparableFuelHistory(base,"run",120,undefined,today)).toEqual([]);
  base.insights={matches:[],perWorkout:{},excludedWorkoutIds:["prior"],ftpHistory:[]};
  expect(comparableFuelHistory(base,"run",120,"easy",today).some(x=>x.workout.id==="prior")).toBe(false);
 });
 it("creates a versioned tolerance review with known intake, without altering the schedule or inferring a cause",()=>{
  const base=consumed({...state(),workouts:[{...w,feedback:undefined}]},{...w,feedback:undefined},{...actual,tolerance:2});
  const result=evaluateCoachingRules(base,[],today).find(r=>r.ruleId==="fueling")!;
  expect(result).toMatchObject({version:2,workoutId:w.id,requiresApproval:true});
  expect(result.evidence.some(x=>x.label==="Recorded intake tolerance"&&x.text==="2/5")).toBe(true);
  expect(result.evidence.some(x=>x.text.includes("57.5 g/h"))).toBe(true);
  expect(result.limitations).toContain("does not establish underfueling");
  expect(base.overrides).toEqual({});
 });
});
