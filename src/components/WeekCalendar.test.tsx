import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import WeekCalendar from "./WeekCalendar";
import {buildWeekOverview} from "../lib/weekOverview";
import {initialState} from "../lib/storage";
import {emptyAthlete} from "../features/athlete/model";
import type {AppState,ScheduledSession,Workout} from "../types";
const start="2026-12-06",today="2026-12-07";
const s=(id:string,date:string,extra:Partial<ScheduledSession>={}):ScheduledSession=>({id,enrollmentId:"e",templateId:id,week:7,sequence:1,sport:"run",date,title:"Easy run",distanceKm:8,detail:"",sourceUrl:"",status:"planned",...extra});
const w=(id:string,date:string,extra:Partial<Workout>={}):Workout=>({id,date,sport:"run",source:"apple-health",sourceName:"Watch",durationMin:50,distanceKm:8,intent:"easy",...extra});
const long=s("long","2026-12-11",{title:"Long run 28.97 km",distanceKm:18*1.609344});
const schedule=[s("a",start),s("b",today),s("swim",today,{sport:"swim",title:"Pool session",distanceKm:1.5}),long,s("skip","2026-12-12",{status:"skipped"}),s("unknown","2026-12-10",{distanceKm:undefined,title:"Medium-long run · distance needs review"})];
const state=():AppState=>({...initialState(),athlete:{...emptyAthlete(),strength:[{id:"strength",date:today,durationMin:30,status:"planned",routineId:"nhs-foundations"}]},workouts:[w("w",start),w("extra",today,{distanceKm:3}),w("ignored",today)],insights:{matches:[{sessionId:"a",workoutId:"w",outcome:"full"}],excludedWorkoutIds:["ignored"],perWorkout:{},ftpHistory:[]}});
describe("full-week overview",()=>{
  it("renders all seven days and all sports, strength, long-run distance, completion and direct actions",()=>{
    const html=renderToStaticMarkup(<WeekCalendar state={state()} schedule={schedule} week={start} today={today} weekStartsOn={0} onChange={()=>{}} onSession={()=>{}} onLink={()=>{}} onMove={()=>{}} onStrength={()=>{}} onReport={()=>{}}/>);
    for(let i=6;i<=12;i++)expect(html).toContain('data-date="2026-12-'+String(i).padStart(2,"0")+'"');
    expect(html).toContain("28.97 km");expect(html).toContain("Pool session");expect(html).toContain("1500 m");
    expect(html).toContain("NHS strength foundations");expect(html).toContain("Open / rest");
    expect(html).toContain("Manage link");expect(html).toContain("Move");expect(html).toContain("distance needs review");
    expect(html).not.toContain("Choose a day");
  });
  it("separates scheduled and recorded totals, excluding skipped targets and excluded actuals, and shows incomplete coverage",()=>{
    const view=buildWeekOverview(state(),schedule,start,today);
    expect(view.days).toHaveLength(7);expect(view.totals.run.sessions).toBe(4);
    expect(view.totals.run.distanceCount).toBe(3);expect(view.totals.run.knownKm).toBeCloseTo(16+long.distanceKm!,8);
    expect(view.totals.run.actualKm).toBe(11);expect(view.totals.run.completed).toBe(1);
    expect(view.totals.swim.knownKm).toBe(1.5);expect(view.strengthCount).toBe(1);
    expect(view.days[0].rows.map(r=>r.kind)).toEqual(["session"]);
    expect(view.days[1].rows.map(r=>r.kind)).toEqual(["session","session","strength","recording"]);
  });
  it("respects Monday and Sunday starts, with multiple sessions retained and no double counting for moved actuals",()=>{
    const st=state();st.workouts=[w("w",today)];
    const view=buildWeekOverview(st,schedule,today,today);
    expect(view.days[0].date).toBe(today);expect(view.days[6].date).toBe("2026-12-13");
    expect(view.days[0].rows.some(r=>r.kind==="recording"&&r.linkedSession?.id==="a")).toBe(true);
    expect(view.totals.run.actualCount).toBe(1);
  });
});
