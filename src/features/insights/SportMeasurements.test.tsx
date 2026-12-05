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
  it("limits large histories to 20 rows per page", () => {
    const workouts = Array.from({ length: 45 }, (_, index) => workout({ id: String(index), sourceName: `Watch source ${index}` }));
    const html = renderToStaticMarkup(<SportMeasurements workouts={workouts} sport="run" details={{}} />);
    expect(html).toContain("Watch source 19"); expect(html).not.toContain("Watch source 20");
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
    expect(html).toContain("2:00 /100m"); expect(html).toContain("650 strokes"); expect(html).toContain("50 m"); expect(html).toContain("Manual context");
    expect(html).not.toContain("Average power");
    expect(workoutMeasurements(workout({ swimStrokeCount: 650, poolLengthM: 25 })).pool).toBeUndefined();
  });
});
