import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {WorkoutReportContent} from "./WorkoutReportPanel";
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
