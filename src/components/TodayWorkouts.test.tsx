import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import TodayWorkouts from "./TodayWorkouts";
import type {ScheduledSession,Workout} from "../types";
const session:ScheduledSession={id:"s",enrollmentId:"e",templateId:"t",sport:"run",title:"Recovery run",week:1,sequence:1,date:"2026-12-06",status:"planned",detail:"",sourceUrl:""};
const workout:Workout={id:"w",sport:"run",date:session.date,durationMin:45,distanceKm:6,source:"apple-health",sourceName:"Watch",intent:"easy"};
describe("today linked workout view",()=>{
  it("shows the source title, linked completed state and direct report action",()=>{
    const html=renderToStaticMarkup(<TodayWorkouts today={session.date} sessions={[{session,kind:"linked-full",workout}]} unlinked={[]} onSession={()=>{}} onReport={()=>{}}/>);
    expect(html).toContain("Recovery run");expect(html).toContain("Completed · linked activity");expect(html).toContain("View analysis");expect(html).toContain("6.00 km");
  });
  it("shows partial and review states rather than a completed badge",()=>{
    const html=renderToStaticMarkup(<TodayWorkouts today={session.date} sessions={[{session,kind:"partial",workout},{session:{...session,id:"other"},kind:"needs-review",detail:"Missing recording"}]} unlinked={[]} onSession={()=>{}} onReport={()=>{}}/>);
    expect(html).toContain("Partial workout");expect(html).toContain("Needs review");expect(html).toContain("0 of 2 shown sessions completed");
    expect(html).not.toContain("Completed · linked activity");
  });
});

// Quick actions are visible before opening any advanced settings.
it("exposes linking and reschedule directly on today's unfinished workouts",()=>{
 const s:ScheduledSession={id:"quick",enrollmentId:"e",templateId:"t",sport:"run",date:"2026-12-07",week:1,sequence:1,title:"Easy run",distanceKm:8,detail:"",sourceUrl:"",status:"planned"};
 const html=renderToStaticMarkup(<TodayWorkouts today={s.date} sessions={[{session:s,kind:"planned"}]} unlinked={[]} onSession={()=>{}} onReport={()=>{}} onLink={()=>{}} onMove={()=>{}}/>);
 expect(html).toContain("Link workout");expect(html).toContain("Reschedule");
});
