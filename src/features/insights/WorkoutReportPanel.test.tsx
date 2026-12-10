import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {WorkoutReportContent,retainedWorkoutReport} from "./WorkoutReportPanel";
import {buildWorkoutReport} from "../../coaching/workoutReport";
import {initialState} from "../../lib/storage";
import type {Workout} from "../../types";
describe("workout report view",()=>{
  it("shows source-labeled observations, uncertainty and next questions for a summary-only activity",()=>{
    const w:Workout={id:"w",date:"2026-12-06",sport:"run",durationMin:40,distanceKm:6,intent:"easy",source:"apple-health",sourceName:"Watch",notes:"<script>untrusted text</script>"};
    const report=buildWorkoutReport({...initialState(),workouts:[w]},[],w.id);
    const html=renderToStaticMarkup(<WorkoutReportContent report={report} onEdit={()=>{}}/>);
    expect(html).toContain("Recorded activity; no accepted plan match.");
    expect(html).toContain("6.00 km");
    expect(html).toContain("6:40/km");
    expect(html).toContain("Only aggregate workout data is available.");
    expect(html).toContain("What would improve this analysis?");
    expect(html).toContain("Limit / uncertainty");
    expect(html).toContain("&lt;script&gt;untrusted text&lt;/script&gt;");
    expect(html).not.toContain("<script>untrusted text</script>");
  });
});

describe("open report during background synchronization",()=>{
  const w:Workout={id:"w",date:"2026-12-06",sport:"run",durationMin:40,distanceKm:6,intent:"easy",source:"apple-health",sourceName:"Watch"};
  const state={...initialState(),workouts:[w]};
  const input={state,schedule:[],workoutId:w.id};
  const report=buildWorkoutReport(state,[],w.id);
  const previous={input,report,epoch:1,attempt:0,basic:false};
  it("retains the already rendered report across state and schedule refreshes",()=>{
    expect(retainedWorkoutReport({...input,state:{...state,workouts:[{...w}]},schedule:[]},previous,1)).toBe(previous);
  });
  it("does not retain another account's or another workout's analysis",()=>{
    expect(retainedWorkoutReport(input,previous,2)).toBeUndefined();
    expect(retainedWorkoutReport({...input,workoutId:"other"},previous,1)).toBeUndefined();
  });
  it("does not retain an activity removed from the current state or newly disabled detailed data",()=>{
    expect(retainedWorkoutReport({...input,state:{...state,workouts:[]}},previous,1)).toBeUndefined();
    expect(retainedWorkoutReport({...input,state:{...state,workouts:[{...w,nativeDetailsDisabled:true}]}},previous,1)).toBeUndefined();
  });
});
