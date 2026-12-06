import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "../lib/storage";
import type {AppState,ScheduledSession,Workout,PlanDefinition} from "../types";
import {emptyAthlete,validateAthlete} from "../features/athlete/model";
import type {AthleteState,StrengthBooking} from "../features/athlete/model";
import type {StrengthEmphasis,StrengthExercise,StrengthRoutine,StrengthSessionLog} from "./strengthTraining";
import {scheduleStrengthRoutine,recordStrengthLog,suggestStrengthExercise,validateResistance,validateStrengthLog,validateStrengthRoutine} from "./strengthTraining";
import {buildConcurrentContext,concurrentSchedule,strengthCalendarReview,plannedEnduranceDemand} from "./concurrentTraining";
import {evaluateCoachingRules,decideCoachingRule} from "./rules";
const today="2026-12-06",tomorrow="2026-12-07",yesterday="2026-12-05",now=new Date(2026,11,6,12);
const w=(id:string,date:string,extra:Partial<Workout>={}):Workout=>({id,date,sport:"run",durationMin:60,distanceKm:10,intent:"hard",source:"manual",sourceName:"Manual",...extra});
const session=(id:string,date:string,sport:Workout["sport"]="run",purpose:"threshold"|"easy"|"long"="threshold"):ScheduledSession=>({
 id,enrollmentId:"e",templateId:"t",sport,date,week:1,sequence:1,title:purpose==="easy"?"Easy session":purpose==="long"?"Long workout":"Quality workout",distanceKm:10,durationMin:60,status:"planned",detail:"Source",sourceUrl:"",
 prescription:{version:1,purpose,layout:"within-session",coverage:"partial",provenance:"athlete",blocks:[{role:purpose==="threshold"?"quality":"main",movement:sport,distanceM:3000}]}
});
const exercise:StrengthExercise={id:"exercise",name:"Band squat",setup:{variant:"Same anchor, stance, tempo and range",resistance:{kind:"band-resist",label:"Brand X · blue + orange"}},measure:"reps",sides:"both",targets:[8,8],rangeMin:6,rangeMax:12,minRir:2,restSec:120};
const routine=(emphasis?:StrengthEmphasis):StrengthRoutine=>({id:"routine",version:1,revision:1,name:"Strength session",notes:"",...(emphasis?{emphasis}:{}),exercises:[exercise]});
const a=(r=routine("lower")):AthleteState=>({...emptyAthlete(),strengthRoutines:[r]});
const booking=(id:string,date:string,status:StrengthBooking["status"]="planned",emphasis:StrengthEmphasis="lower",log?:StrengthSessionLog):StrengthBooking=>({id,date,status,durationMin:45,routineId:"custom-strength",routine:routine(emphasis),...(log?{log}:{})});
const log=(patch:Partial<StrengthSessionLog>={}):StrengthSessionLog=>({version:1,recordedAt:now.toISOString(),outcome:"full",durationMin:35,sessionRpe:6,emphasis:"lower",notes:"",exercises:[{exerciseId:exercise.id,setup:exercise.setup,notes:"",sets:[{slot:1,amount:8,rir:3,quality:"clean"},{slot:2,amount:8,rir:3,quality:"clean"}]}],...patch});
const state=(workouts:Workout[]=[],strength:StrengthBooking[]=[],r=routine("lower")):AppState=>({...initialState(),workouts,athlete:{...a(r),strength}});
describe("combined strength and endurance review",()=>{
 it("retains sport totals, actual strength time and rated load without adding booked time or future workouts",()=>{
  const s=state([w("r","2026-12-04"),w("b",yesterday,{sport:"bike",distanceKm:undefined}),w("future",tomorrow),w("ignored",yesterday,{durationMin:100}),w("today",today)],
   [booking("logged","2026-12-04","done","lower",log()),booking("partial",yesterday,"done","upper",log({durationMin:undefined,sessionRpe:8,outcome:"partial",emphasis:"upper"})),booking("legacy",yesterday,"done"),booking("planned",today),booking("future-done",tomorrow,"done","lower",log()),booking("skip",yesterday,"skipped")]);
  s.insights={matches:[],perWorkout:{},excludedWorkoutIds:["ignored"],ftpHistory:[]};
  const c=buildConcurrentContext(s,[],today);
  expect(c.recent).toMatchObject({start:"2026-11-29",end:yesterday,enduranceSessions:2,enduranceMinutes:120,strengthLogged:2,strengthMarkedDone:1,strengthActualMinutes:35,strengthBookedMinutes:135,strengthDurationCount:1,strengthRatedCount:1,strengthRpeLoad:210,strengthSetEntries:4,bothDays:2});
  expect(c.recent.sports.find(x=>x.sport==="bike")).toMatchObject({sessions:1,distanceCount:0});
  expect(c.days.find(x=>x.date===tomorrow)?.endurance).toEqual([]);
  expect(c.days.find(x=>x.date===tomorrow)?.strength).toEqual([]);
  expect(c.upcoming.plannedStrength).toBe(1);
  expect(c).not.toHaveProperty("readiness");
 });
 it("preserves zero session RPE and unknown actual duration, and validates new optional fields with old data",()=>{
  const s=state([],[booking("zero",yesterday,"done","lower",log({sessionRpe:0})),booking("unknown","2026-12-04","done","lower",log({sessionRpe:undefined,durationMin:undefined}))]);
  const c=buildConcurrentContext(s,[],today);
  expect(c.recent).toMatchObject({strengthRpeLoad:0,strengthRatedCount:1,strengthActualMinutes:35,strengthDurationCount:1});
  expect(validateStrengthLog(log({sessionRpe:11}),routine())).toBe(false);
  expect(validateStrengthLog(log({emphasis:"legs" as StrengthEmphasis}),routine())).toBe(false);
  expect(validateStrengthRoutine({...routine(),emphasis:"both" as StrengthEmphasis})).toBe(false);
  expect(validateAthlete(s.athlete)).toBe(true);
  expect(parseBackup(JSON.stringify(s)).athlete).toEqual(JSON.parse(JSON.stringify(s.athlete)));
 });
 it("uses the accepted actual recording rather than counting the linked workout as a second planned session",()=>{
  const s=state([w("actual",today)], [booking("strength",today)]);
  const schedule=[session("linked",today),session("second",tomorrow,"bike")];
  s.insights={matches:[{sessionId:"linked",workoutId:"actual",outcome:"full"}],perWorkout:{},excludedWorkoutIds:[],ftpHistory:[]};
  const c=buildConcurrentContext(s,schedule,today);
  expect(c.days.find(d=>d.date===today)?.endurance.map(e=>[e.id,e.kind])).toEqual([["actual","recorded"]]);
  expect(c.upcoming.plannedEndurance).toBe(1);
  expect(c.reviews.some(r=>r.secondId==="linked")).toBe(false);
  expect(c.reviews.some(r=>r.kind==="endurance-endurance")).toBe(true);
  s.insights.matches=[];
  const unlinked=buildConcurrentContext(s,schedule,today);
  expect(unlinked.days.find(d=>d.date===today)?.unresolvedPlans[0]).toContain("possible same-day recording");
  expect(unlinked.upcoming.plannedEndurance).toBe(1);
  s.insights.matches=[{sessionId:"linked",workoutId:"actual",outcome:"partial"}];
  expect(buildConcurrentContext(s,schedule,today).days.find(d=>d.date===today)?.unresolvedPlans[0]).toContain("partial");
 });
 it("checks explicit strength focus against source-demanding work without claiming recovery intervals",()=>{
  const s=state(),schedule=[session("long",tomorrow,"run","long")];
  expect(strengthCalendarReview(s,routine("lower"),today,today,schedule)[0]?.text).toContain("Actual hours between sessions are unknown");
  expect(strengthCalendarReview(s,routine("full"),today,today,schedule)).toHaveLength(1);
  expect(strengthCalendarReview(s,routine(),today,today,schedule)[0]?.uncertain).toBe(true);
  expect(strengthCalendarReview(s,routine("upper"),today,today,schedule)).toEqual([]);
  expect(strengthCalendarReview(s,routine("upper"),today,today,[session("swim",today,"swim")])).toHaveLength(1);
  expect(strengthCalendarReview(s,routine("lower"),today,today,[session("easy",tomorrow,"run","easy")])).toEqual([]);
  expect(strengthCalendarReview(s,routine("lower"),yesterday,today,schedule)).toEqual([]);
  expect(plannedEnduranceDemand(s,{...session("long",tomorrow),prescription:undefined}).demand).toBe("unknown");
 });
 it("keeps historical pairing separate, ignores skipped or future-dated actual logs, and flags upcoming cross-sport demands",()=>{
  const s=state([w("old",yesterday),w("future",tomorrow)],[
    booking("old-strength",yesterday,"done","lower",log({emphasis:"lower"})),booking("ignored",today,"skipped"),booking("upper",today,"planned","upper")]);
  const schedule=[session("bike",today,"bike"),session("swim",tomorrow,"swim"),{...session("skip",today),status:"skipped" as const}];
  const c=buildConcurrentContext(s,schedule,today);
  expect(c.reviews.some(x=>x.firstId==="old-strength"&&x.secondId==="old")).toBe(false);
  expect(c.reviews.some(x=>x.firstId==="old-strength"&&x.secondId==="bike")).toBe(true);
  expect(c.reviews.some(x=>x.firstId==="upper"&&x.secondId==="swim")).toBe(true);
  expect(c.reviews.some(x=>x.firstId==="upper"&&x.secondId==="bike")).toBe(false);
  expect(c.reviews.some(x=>x.kind==="endurance-endurance"&&x.firstId==="bike"&&x.secondId==="swim")).toBe(true);
  expect(c.reviews.some(x=>x.firstId==="ignored"||x.secondId==="skip")).toBe(false);
  expect(buildConcurrentContext(s,schedule,today)).toEqual(c);
 });
 it("withholds a proposed strength progression when relevant endurance work appears, but does not alter authored targets",()=>{
  const r=routine("lower"),s=state([],[booking("past","2026-12-03","done","lower",log())],r);
  const initial=suggestStrengthExercise(s,r,exercise,tomorrow,today);
  expect(initial.kind).toBe("increase-reps");
  const changed={...s,workouts:[w("new-actual",today)]};
  const next=suggestStrengthExercise(changed,r,exercise,tomorrow,today);
  expect(next.kind).toBe("review");
  expect(next.reason).toContain("combined endurance and strength");
  expect(next.targets).toEqual(exercise.targets);
  expect(()=>scheduleStrengthRoutine(changed,changed.athlete!,r.id,tomorrow,40,today,[initial])).toThrow("no longer available");
  const bookingResult=scheduleStrengthRoutine(changed,changed.athlete!,r.id,tomorrow,40,today);
  expect(bookingResult.strength.at(-1)?.routine?.exercises[0].targets).toEqual(exercise.targets);
  expect(bookingResult.strength.at(-1)?.progression).toBeUndefined();
 });
 it("preserves band resistance identity and treats changed band-resistance combinations as a new context",()=>{
  const r=routine("lower"),s=state([],[booking("past","2026-12-03","done","lower",log())],r);
  expect(validateResistance(exercise.setup.resistance)).toBe(true);
  expect(validateResistance({kind:"band-resist",label:"Blue + orange",kg:14})).toBe(false);
  expect(suggestStrengthExercise(s,r,exercise,tomorrow,today).kind).toBe("increase-reps");
  const changed={...exercise,setup:{...exercise.setup,resistance:{kind:"band-resist" as const,label:"Brand X · blue + white"}}};
  expect(suggestStrengthExercise(s,{...r,exercises:[changed]},changed,tomorrow,today).kind).toBe("review");
  const movedAnchor={...exercise,setup:{...exercise.setup,variant:"Different anchor height"}};
  expect(suggestStrengthExercise(s,{...r,exercises:[movedAnchor]},movedAnchor,tomorrow,today).kind).toBe("review");
 });
 it("uses current source schedule, including moves and accepted completion, for progression review",()=>{
  const r=routine("lower"),s=state([],[booking("past","2026-12-03","done","lower",log())],r);
  const t=session("e:t",tomorrow);
  const plan:PlanDefinition={id:"personal-combined",title:"Test plan",provider:"Athlete",sport:"run",weeks:1,sessionsPerWeek:1,summary:"",prerequisite:"",sourceUrl:"",sourceNote:"",mode:"embedded",sessions:[{...t,id:"t"}]};
  s.personalPlans=[plan];s.enrollments=[{id:"e",planId:plan.id,startDate:tomorrow,trainingDays:[1],createdAt:now.toISOString()}];
  const schedule=concurrentSchedule(s);
  expect(schedule[0].date).toBe(tomorrow);
  expect(suggestStrengthExercise(s,r,exercise,tomorrow,today).kind).toBe("review");
  s.overrides[schedule[0].id]={date:"2026-12-10"};
  expect(suggestStrengthExercise(s,r,exercise,tomorrow,today).kind).toBe("increase-reps");
 });
 it("records evidence-linked concurrent coaching reviews without modifying the plan",()=>{
  const s=state([],[booking("planned",today)]);
  const schedule=[session("quality",tomorrow)];
  const rec=evaluateCoachingRules(s,schedule,today).find(r=>r.ruleId==="concurrent")!;
  expect(rec).toBeDefined();
  expect(rec.evidence[0].ref).toMatchObject({kind:"strength-booking",id:"planned"});
  const next=decideCoachingRule(s,schedule,today,rec,"accepted","Review spacing",now);
  expect(next.overrides).toEqual(s.overrides);expect(next.athlete).toBe(s.athlete);
  expect(parseBackup(JSON.stringify(next)).coaching?.decisions[0].rule?.id).toBe("concurrent");
  expect(evaluateCoachingRules(next,schedule,today).find(r=>r.ruleId==="concurrent")?.reviewed).toBe("accepted");
 });
});
