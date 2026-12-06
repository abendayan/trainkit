import {describe,it,expect} from "vitest";
import type {AppState,PlanDefinition,PlanTemplate,Workout} from "../../types";
import {initialState,parseBackup} from "../../lib/storage";
import {emptyAthlete} from "../athlete/model";
import {defaultPlanning,planningFor,undoAdaptation} from "./model";
import {adaptiveSchedule,previewAdaptiveOptions,decideAdaptiveOption} from "./adaptivePlanning";
import type {AdaptiveInput} from "./adaptivePlanning";
import {journalFor} from "../../coaching/journal";

const today="2026-12-07",id="e:q1";
const template=(id:string,week:number,sequence:number,purpose:"threshold"|"easy",durationMin:number|undefined=40):PlanTemplate=>({
  id,week,sequence,title:purpose==="threshold"?"Threshold run":"Easy run",durationMin,distanceKm:purpose==="threshold"?10:6,detail:"Source prescription",sourceUrl:"https://example.com/plan",
  prescription:{version:1,purpose,layout:"within-session",coverage:"partial",provenance:"athlete",blocks:[{role:purpose==="threshold"?"quality":"main",movement:"run",distanceM:purpose==="threshold"?4000:6000}]}
});
function fixture(){
  const plan:PlanDefinition={id:"personal-adaptive",title:"Example",sport:"run",provider:"Athlete",weeks:2,sessionsPerWeek:2,summary:"Example",prerequisite:"Example",sourceUrl:"https://example.com",sourceNote:"Original",mode:"embedded",sessions:[template("q1",1,1,"threshold"),template("e1",1,2,"easy"),template("q2",2,1,"threshold"),template("e2",2,2,"easy")]};
  const state:AppState={...initialState(),profile:{name:"",daysAvailable:[0,1,2,3,4,5,6],weeklyBudgetMin:500,weekStartsOn:1},personalPlans:[plan],enrollments:[{id:"e",planId:plan.id,startDate:today,trainingDays:[1,4],createdAt:"2026-12-01T12:00:00Z"}]};
  state.planning=defaultPlanning(state);state.planning.days=state.planning.days.map(x=>({...x,minutes:120}));
  return state;
}
const input:AdaptiveInput={sessionId:id,intent:"move"};
const options=(s:AppState,i:AdaptiveInput=input,asOf=today)=>previewAdaptiveOptions(s,i,asOf);
const move=(s:AppState)=>options(s).options.find(o=>o.kind==="move"&&o.changes[0].to==="2026-12-08")!;
const swap=(s:AppState)=>options(s).options.find(o=>o.kind==="swap")!;
const activity=(date:string):Workout=>({id:"w",date,sport:"run",durationMin:40,distanceKm:6,intent:"easy",source:"manual",sourceName:"Manual"});
describe("source-preserving adaptive plan options",()=>{
  it("previews a deterministic free-day move and same-source-week easy swap without changing the state",()=>{
    const s=fixture(),before=JSON.stringify(s),a=options(s),b=options(s);
    expect(a).toEqual(b);expect(JSON.stringify(s)).toBe(before);
    expect(move(s)).toMatchObject({kind:"move",changes:[{sessionId:id,from:today,to:"2026-12-08"}]});
    expect(swap(s).changes.map(c=>[c.sessionId,c.from,c.to])).toEqual([[id,today,"2026-12-10"],["e:e1","2026-12-10",today]]);
    const next=decideAdaptiveOption(s,move(s),"accepted",today);
    const after=adaptiveSchedule(next).find(x=>x.id===id)!;
    const original=adaptiveSchedule(s).find(x=>x.id===id)!;
    expect(after).toMatchObject({date:"2026-12-08",distanceKm:original.distanceKm,prescription:original.prescription});
    expect(next.personalPlans).toBe(s.personalPlans);expect(next.workouts).toBe(s.workouts);
    expect(planningFor(next).history[0].adaptive?.kind).toBe("move");
    expect(journalFor(next).decisions[0].evidence.some(e=>e.label==="Source session")).toBe(true);
    expect(options(next).blocked.join(" ")).toContain("adjustment");
  });
  it("keeps a declined proposal and its source evidence without editing the schedule",()=>{
    const s=fixture(),o=move(s),next=decideAdaptiveOption(s,o,"declined",today);
    expect(next.overrides).toEqual(s.overrides);
    expect(planningFor(next).history[0]).toMatchObject({decision:"declined",adaptive:{key:o.key}});
    expect(journalFor(next).decisions[0].disposition).toBe("declined");
  });
  it("validates time, protected rest days, pool/calendar restrictions and completed or linked sessions",()=>{
    const s=fixture(),o=move(s);
    s.planning!.days[2].minutes=0;
    expect(move(s)).toBeUndefined();
    expect(()=>decideAdaptiveOption(s,o,"accepted",today)).toThrow("changed");
    s.planning!.days[2].minutes=120;s.planning!.restDays=[2];
    expect(move(s)).toBeUndefined();
    s.planning!.restDays=[];s.planning!.busy=[{id:"busy",date:"2026-12-08",title:"Unavailable"}];
    expect(move(s)).toBeUndefined();
    s.planning!.busy=[];s.workouts=[activity(today)];
    expect(options(s).options).toHaveLength(0);
    s.insights={matches:[{sessionId:id,workoutId:"w",outcome:"full"}],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]};
    expect(options(s).blocked[0]).toContain("linked");
    s.insights=undefined;s.workouts=[];s.overrides[id]={status:"done"};
    expect(options(s).options).toHaveLength(0);
  });
  it("does not invent a booking duration or shorten distance-based source work",()=>{
    const s=fixture();delete s.personalPlans![0].sessions[0].durationMin;
    expect(options(s).options).toHaveLength(0);
    expect(options(s).blocked[0]).toContain("booking duration");
    const o=options(s,{...input,bookingMinutes:75}).options.find(x=>x.kind==="move")!;
    const next=decideAdaptiveOption(s,o,"accepted",today);
    const actual=adaptiveSchedule(next).find(x=>x.id===id)!;
    expect(actual.durationMin).toBe(75);expect(actual.distanceKm).toBe(10);
    expect(actual.prescription?.blocks[0].distanceM).toBe(4000);
    expect(s.personalPlans![0].sessions[0].durationMin).toBeUndefined();
  });
  it("protects goal periods, multisport prescriptions and symptomatic recovery",()=>{
    const s=fixture();s.athlete=emptyAthlete();
    s.athlete.events=[{id:"race",name:"A race",sport:"run",date:"2026-12-20",priority:"A",notes:"",taperNotes:"",checklist:[],checked:[],aidStations:""}];
    expect(options(s).blocked[0]).toContain("protected goal");
    s.athlete.events=[];s.personalPlans![0].multiSport=true;
    expect(options(s).options).toHaveLength(0);
    s.personalPlans![0].multiSport=false;
    s.checkIns=[{date:today,fatigue:4,soreness:3,stress:3,illness:true}];
    const rec=options(s,{...input,intent:"recovery"});
    expect(rec.options.map(o=>o.kind)).toEqual(["skip"]);
    expect(rec.blocked.join(" ")).toContain("symptom");
  });
  it("records missed or held work as an explicit skip, without creating a make-up workout",()=>{
    const s=fixture(),past=options(s,{...input,intent:"missed"},"2026-12-08");
    expect(past.options.map(o=>o.kind)).toEqual(["skip"]);
    const next=decideAdaptiveOption(s,past.options[0],"accepted","2026-12-08");
    expect(next.overrides[id]).toEqual({status:"skipped"});
    expect(adaptiveSchedule(next).length).toBe(adaptiveSchedule(s).length);
    expect(options(s,input,"2026-12-08").options).toHaveLength(0);
    expect(options(s,{...input,intent:"hold"}).options.map(o=>o.kind)).toEqual(["skip"]);
  });
  it("undoes a complete swap atomically and retains the whole swap when a later change would conflict",()=>{
    const s=fixture(),o=swap(s);
    const next=decideAdaptiveOption(s,o,"accepted",today),record=planningFor(next).history[0];
    expect(next.overrides[id].date).toBe("2026-12-10");expect(next.overrides["e:e1"].date).toBe(today);
    const undone=undoAdaptation(next,record.id,today);
    expect(undone.restored).toBe(2);expect(undone.state.overrides).toEqual(s.overrides);
    expect(journalFor(undone.state).decisions[0].disposition).toBe("undone");
    const edited={...next,overrides:{...next.overrides,"e:e1":{date:"2026-12-09"}}};
    expect(undoAdaptation(edited,record.id,today)).toMatchObject({state:edited,restored:0,preserved:2});
    const linked={...next,insights:{matches:[{sessionId:id,workoutId:"w",outcome:"full" as const}],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]}};
    expect(undoAdaptation(linked,record.id,today)).toMatchObject({state:linked,restored:0,preserved:2});
  });
  it("preserves adaptive audit metadata and evidence in a backup",()=>{
    const s=fixture(),next=decideAdaptiveOption(s,move(s),"accepted",today);
    const saved=parseBackup(JSON.stringify(next));
    expect(planningFor(saved).history[0].adaptive).toEqual(planningFor(next).history[0].adaptive);
    expect(journalFor(saved).decisions[0].evidence).toEqual(journalFor(next).decisions[0].evidence);
  });
});
