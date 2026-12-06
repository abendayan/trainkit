import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "../lib/storage";
import type {AppState} from "../types";
import {emptyAthlete,validateAthlete} from "../features/athlete/model";
import type {AthleteState,StrengthBooking} from "../features/athlete/model";
import {exportCalendar} from "../features/planning/calendar";
import {defaultPlanning} from "../features/planning/model";
import {saveStrengthRoutine,scheduleStrengthRoutine,recordStrengthLog,removeStrengthLog,suggestStrengthExercise,strengthRecordedSummary,validateStrengthRoutine,validateStrengthLog,strengthBookingStatus} from "./strengthTraining";
import type {StrengthExercise,StrengthRoutine,StrengthSetResult,StrengthSessionLog} from "./strengthTraining";

const today="2026-12-06",now=new Date(2026,11,6,12);
const exercise=(patch:Partial<StrengthExercise>={}):StrengthExercise=>({id:"pull",name:"Pull-up",setup:{variant:"Strict, full range, same bar and band anchor",resistance:{kind:"band-assist",label:"White + yellow"}},measure:"reps",sides:"both",targets:[8,7,7],rangeMin:6,rangeMax:10,minRir:2,restSec:120,...patch});
const routine=(e=exercise()):StrengthRoutine=>({id:"upper",version:1,revision:1,name:"Upper A",notes:"Stop at intended reserve",exercises:[e]});
const athlete=(r=routine()):AthleteState=>({...emptyAthlete(),strengthRoutines:[r]});
const state=(a=athlete()):AppState=>({...initialState(),athlete:a});
const actual=(amount:number[],rir:(number|undefined)[]=[3,3,3]):StrengthSetResult[]=>amount.map((n,i)=>({slot:i+1,amount:n,quality:"clean",...(rir[i]===undefined?{}:{rir:rir[i]})}));
function logged(a:AthleteState,date:string,sets:StrengthSetResult[],options:Partial<Omit<StrengthSessionLog,"version"|"recordedAt"|"exercises">>={},setup?:StrengthExercise["setup"]){
  const booked=scheduleStrengthRoutine(state(a),a,a.strengthRoutines![0].id,date,35,today);
  const b=booked.strength.at(-1)!,e=b.routine!.exercises[0];
  return recordStrengthLog(booked,b.id,undefined,{outcome:"full",notes:"",durationMin:30,...options,exercises:[{exerciseId:e.id,setup:setup??e.setup,sets,notes:""}]},today,now);
}
const suggest=(a:AthleteState,plannedDate=today,override?:Partial<AppState>)=>{
  const r=a.strengthRoutines![0];return suggestStrengthExercise({...state(a),...override},r,r.exercises[0],plannedDate,today);
};
describe("source-preserving strength training",()=>{
  it("keeps exact user-authored targets and freezes routine revisions in existing bookings",()=>{
    const a=athlete(),s=state(a);
    expect(suggest(a).kind).toBe("baseline");
    const b=scheduleStrengthRoutine(s,a,"upper",today,40,today);
    expect(b.strength[0].routine?.exercises[0].targets).toEqual([8,7,7]);
    const changed=saveStrengthRoutine(b,{...routine(),name:"Upper updated",exercises:[exercise({targets:[9,8,8]})]});
    expect(changed.strengthRoutines![0].revision).toBe(2);
    expect(changed.strength[0].routine?.name).toBe("Upper A");
    expect(changed.strength[0].routine?.exercises[0].targets).toEqual([8,7,7]);
    expect(()=>saveStrengthRoutine(changed,routine())).toThrow("changed");
    expect(validateAthlete(changed)).toBe(true);
  });
  it("uses verified reps and adds at most one previously unverified repetition within the authored range",()=>{
    const a=logged(athlete(),"2026-12-03",actual([9,8,7],[2,2,3]));
    const rec=suggest(a);
    expect(rec).toMatchObject({kind:"increase-reps",targets:[9,8,8],sourceBookingIds:[a.strength[0].id]});
    const b=scheduleStrengthRoutine(state(a),a,"upper",today,40,today,[rec],1);
    expect(b.strength.at(-1)?.routine?.exercises[0].targets).toEqual([9,8,8]);
    expect(b.strength.at(-1)?.progression?.[0]).toMatchObject({version:1,exerciseId:"pull",before:[8,7,7],after:[9,8,8]});
    expect(b.strengthRoutines![0].exercises[0].targets).toEqual([8,7,7]);
    expect(suggest(a)).toEqual(rec);
    expect(validateAthlete(b)).toBe(true);
  });
  it("repeats achieved work without assuming extra reserve, and treats zero reserve as a real report",()=>{
    const a=logged(athlete(),"2026-12-03",actual([8,8,7],[2,2,2]));
    expect(suggest(a)).toMatchObject({kind:"repeat",targets:[8,8,7]});
    expect(suggest(logged(athlete(),"2026-12-03",actual([8,7,7],[2,2,0]))).kind).toBe("review");
    expect(suggest(logged(athlete(),"2026-12-03",actual([8,7,7],[3,undefined,3]))).kind).toBe("review");
  });
  it("uses the weaker side's actual amount and reserve for unilateral progression",()=>{
    const e=exercise({name:"Split squat",sides:"per-side",targets:[7],rangeMin:6,rangeMax:10,setup:{variant:"Rear foot elevated, full range",resistance:{kind:"external",count:2,kg:14,label:"Kettlebells"}}});
    const r=routine(e),sets:StrengthSetResult[]=[{slot:1,amount:9,right:7,rir:4,rightRir:3,quality:"clean"}];
    expect(suggest(logged(athlete(r),"2026-12-03",sets))).toMatchObject({kind:"increase-reps",targets:[8]});
    expect(suggest(logged(athlete(r),"2026-12-03",[{...sets[0],rightRir:1}])).kind).toBe("review");
    expect(suggest(logged(athlete(r),"2026-12-03",[{slot:1,right:7,rightRir:3,quality:"clean"}],{outcome:"partial"})).kind).toBe("review");
  });
  it("does not equate different band assistance, mixed load, changed rest or a different variation",()=>{
    const a=athlete(),e=a.strengthRoutines![0].exercises[0];
    const changed=logged(a,"2026-12-03",actual([8,7,7]),{}, {...e.setup,resistance:{kind:"band-assist",label:"White + orange"}});
    expect(suggest(changed).kind).toBe("review");
    const mixed=logged(a,"2026-12-03",actual([8,7,7]).map((s,i)=>i===1?{...s,resistance:{kind:"band-assist",label:"Different band"}}:s));
    expect(suggest(mixed).kind).toBe("review");
    const same=logged(a,"2026-12-03",actual([8,7,7]));
    const edited=saveStrengthRoutine(same,{...routine(),exercises:[exercise({restSec:90})]});
    expect(suggest(edited).kind).toBe("review");
  });
  it("never cherry-picks older good work after a partial session or extra sets",()=>{
    const a=logged(athlete(),"2026-12-01",actual([8,7,7]));
    const partial=logged(a,"2026-12-04",[{slot:1,amount:8,rir:3,quality:"clean"}],{outcome:"partial"});
    expect(suggest(partial).kind).toBe("review");
    expect(strengthBookingStatus(partial.strength.at(-1)!)).toBe("Partial · logged");
    const extra=logged(a,"2026-12-04",actual([8,7,7,6],[3,3,3,2]));
    expect(extra.strength.at(-1)?.log?.exercises[0].sets).toHaveLength(4);
    expect(suggest(extra).kind).toBe("review");
  });
  it("requires two separate qualified upper-range exposures before reviewing resistance, without changing the load",()=>{
    let a=logged(athlete(),"2026-11-30",actual([10,10,10]));
    expect(suggest(a)).toMatchObject({kind:"repeat",targets:[10,10,10]});
    a=logged(a,"2026-12-04",actual([10,10,10]));
    const rec=suggest(a);
    expect(rec).toMatchObject({kind:"review-resistance",targets:[10,10,10]});
    expect(rec.sourceBookingIds).toHaveLength(2);
    const next=scheduleStrengthRoutine(state(a),a,"upper",today,30,today,[rec]);
    expect(next.strength.at(-1)?.routine?.exercises[0].setup).toEqual(routine().exercises[0].setup);
    expect(next.strength.at(-1)?.progression?.[0].kind).toBe("repeat");
  });
  it("keeps hold seconds distinct from repetition reserve and only repeats verified time",()=>{
    const r=routine(exercise({name:"Hold",measure:"seconds",targets:[20,20],rangeMin:15,rangeMax:40,minRir:undefined}));
    const a=logged(athlete(r),"2026-12-03",actual([30,25],[undefined,undefined]));
    expect(suggest(a)).toMatchObject({kind:"repeat",targets:[30,25]});
    expect(validateStrengthRoutine(routine({...r.exercises[0],minRir:3}))).toBe(false);
    expect(validateStrengthLog({...a.strength[0].log!,exercises:[{...a.strength[0].log!.exercises[0],sets:actual([30,25],[2,3])}]},r)).toBe(false);
  });
  it("withholds progression after a long break, same-day ambiguity or a current recovery concern",()=>{
    expect(suggest(logged(athlete(),"2026-10-20",actual([8,7,7]))).kind).toBe("review");
    const a=logged(athlete(),"2026-12-03",actual([8,7,7]));
    expect(suggest(a,today,{checkIns:[{date:today,fatigue:4,soreness:2,stress:2}]}).kind).toBe("review");
    const same=logged(a,"2026-12-03",actual([8,7,7]));
    expect(suggest(same).reason).toContain("order is not established");
    expect(suggest(a,"2026-12-03").kind).toBe("baseline");
  });
  it("requires exact current evidence for approving new targets and refuses retroactive approvals",()=>{
    const a=logged(athlete(),"2026-12-02",actual([8,7,7])),rec=suggest(a);
    const newer=logged(a,"2026-12-05",actual([8,8,7]));
    expect(()=>scheduleStrengthRoutine(state(newer),newer,"upper",today,40,today,[rec])).toThrow("no longer available");
    expect(()=>scheduleStrengthRoutine(state(a),a,"upper","2026-12-05",40,today,[rec])).toThrow("retroactively");
    expect(()=>scheduleStrengthRoutine(state(a),a,"upper",today,40,today,[rec],9)).toThrow("changed");
  });
  it("preserves measured zero, partial one-sided work and old backups, rejects invented full completion",()=>{
    const r=routine(exercise({sides:"per-side",targets:[6]}));
    const a=athlete(r),b=scheduleStrengthRoutine(state(a),a,r.id,today,20,today);
    const id=b.strength[0].id,partial={outcome:"partial" as const,notes:"Stopped",exercises:[{exerciseId:"pull",setup:r.exercises[0].setup,notes:"",sets:[{slot:1,right:0,quality:"stopped" as const}]}]};
    expect(()=>recordStrengthLog(b,id,undefined,{...partial,outcome:"full"},today,now)).toThrow("Full completion");
    const saved=recordStrengthLog(b,id,undefined,partial,today,now);
    expect(parseBackup(JSON.stringify(state(saved))).athlete).toEqual(JSON.parse(JSON.stringify(saved)));
    expect(saved.strength[0].log?.exercises[0].sets[0]).toEqual({slot:1,right:0,quality:"stopped"});
    expect(removeStrengthLog(saved,id).strength[0]).toMatchObject({status:"planned",routine:r,log:undefined});
    const old:AthleteState={...emptyAthlete(),strength:[{id:"nhs",date:today,status:"done",durationMin:20,routineId:"nhs-foundations"}]};
    expect(parseBackup(JSON.stringify(state(old))).athlete).toEqual(old);
  });
  it("exports custom routine targets and separates logged work from booked duration",()=>{
    const a=logged(athlete(),"2026-12-03",actual([8,7,7]),{durationMin:25});
    expect(strengthRecordedSummary(a,"2026-12-01",today)).toEqual({logged:1,full:1,partial:0,actualDurationCount:1,actualMinutes:25,recordedSets:3});
    const b=scheduleStrengthRoutine(state(a),a,"upper",today,40,today,[suggest(a)]);
    const ics=exportCalendar([],defaultPlanning(state(b)),false,{strength:b.strength}).replace(/\r\n /g,"");
    expect(ics).toContain("SUMMARY:Upper A");
    expect(ics).toContain("White + yellow");
    expect(ics).not.toContain("Adapted NHS");
    expect(ics).not.toContain("Actual:");
  });
});
