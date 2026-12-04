import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseHealthFile } from "./health-core";
import { mergeWorkouts } from "./storage";

const xml = `<?xml version="1.0"?><!DOCTYPE HealthData [<!ELEMENT HealthData ANY>]><HealthData>
<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" startDate="2025-04-01 08:00:00 +0000" sourceName="Watch" totalDistance="3" totalDistanceUnit="mi"/>
<Workout workoutActivityType="HKWorkoutActivityTypeSwimming" duration="1800" durationUnit="s" startDate="2025-04-02 08:00:00 +0000" sourceName="Watch"><WorkoutStatistics type="HKQuantityTypeIdentifierDistanceSwimming" sum="1000" unit="m"/></Workout>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="60" unit="count/min" startDate="2025-04-01 08:00:00 +0000" sourceName="Watch"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="64" unit="count/min" startDate="2025-04-01 09:00:00 +0000" sourceName="Watch"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="70" unit="count/min" startDate="2025-04-01 09:00:00 +0000" sourceName="Phone"/>
</HealthData>`;
const blob = (bytes: BlobPart) => new Blob([bytes]);
describe("Health import", () => {
  it("reads supported units and separates resting heart rates by source", async () => {
    const result = await parseHealthFile(blob(xml));
    expect(result.workouts).toHaveLength(2);
    expect(result.workouts[0].distanceKm).toBeCloseTo(4.828032);
    expect(result.workouts[1]).toMatchObject({
      sport: "swim",
      distanceKm: 1,
      durationMin: 30,
    });
    expect(result.dailyMetrics).toEqual([
      { date: "2025-04-01", source: "Phone", restingHeartRate: 70 },
      { date: "2025-04-01", source: "Watch", restingHeartRate: 62 },
    ]);
  });
  it("streams ZIP exports and keeps deterministic identities on repeated imports", async () => {
    const zipped = zipSync({ "apple_health_export/export.xml": strToU8(xml) });
    const first = await parseHealthFile(blob(zipped as BlobPart));
    const second = await parseHealthFile(blob(xml));
    expect(first.workouts.map((w) => w.id)).toEqual(
      second.workouts.map((w) => w.id),
    );
    expect(mergeWorkouts(first.workouts, second.workouts)).toHaveLength(2);
  });
  it("rejects malformed XML and missing ZIP entry", async () => {
    await expect(
      parseHealthFile(blob("<HealthData><Workout></HealthData>")),
    ).rejects.toThrow();
    await expect(
      parseHealthFile(blob(zipSync({ "other.xml": strToU8(xml) }) as BlobPart)),
    ).rejects.toThrow(/export.xml/);
  });
  it("deduplicates exact resting heart rate samples and warns about overlapping workout sources", async () => {
    const record = `<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="60" unit="count/min" startDate="2025-04-01 08:00:00 +0000" sourceName="Watch"/>`;
    const other = `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" startDate="2025-04-01 08:10:00 +0000" sourceName="Phone"/>`;
    const result = await parseHealthFile(
      blob(xml.replace("</HealthData>", record + other + "</HealthData>")),
    );
    expect(
      result.dailyMetrics.find((m) => m.source === "Watch")?.restingHeartRate,
    ).toBe(62);
    expect(result.workouts).toHaveLength(3);
    expect(result.warnings.join(" ")).toMatch(/different sources overlap/);
  });
  it("ignores unsafe unit names and never emits NaN distances", async () => {
    const result = await parseHealthFile(
      blob(
        xml.replace('totalDistanceUnit="mi"', 'totalDistanceUnit="__proto__"'),
      ),
    );
    expect(result.workouts[0].distanceKm).toBeUndefined();
    expect(result.warnings).toHaveLength(1);
  });
  it("does not expand external XML entities", async () => {
    const attack = `<!DOCTYPE HealthData [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><HealthData>&xxe;</HealthData>`;
    await expect(parseHealthFile(blob(attack))).rejects.toThrow();
  });
  it("rejects invalid workout duration and records a warning", async () => {
    const result = await parseHealthFile(
      blob(xml.replace('duration="30"', 'duration="NaN"')),
    );
    expect(result.workouts).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
  });
});
