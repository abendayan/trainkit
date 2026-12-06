import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Workout } from "../../types";
import SportMeasurements, { workoutMeasurements } from "./SportMeasurements";
const workout = (extra: Partial<Workout> = {}): Workout => ({
  id: "recorded", sport: "run", date: "2026-12-05", durationMin: 30, distanceKm: 5,
  source: "apple-health", sourceName: "Apple Watch", intent: "unspecified", ...extra,
});
describe("recorded sport measurements", () => {
  it("shows actual measurements, their source and coverage without requiring comparable runs", () => {
    const html = renderToStaticMarkup(<SportMeasurements workouts={[workout({ avgHeartRate: 146, avgPowerWatts: 220, elevationM: 0 })]} sport="run" details={{}} />);
    expect(html).toContain("146 bpm"); expect(html).toContain("220 W"); expect(html).toContain("0 m");
    expect(html).toContain("6:00 /km"); expect(html).toContain("Apple Watch");
    expect(html).toContain("average heart rate 1/1"); expect(html).toContain("climbing 1/1");
  });
  it("shows added running data in analysis and the activity details", () => {
    const html = renderToStaticMarkup(<SportMeasurements workouts={[workout({ maxHeartRate: 175, activeEnergyKcal: 300, avgCadence: 170, runningStrideLengthM: 1.1, runningGroundContactTimeMs: 245, runningVerticalOscillationCm: 8.5 })]} sport="run" details={{}} />);
    for (const label of ["Maximum heart rate", "Active energy", "Step rate from totals (estimate)", "Stride length", "Ground contact time", "Vertical oscillation", "View measurements"]) expect(html).toContain(label);
    for (const value of ["175 bpm", "300 kcal", "170 /min", "1.1 m", "245 ms", "8.5 cm"]) expect(html).toContain(value);
    expect(html).toContain("Duration-weighted average");
  });
  it("limits large histories to 20 rows per page", () => {
    const workouts = Array.from({ length: 45 }, (_, index) => workout({ id: String(index), sourceName: `Watch source ${index}` }));
    const html = renderToStaticMarkup(<SportMeasurements workouts={workouts} sport="run" details={{}} />);
    expect(html).toContain("Watch source 19"); expect(html).not.toContain("<small>Watch source 20</small>");
    expect(html).toContain("Page 1 of 3"); expect(html).toContain("Next 20");
  });
  it("keeps missing measurements missing instead of inferring fitness or interval power", () => {
    const values = workoutMeasurements(workout({ distanceKm: undefined }), { power: [{ durationSec: 60, watts: 300 }] });
    expect(values.pace).toBeUndefined(); expect(values.heartRate).toBeUndefined(); expect(values.power).toBeUndefined();
    const html = renderToStaticMarkup(<SportMeasurements workouts={[workout({ sport: "bike", distanceKm: undefined })]} sport="bike" details={{}} />);
    expect(html).toContain("Not recorded"); expect(html).toContain("average power 0/1");
    expect(html).not.toContain("300 W");
  });
  it("shows swimming strokes and pool length only for swimming and labels manual context", () => {
    const swim = workout({ sport: "swim", durationMin: 20, distanceKm: 1, swimStrokeCount: 650, poolLengthM: 25 });
    const html = renderToStaticMarkup(<SportMeasurements workouts={[swim]} sport="swim" details={{ recorded: { poolLengthM: 50 } }} />);
    expect(html).toContain("2:00 /100m"); expect(html).toContain("650 strokes"); expect(html).toContain("50 m"); expect(html).toContain("Entered by you");
    expect(html).not.toContain("Average power");
    expect(workoutMeasurements(workout({ swimStrokeCount: 650, poolLengthM: 25 })).pool).toBeUndefined();
  });
  it("labels estimates, explains aggregation and links the original research", () => {
    const html = renderToStaticMarkup(<SportMeasurements workouts={[workout({ activeEnergyKcal: 300, avgCadence: 170 }), workout({ id: "other", sourceName: "Other Watch" })]} sport="run" details={{}} />);
    for (const label of ["device estimate", "Step rate from totals (estimate)", "Recording source", "These summaries combine recording sources", "Methods, evidence", "not confidence intervals", "not validated readiness or injury thresholds"]) expect(html).toContain(label);
    for (const identifier of ["28463642", "11708692", "PMC5491979", "32212955", "38349337"]) expect(html).toContain(identifier);
  });

});
