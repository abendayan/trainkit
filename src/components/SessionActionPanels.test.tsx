import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {SessionLinkPanel,WorkoutPlanPicker,QuickMovePanel} from "./SessionActionPanels";
import {initialState} from "../lib/storage";
import type {ScheduledSession,Workout} from "../types";
const today="2026-12-07";
const s:ScheduledSession={id:"s",enrollmentId:"e",templateId:"s",sport:"run",week:1,sequence:1,title:"8 km easy",distanceKm:8,detail:"",sourceUrl:"",date:today,status:"planned"};
const w:Workout={id:"w",date:today,sport:"run",durationMin:55,distanceKm:8,intent:"easy",source:"apple-health",sourceName:"Watch"};
const noop=()=>{};
describe("direct planned-workout actions",()=>{
  it("shows actual same-day recordings, targets and outcome confirmation in the link surface",()=>{
    const html=renderToStaticMarkup(<SessionLinkPanel state={{...initialState(),workouts:[w,{...w,id:"second",distanceKm:4}]}} session={s} today={today} initialWorkoutId={w.id} onSave={noop} onRemove={noop} onReport={noop} onLog={noop}/>);
    expect(html).toContain("Multiple same-sport recordings");expect(html).toContain("Watch");expect(html).toContain("Link workout");expect(html).toContain("Partially completed");
  });
  it("offers reverse linking without hiding ambiguous planned workouts",()=>{
    const html=renderToStaticMarkup(<WorkoutPlanPicker state={{...initialState(),workouts:[w]}} schedule={[s,{...s,id:"other",title:"Second run"}]} workout={w} today={today} onChoose={noop} onRemove={noop}/>);
    expect(html).toContain("Multiple planned workouts");expect(html).toContain("Second run");
  });
  it("provides a direct date picker and destination preview",()=>{
    const html=renderToStaticMarkup(<QuickMovePanel state={initialState()} schedule={[s,{...s,id:"other",date:"2026-12-08",title:"Long run"}]} session={s} today={today} onMove={noop}/>);
    expect(html).toContain("Tomorrow");expect(html).toContain("Long run");expect(html).toContain("Confirm move");expect(html).toContain("type=\"date\"");
  });
});
