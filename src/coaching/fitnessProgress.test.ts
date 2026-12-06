import {describe,it,expect} from "vitest";
import type {AppState,Workout,ScheduledSession,PlanDefinition} from "../types";
import {initialState} from "../lib/storage";
import {buildFitnessProgress,fitnessReferences,fitnessTrend,aerobicDurability,referenceRoute} from "./fitnessProgress";
import type {FitnessOptions,FitnessPoint} from "./fitnessProgress";
import {routeAnchors} from "./routeComparison";
import {buildFeedback} from "./feedback";
import type {TrackPoint,WorkoutTrack} from "./tracks";
const base=Date.parse("2026-12-06T06:00:00Z"),DAY=86400000;
const date=(n:number)=>new Date(base-n*DAY).toISOString().slice(0,10);
const fb=(values:Parameters<typeof buildFeedback>[0])=>buildFeedback(values,new Date(base));
const make=(id:string,days:number,pace=400,hr=140,options:{lengthM?:number;offsetM?:number;reverse?:boolean;shift?:number}={}):Workout=>{
  const length=options.lengthM??2500,start=base-days*DAY,points:TrackPoint[]=[];
  for(let m=0;m<=length;m+=10){
    const north=(options.offsetM??0)+(options.reverse?length-m:m);
    points.push({timeMs:start+Math.round(m*pace),segment:0,distanceM:m,latitude:32+north/111194.9266,longitude:34+(options.shift??0),altitudeM:20,heartRate:hr});
  }
  const track:WorkoutTrack={version:1,format:"fit",startMs:start,points,laps:[]};
  return {id,date:date(days),startDate:new Date(start).toISOString(),sport:"run",durationMin:length*pace/60000,distanceKm:length/1000,source:"file",sourceName:"Watch",intent:"easy",avgHeartRate:hr,track,feedback:fb({stops:"none",wind:"calm"})};
};
const opts:FitnessOptions={referenceId:"ref",asOf:"2026-12-06",weeks:12,mode:"route",hrCenter:140,hrTolerance:5,offsetKm:0,lengthKm:2};
const state=(workouts:Workout[]):AppState=>({...initialState(),workouts,insights:{matches:[],excludedWorkoutIds:[],perWorkout:Object.fromEntries(workouts.map(w=>[w.id,{route:"Coast",environment:"outdoor",equipment:"Same shoes",conditions:"Calm"}])),ftpHistory:[]}});
describe("aerobic fitness progression",()=>{
  it("compares one fixed same-direction route at a user-selected HR band across unequal workout lengths",()=>{
    const reference=make("ref",0,360),earlier=make("past",3,420,140,{lengthM:4000,offsetM:-500});
    const reversed=make("reverse",6,360,140,{reverse:true}),other=make("other",8,400,140,{shift:.01});
    const high=make("high",10,330,160),quality={...make("quality",12,330),intent:"hard" as const};
    const s=state([reference,earlier,reversed,other,high,quality]),before=JSON.stringify(s);
    const result=buildFitnessProgress(s,[],opts);
    expect(result.referenceSection?.distanceM).toBe(2000);
    expect(result.points.find(p=>p.workoutId==="past")).toMatchObject({status:"included",distanceM:2000,meanHr:140});
    expect(result.points.find(p=>p.workoutId==="past")!.paceSecKm).toBeCloseTo(420,0);
    expect(result.points.find(p=>p.workoutId==="ref")!.paceSecKm).toBeCloseTo(360,0);
    expect(result.points.find(p=>p.workoutId==="high")?.status).toBe("outside-band");
    expect(result.points.some(p=>["reverse","other","quality"].includes(p.workoutId))).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
    expect(buildFitnessProgress(s,[],opts)).toEqual(result);
  });
  it("does not select a convenient section across a recording break",()=>{
    const w=make("ref",0);
    w.track!.points=w.track!.points.map((p,i)=>({...p,segment:i<100?0:i<200?1:2}));
    expect(referenceRoute(routeAnchors(w.track!,"run"),0,2000)).toBeUndefined();
    expect(buildFitnessProgress(state([w]),[],opts).notice).toContain("continuous GPS chain");
  });
  it("selects easy source prescriptions without treating quality, excluded or contradictory workouts as easy",()=>{
    const ref=make("ref",0),unknown={...make("unknown",2),intent:"unspecified" as const},threshold={...make("threshold",3),intent:"easy" as const};
    const ignored=make("ignored",4),suspect={...make("suspect",5),feedback:fb({hrSensor:"suspect"})};
    const plan:PlanDefinition={id:"personal-fit",sport:"run",title:"Test",provider:"Test",weeks:1,sessionsPerWeek:2,summary:"",prerequisite:"",sourceUrl:"",sourceNote:"",mode:"embedded",sessions:[
      {id:"easy",title:"Aerobic",week:1,sequence:1,detail:"",sourceUrl:"",prescription:{version:1,purpose:"aerobic",layout:"ordered",coverage:"complete",provenance:"athlete",blocks:[{role:"main",movement:"run",distanceM:2500}]}},
      {id:"hard",title:"Threshold",week:1,sequence:2,detail:"",sourceUrl:"",prescription:{version:1,purpose:"threshold",layout:"within-session",coverage:"partial",provenance:"athlete",blocks:[{role:"quality",movement:"run",distanceM:2000}]}}
    ]};
    const sessions:ScheduledSession[]=plan.sessions.map((t,i)=>({...t,id:"e:"+t.id,enrollmentId:"e",templateId:t.id,sport:"run",date:date(i+2),status:"planned"}));
    const s=state([ref,unknown,threshold,ignored,suspect]);
    s.personalPlans=[plan];s.enrollments=[{id:"e",planId:plan.id,startDate:date(3),trainingDays:[0,1],createdAt:new Date(base).toISOString()}];
    s.insights!.matches=[{sessionId:sessions[0].id,workoutId:unknown.id,outcome:"full"},{sessionId:sessions[1].id,workoutId:threshold.id,outcome:"full"}];
    s.insights!.excludedWorkoutIds=[ignored.id];
    expect(fitnessReferences(s,sessions,opts.asOf).map(x=>x.id)).toEqual(["ref","unknown"]);
  });
  it("withholds inadequate HR coverage, condition differences and low-speed interruptions from the trend",()=>{
    const ref=make("ref",0);
    const sparse=make("sparse",3);sparse.track!.points=sparse.track!.points.map((p,i)=>({...p,heartRate:i%20===0?140:undefined}));
    const wind=make("wind",4);wind.feedback=fb({wind:"headwind",stops:"none"});
    const stopped=make("stopped",5);const start=stopped.track!.startMs;
    // A stationary 16 s interval inside the section; do not pretend this is moving pace.
    stopped.track!.points=stopped.track!.points.flatMap((p,i)=>i===20?[p,{...p,timeMs:p.timeMs+4000},{...p,timeMs:p.timeMs+8000},{...p,timeMs:p.timeMs+12000},{...p,timeMs:p.timeMs+16000}]:[{...p,timeMs:p.timeMs+(i>20?16000:0)}]);
    stopped.durationMin=(stopped.track!.points.at(-1)!.timeMs-start)/60000;
    const result=buildFitnessProgress(state([ref,sparse,wind,stopped]),[],opts);
    expect(result.points.find(p=>p.workoutId==="sparse")?.status).toBe("insufficient-hr");
    expect(result.points.find(p=>p.workoutId==="wind")?.status).toBe("context-limited");
    expect(result.points.find(p=>p.workoutId==="stopped")?.status).toBe("context-limited");
    expect(result.trend.status).toBe("insufficient");
  });
  it("compares summary-only named-route activities separately and requires enough independent days",()=>{
    const runs=Array.from({length:6},(_,i)=>({...make(i===0?"ref":"r"+i,i*5,i<3?360:400),track:undefined}));
    const duplicate={...runs[0],id:"duplicate"};
    const future={...make("future",-1),track:undefined};
    const s=state([...runs,duplicate,future]);
    const r=buildFitnessProgress(s,[],{...opts,mode:"summary"});
    expect(r.points).toHaveLength(6);
    expect(r.points.every(p=>p.hrCoverage===undefined&&p.inBandFraction===undefined)).toBe(true);
    expect(r.trend).toMatchObject({status:"available",days:6});
    expect(r.trend.deltaSecKm).toBeCloseTo(-40,8);
    expect(r.reasons["Possible duplicate recording"]).toBe(1);
    delete s.insights!.perWorkout.ref.route;
    expect(buildFitnessProgress(s,[],{...opts,mode:"summary"}).notice).toContain("route label");
  });
  it("does not claim a same-HR change when the period median HR differs",()=>{
    const points:FitnessPoint[]=Array.from({length:6},(_,i)=>({workoutId:String(i),date:date((5-i)*5),source:"Watch",paceSecKm:i<3?400:360,meanHr:i<3?137:143,distanceM:2000,elapsedSec:800,status:"included",notes:[],unknownContext:["Weather"]}));
    expect(fitnessTrend(points)).toMatchObject({status:"hr-mismatch",days:6,unknownContextDays:6});
    expect(fitnessTrend(points).deltaSecKm).toBeUndefined();
  });
  it("reports within-run speed/HR ratio only with supported HR, distance and comparable terrain",()=>{
    const w=make("ref",0,400,135,{lengthM:10000});
    w.track!.points=w.track!.points.map((p,i)=>({...p,heartRate:i<500?135:145}));
    const r=aerobicDurability(w);
    expect(r.status).toBe("available");
    expect(r.ratioChangePct).toBeCloseTo((135/145-1)*100,1);
    const hills={...w,track:{...w.track!,points:w.track!.points.map((p,i)=>({...p,altitudeM:i<500?20:20+(i-500)*.5}))}};
    expect(aerobicDurability(hills).reason).toContain("different uphill");
    expect(aerobicDurability({...w,feedback:fb({stops:"occurred"})}).status).toBe("unavailable");
  });
});
