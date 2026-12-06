import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "../lib/storage";
import {emptyAthlete} from "../features/athlete/model";
import type {AppState,ScheduledSession,Workout} from "../types";
import {buildCoachingBriefing,briefingEvidence,recentReportCandidates} from "./briefing";
import {recordBriefingObservation} from "./journal";

const today="2026-12-04";
const workout=(id:string,date:string,extra:Partial<Workout>={}):Workout=>({id,date,sport:"run",durationMin:60,distanceKm:8,intent:"easy",source:"manual",sourceName:"Manual",...extra});
const session=(id:string,date:string,extra:Partial<ScheduledSession>={}):ScheduledSession=>({id,date,templateId:id,enrollmentId:"e",sport:"run",title:"Run "+id,week:1,sequence:1,status:"planned",detail:"",sourceUrl:"",...extra});
const state=():AppState=>({...initialState(),athlete:emptyAthlete(),profile:{...initialState().profile,weekStartsOn:0}});
const w=workout("w",today);
describe("automatic coaching briefing",()=>{
  it("compares like calendar periods and marks the Friday cutoff as incomplete today",()=>{
    const st={...state(),workouts:[workout("prior","2026-11-23"),workout("prior-late","2026-11-28"),workout("current","2026-11-29"),w,workout("future","2026-12-05")]};
    const b=buildCoachingBriefing(st,[],today,[]);
    expect(b.fridayDue).toBe(true);
    expect(b.week).toMatchObject({start:"2026-11-29",end:today,partialDay:true});
    expect(b.week.recorded.sessions).toBe(2);expect(b.week.prior.sessions).toBe(1);
    expect(b.week.prior.end).toBe("2026-11-27");
    expect(b.tomorrow.endurance).toEqual([]);
    const sunday=buildCoachingBriefing(st,[],"2026-12-06",[]);
    expect(sunday.week.start).toBe("2026-12-06");
    expect(sunday.friday.end).toBe(today);expect(sunday.friday.partialDay).toBe(false);
    expect(buildCoachingBriefing({...st,profile:{...st.profile,weekStartsOn:1}},[],today,[]).week.start).toBe("2026-11-30");
  });
  it("does not double-count a linked recording or infer that unlinked sessions were completed",()=>{
    const st={...state(),workouts:[w],insights:{matches:[{sessionId:"linked",workoutId:w.id,outcome:"full" as const}],perWorkout:{},excludedWorkoutIds:[],ftpHistory:[]}};
    const schedule=[session("linked",today),session("old","2026-12-01"),session("tomorrow","2026-12-05"),session("continuation","2026-11-30",{beforeContinuation:true})];
    const b=buildCoachingBriefing(st,schedule,today,[]);
    expect(b.today.endurance.map(e=>e.id)).toEqual(["w"]);
    expect(b.tomorrow.endurance.map(e=>e.id)).toEqual(["tomorrow"]);
    expect(b.week.completion["linked-full"]).toBe(1);
    expect(b.week.pastUnconfirmed).toBe(1);
    expect(b.week.recorded.sessions).toBe(1);
    expect(b.remaining.endurance).toBe(1);
    expect(b.tomorrow.preparations).toEqual([{sessionId:"tomorrow",status:"not-recorded"}]);
  });
  it("selects only recent included recordings, bounds automatic review work and updates after an import",()=>{
    const st={...state(),workouts:[w,workout("a","2026-12-03"),workout("b","2026-12-02"),workout("c",today),workout("old","2026-12-01"),workout("future","2026-12-05"),workout("excluded",today),w],insights:{matches:[],perWorkout:{},excludedWorkoutIds:["excluded"],ftpHistory:[]}};
    const candidates=recentReportCandidates(st,today);
    expect(candidates.map(x=>x.id)).toEqual(["c","w","a","b"]);
    const b=buildCoachingBriefing(st,[],today,[]);
    expect(b.reportIds).toEqual(["c","w","a"]);expect(b.recentReportCount).toBe(4);
    const changed=buildCoachingBriefing({...st,workouts:[...st.workouts,workout("new",today,{startDate:"2026-12-04T18:00:00Z"})]},[],today,[]);
    expect(changed.reportIds[0]).toBe("new");
  });
  it("separates marked-done strength bookings from logged duration and keeps generation read-only",()=>{
    const st=state();
    st.athlete!.strength=[{id:"s",date:today,durationMin:40,status:"done",routineId:"nhs-foundations"},{id:"f",date:"2026-12-05",durationMin:30,status:"planned",routineId:"nhs-foundations"}];
    const before=JSON.stringify(st),b=buildCoachingBriefing(st,[],today,[]);
    expect(b.week.strength).toMatchObject({logged:0,markedDone:1,durationCount:0});
    expect(b.week.strength.actualMinutes).toBeUndefined();
    expect(b.tomorrow.strength.map(x=>x.id)).toEqual(["f"]);
    expect(JSON.stringify(st)).toBe(before);
  });
  it("saves explicit snapshots idempotently without changing the schedule and supports backups",()=>{
    const st=state(),b=buildCoachingBriefing(st,[],today,[]),now=new Date(2026,11,4,12);
    const input={date:today,kind:"weekly" as const,periodEnd:b.friday.end,evidence:briefingEvidence(b,"weekly")};
    const next=recordBriefingObservation(st,input,now);
    expect(next.coaching?.observations[0].origin).toBe("coaching-briefing");
    expect(recordBriefingObservation(next,input,now)).toBe(next);
    expect(parseBackup(JSON.stringify(next)).coaching).toEqual(next.coaching);
    expect(next.overrides).toEqual(st.overrides);
    expect(()=>recordBriefingObservation(next,input,new Date(2026,11,5,12))).toThrow("day changed");
  });
});
