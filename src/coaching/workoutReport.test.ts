import {describe,it,expect} from "vitest";
import {buildWorkoutReport,reportDistanceSplits,reportSensorTrack,sensorWindow,REPORT_POLICY} from "./workoutReport";
import {analyzeTrackQuality} from "./trackQuality";
import {reviewSegments} from "./segmentation";
import {buildFeedback} from "./feedback";
import type {AppState,Workout,PlanDefinition,ScheduledSession} from "../types";
import type {TrackPoint,WorkoutTrack} from "./tracks";
import type {WorkoutPrescription} from "./prescriptions";
import {initialState} from "../lib/storage";
const at=Date.parse("2026-12-06T06:00:00Z");
const stamp=new Date(at+3600000);
const makeWorkout=(id="current",start=at):Workout=>{
  const points:TrackPoint[]=[];
  let elapsed=0;
  for(let i=0;i<=1600;i++){
    const d=i*10;
    const quality=d>=4000&&d<12000;
    const p:TrackPoint={timeMs:start+elapsed*1000,segment:0,distanceM:d,heartRate:quality?160:138,altitudeM:d>=4000&&d<=12000?20+(d-4000)*.03:d>12000?260-(d-12000)*.04:20,latitude:32+d/111194.9266,longitude:34,watts:quality?240:180,runCadence:85};
    points.push(p);
    elapsed+=quality?3:4;
  }
  const track:WorkoutTrack={version:1,format:"fit",startMs:start,points,laps:[]};
  return {id,sport:"run",date:new Date(start).toISOString().slice(0,10),startDate:new Date(start).toISOString(),durationMin:(points.at(-1)!.timeMs-start)/60000,distanceKm:16,source:"file",sourceName:"FIT watch",intent:"hard",avgHeartRate:150,avgPowerWatts:210,track};
};
const prescription:WorkoutPrescription={version:1,purpose:"threshold",layout:"ordered",coverage:"complete",provenance:"athlete",blocks:[
  {role:"warmup",movement:"run",distanceM:4000},
  {role:"quality",movement:"run",distanceM:8000,target:{kind:"heart-rate",min:150,max:175}},
  {role:"cooldown",movement:"run",distanceM:4000}
]};
const plan:PlanDefinition={id:"personal-test",sport:"run",title:"Example",provider:"Test",weeks:1,sessionsPerWeek:1,summary:"",prerequisite:"",sourceUrl:"",sourceNote:"",mode:"embedded",sessions:[{id:"t",week:1,sequence:1,title:"16 km with quality",distanceKm:16,detail:"Test",sourceUrl:"",prescription}]};
const session:ScheduledSession={...plan.sessions[0],sport:"run",id:"e:t",templateId:"t",enrollmentId:"e",date:"2026-12-06",status:"done"};
function context(w:Workout,outcome:"full"|"partial"|"substitution"="full"):AppState{
  const state=initialState();
  return {...state,workouts:[w],personalPlans:[plan],enrollments:[{id:"e",planId:plan.id,startDate:w.date,trainingDays:[0],createdAt:new Date(at-86400000).toISOString()}],insights:{matches:[{sessionId:session.id,workoutId:w.id,outcome}],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]}};
}
const section=(r:ReturnType<typeof buildWorkoutReport>,id:string)=>r.sections.find(s=>s.id===id)!;
const hasFact=(r:ReturnType<typeof buildWorkoutReport>,id:string)=>r.sections.some(s=>s.facts.some(f=>f.id===id));
describe("deterministic post-workout report",()=>{
  it("combines reviewed threshold distance, explicit targets, hills and athlete context without claiming a physiological result",()=>{
    const w=makeWorkout(),track=w.track!;
    // Round timestamps as a device would; accumulated decimal seconds can
    // otherwise create floating point millisecond artifacts in synthetic data.
    track.points=track.points.map(p=>({...p,timeMs:Math.round(p.timeMs)}));
    w.segmentReview=reviewSegments(w,[{role:"warmup",startMs:at,endMs:track.points[400].timeMs},{role:"quality",startMs:track.points[400].timeMs,endMs:track.points[1200].timeMs},{role:"cooldown",startMs:track.points[1200].timeMs,endMs:track.points[1600].timeMs}]);
    w.feedback=buildFeedback({execution:"as-planned",reserve:"5-to-15-min",reserveScope:"quality-block",wind:"headwind",terrain:"uphill",energy:"stable"},stamp);
    w.rpe=7;
    const state=context(w),before=JSON.stringify(state);
    const r=buildWorkoutReport(state,[session],w.id);
    expect(r.status).toBe("reported-full");
    expect(hasFact(r,"quality-volume")).toBe(true);
    expect(hasFact(r,"conditions-context")).toBe(true);
    expect(section(r,"blocks").tables?.find(t=>t.title.includes("Explicit source HR"))?.rows[0][3]).toBe("100%");
    expect(section(r,"terrain").tables?.[0].rows[1][2]).toBe("8.00 km");
    expect(section(r,"track").tables?.[0].rows.length).toBe(16);
    expect(section(r,"feedback").rows?.find(x=>x.label==="Remaining reserve")?.note).toContain("quality block");
    expect(r.headline).not.toMatch(/stimulus achieved|threshold achieved/);
    expect(buildWorkoutReport(state,[session],w.id)).toEqual(r);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("distinguishes a confirmed link, contradictory reports and substitutions",()=>{
    const w=makeWorkout();w.track=undefined;w.feedback=buildFeedback({execution:"stopped-early"},stamp);
    expect(buildWorkoutReport(context(w),[session],w.id).status).toBe("needs-review");
    expect(buildWorkoutReport(context(w,"partial"),[session],w.id).status).toBe("reported-partial");
    expect(buildWorkoutReport(context(w,"substitution"),[{...session,sport:"bike"}],w.id).status).toBe("substitution");
    const r=buildWorkoutReport(context(w),[],w.id);
    expect(r.status).toBe("needs-review");
    expect(r.questions.some(q=>q.id==="plan-review")).toBe(true);
    const excluded=context(w);excluded.insights!.excludedWorkoutIds.push(w.id);
    expect(buildWorkoutReport(excluded,[session],w.id)).toMatchObject({status:"excluded",questions:[]});
  });
  it("does not use proposed windows as execution evidence or convert aggregate HR into time in range",()=>{
    const w=makeWorkout();w.track=undefined;w.rpe=0;
    const r=buildWorkoutReport(context(w),[session],w.id);
    expect(hasFact(r,"summary-only")).toBe(true);
    expect(hasFact(r,"blocks-no-track")).toBe(true);
    expect(hasFact(r,"quality-volume")).toBe(false);
    expect(section(r,"feedback").rows?.some(x=>x.value==="0/10")).toBe(true);
    expect(r.questions.some(q=>q.id==="rpe")).toBe(false);
    expect(r.sections.some(s=>s.tables?.some(t=>t.title.includes("Explicit source HR")))).toBe(false);
    const withTrack=makeWorkout();withTrack.track!.points=withTrack.track!.points.map(p=>({...p,timeMs:Math.round(p.timeMs)}));
    const r2=buildWorkoutReport(context(withTrack),[session],withTrack.id);
    expect(hasFact(r2,"block-candidates")).toBe(true);
    expect(hasFact(r2,"quality-volume")).toBe(false);
    expect(r2.questions.some(q=>q.id==="block-review")).toBe(true);
  });
  it("withholds athlete-suspect sensors and avoids future or excluded history",()=>{
    const w=makeWorkout();w.track!.points=w.track!.points.map(p=>({...p,timeMs:Math.round(p.timeMs)}));
    w.feedback=buildFeedback({hrSensor:"suspect",gpsSensor:"suspect",powerSensor:"suspect"},stamp);
    const state=context(w);
    const prior=makeWorkout("prior",at-86400000);prior.track=undefined;
    const future=makeWorkout("future",at+86400000);future.track=undefined;
    const ignored=makeWorkout("ignored",at-2*86400000);ignored.track=undefined;
    state.workouts.push(prior,future,ignored);state.insights!.excludedWorkoutIds.push(ignored.id);
    const r=buildWorkoutReport(state,[session],w.id);
    expect(hasFact(r,"hrSensor-suspect")).toBe(true);expect(hasFact(r,"route-withheld")).toBe(true);
    expect(section(r,"track").rows?.find(x=>x.label==="Screened HR")?.value).toBe("Withheld");
    expect(section(r,"history").tables?.[0].rows).toHaveLength(1);
    expect(section(r,"history").tables?.[0].rows[0][0]).toContain(prior.date);
    expect(section(r,"recent-context").rows?.[0].value).toContain("1 activities");
  });
  it("keeps linked actual and planned fuel separate and withholds rates for partial totals",()=>{
    const w=makeWorkout();w.track=undefined;
    const state=context(w);
    state.athlete={events:[],equipment:[],strength:[],context:[],fuel:[
      {id:"p",date:w.date,sessionId:session.id,kind:"plan",foods:"Gel",carbsG:90,fluidMl:500,notes:""},
      {id:"a",date:w.date,workoutId:w.id,kind:"actual",foods:"Gel",carbsG:30,fluidMl:250,notes:""},
      {id:"b",date:w.date,workoutId:w.id,kind:"actual",foods:"Unknown gel",fluidMl:250,notes:""}
    ]};
    const rows=section(buildWorkoutReport(state,[session],w.id),"fuel").rows!;
    expect(rows.find(x=>x.label==="Carbohydrate")).toMatchObject({value:"30 g",note:expect.stringContaining("partial")});
    expect(rows.some(x=>x.label==="Carbohydrate per recorded hour")).toBe(false);
    expect(rows.find(x=>x.label==="Planned carbohydrate")?.value).toBe("90 g");
    expect(rows.find(x=>x.label==="Fluid")?.value).toBe("500 ml");
  });
  it("handles no distance or one-point track and uses sport-specific units",()=>{
    const w=makeWorkout();w.sport="swim";w.distanceKm=1;w.durationMin=25;w.track=undefined;
    const r=buildWorkoutReport({...initialState(),workouts:[w]},[],w.id);
    expect(r.metrics.find(x=>x.label==="Average pace from totals")?.value).toBe("2:30/100 m");
    expect(r.metrics.find(x=>x.label==="Recorded distance")?.value).toBe("1000 m");
    w.sport="bike";w.distanceKm=20;w.durationMin=60;w.track={version:1,format:"fit",startMs:at,points:[{timeMs:at,segment:0,heartRate:140}],laps:[]};
    const r2=buildWorkoutReport({...initialState(),workouts:[w]},[],w.id);
    expect(r2.metrics.find(x=>x.label==="Average speed from totals")?.value).toBe("20.0 km/h");
    expect(hasFact(r2,"zero-elapsed")).toBe(true);
  });
});
describe("report coverage calculations",()=>{
  it("does not connect distance splits across gaps or reset segments",()=>{
    const s=reportDistanceSplits([{startMs:at,endMs:at+100000,distanceM:700,segment:0},{startMs:at+200000,endMs:at+400000,distanceM:1400,segment:1}],"run");
    expect(s.total).toBe(1);expect(s.chains).toBe(2);expect(s.splits[0].chain).toBe(2);expect(s.discardedTailM).toBeCloseTo(1100,4);
  });
  it("bounds target occupancy by usable intervals and never bridges a long sensor gap",()=>{
    const track:WorkoutTrack={version:1,format:"healthkit",startMs:at,points:[
      {timeMs:at,segment:0,heartRate:140,sampleEndMs:at+1000},
      {timeMs:at+1000,segment:0,heartRate:141,sampleEndMs:at+2000},
      {timeMs:at+30000,segment:0,heartRate:142},
      {timeMs:at+60000,segment:0,heartRate:143}
    ],laps:[]};
    const s=reportSensorTrack(track,"heartRate",analyzeTrackQuality(track,"run"));
    const m=sensorWindow(s,at,at+60000,{min:130,max:150});
    expect(m.coverage).toBeCloseTo(2/60);
    expect(m.inRangeFraction).toBe(1);
    expect(m.coverage).toBeLessThan(REPORT_POLICY.minTargetCoverage);
  });
  it("excludes conflicting or overlapping raw sensor values without filling gaps",()=>{
    const track:WorkoutTrack={version:1,format:"healthkit",startMs:at,points:[
      {timeMs:at,segment:0,heartRate:140,sampleEndMs:at+2000},
      {timeMs:at+1000,segment:0,heartRate:140,sampleEndMs:at+3000},
      {timeMs:at+4000,segment:0,heartRate:140},
      {timeMs:at+4000,segment:0,heartRate:170},
      {timeMs:at+5000,segment:0,heartRate:140}
    ],laps:[]};
    const s=reportSensorTrack(track,"heartRate",analyzeTrackQuality(track,"run"));
    expect(sensorWindow(s,at,at+5000,{min:130,max:150}).coverage).toBe(0);
  });
});
