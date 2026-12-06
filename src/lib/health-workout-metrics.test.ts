import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseHealthFile } from "./health-core";
import { initialState, mergeWorkouts, parseBackup } from "./storage";
import { emptyInsights } from "../features/insights/model";
import { workoutMeasurementAnalysis } from "../features/insights/analysis";
import { normalizeNativeHealth } from "../features/connections/model";

const run = (children = "") => `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" startDate="2026-12-01 08:00:00 +0000" endDate="2026-12-01 08:35:00 +0000" sourceName="Watch" totalDistance="5" totalDistanceUnit="km">${children}</Workout>`;
const statistic = (type: string, values: string) => `<WorkoutStatistics type="HKQuantityTypeIdentifier${type}" ${values}/>`;
const sample = (type: string, value: number, unit: string, start = "08:00:00", end = "08:01:00", source = "Watch") => `<Record type="HKQuantityTypeIdentifier${type}" value="${value}" unit="${unit}" startDate="2026-12-01 ${start} +0000" endDate="2026-12-01 ${end} +0000" sourceName="${source}"/>`;
const parse = (content: string) => parseHealthFile(new Blob([`<HealthData>${content}</HealthData>`]));
const fullRun = run([
  statistic("HeartRate", 'average="145" minimum="110" maximum="175" unit="count/min"'),
  statistic("RunningPower", 'average="240" maximum="420" unit="W"'),
  statistic("ActiveEnergyBurned", 'sum="1255.2" unit="kJ"'),
  statistic("BasalEnergyBurned", 'sum="35" unit="kcal"'),
  statistic("StepCount", 'sum="5100" unit="count"'),
  statistic("RunningSpeed", 'average="3" maximum="4" unit="m/s"'),
  statistic("RunningStrideLength", 'average="110" unit="cm"'),
  statistic("RunningGroundContactTime", 'average="0.245" unit="s"'),
  statistic("RunningVerticalOscillation", 'average="0.085" unit="m"'),
  '<MetadataEntry key="HKElevationAscended" value="0 m"/><MetadataEntry key="HKElevationDescended" value="120 ft"/>',
].join(""));
const expected = { avgHeartRate: 145, minHeartRate: 110, maxHeartRate: 175, avgPowerWatts: 240, maxPowerWatts: 420, activeEnergyKcal: 300, basalEnergyKcal: 35, stepCount: 5100, avgCadence: 170, avgSpeedKmh: 10.8, maxSpeedKmh: 14.4, runningStrideLengthM: 1.1, runningGroundContactTimeMs: 245, runningVerticalOscillationCm: 8.5, elevationM: 0, elevationDescentM: 36.576 };

describe("complete workout measurements", () => {
  it("imports summaries with correct units and carries every metric through storage, native normalization and analysis", async () => {
    const { workouts } = await parse(fullRun);
    for (const [key, value] of Object.entries(expected)) expect(workouts[0][key as keyof typeof expected]).toBeCloseTo(value);
    const state = initialState(); state.workouts = workouts;
    const restored = parseBackup(JSON.stringify(state));
    const analysis = workoutMeasurementAnalysis(restored.workouts, emptyInsights(), "run");
    for (const [key, value] of Object.entries(expected)) expect(analysis.find(metric => metric.key === key)).toMatchObject({ count: 1, total: 1, value: expect.closeTo(value) });
    const normalized = normalizeNativeHealth({ queriedAt: "2026-12-02T00:00:00Z", samples: [{ id: "run", type: "workout", sport: "run", sourceName: "Watch", sourceBundle: "test.watch", start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:35:00Z", day: "2026-12-01", durationMin: 30, ...expected }] });
    expect(normalized.workouts[0]).toMatchObject(expected);
    const zipped = zipSync({ "apple_health_export/export.xml": strToU8(`<HealthData>${fullRun}</HealthData>`) });
    expect((await parseHealthFile(new Blob([zipped as BlobPart]))).workouts).toEqual(workouts);
  });
  it("joins standalone samples before or after workouts, deduplicates them and excludes other sources and outside time windows", async () => {
    const first = sample("HeartRate", 120, "count/min");
    const content = first + sample("HeartRate", 160, "count/min", "08:01:00", "08:04:00") + first + run() +
      sample("HeartRate", 240, "count/min", "07:59:00", "08:00:00") +
      sample("HeartRate", 240, "count/min", "08:35:00", "08:36:00") +
      sample("HeartRate", 240, "count/min", "08:05:00", "08:06:00", "Phone") +
      sample("HeartRate", 999, "count/min") + sample("HeartRate", 220, "__proto__") +
      sample("ActiveEnergyBurned", 100, "kcal") + sample("ActiveEnergyBurned", 200, "kcal", "08:01:00", "08:04:00") +
      sample("StepCount", 5100, "count", "08:00:00", "08:35:00") + sample("RunningPower", 230, "W");
    const { workouts } = await parse(content);
    expect(workouts[0]).toMatchObject({ avgHeartRate: 150, minHeartRate: 120, maxHeartRate: 160, activeEnergyKcal: 300, stepCount: 5100, avgCadence: 170, avgPowerWatts: 230, maxPowerWatts: 230 });
  });
  it("prefers explicit workout summaries and ignores unsupported units and sport-inappropriate statistics", async () => {
    const result = await parse(sample("HeartRate", 120, "count/min") + sample("HeartRate", 180, "count/min", "08:01:00", "08:02:00") + run(statistic("HeartRate", 'average="145" unit="bpm"') + statistic("RunningStrideLength", 'average="1" unit="__proto__"') + statistic("CyclingPower", 'average="900" unit="W"') + '<MetadataEntry key="__proto__" value="1 m"/>'));
    expect(result.workouts[0]).toMatchObject({ avgHeartRate: 145, minHeartRate: 120, maxHeartRate: 180 });
    expect(result.workouts[0].avgPowerWatts).toBeUndefined();
    expect(result.workouts[0].runningStrideLengthM).toBeUndefined();
  });
  it("enriches a previously imported run without duplicating it or discarding notes or measurements", async () => {
    const basic = (await parse(run())).workouts[0];
    const annotated = { ...basic, intent: "easy" as const, rpe: 3, notes: "Hills", benchmark: "5K" };
    const enriched = (await parse(fullRun)).workouts[0];
    const merged = mergeWorkouts([annotated], [enriched]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ notes: "Hills", rpe: 3, benchmark: "5K", intent: "easy", stepCount: 5100, avgHeartRate: 145 });
    expect(mergeWorkouts(merged, [basic])[0].stepCount).toBe(5100);
  });
  it("analyses only included workouts, preserves zero elevation and weights averages only over observed activities", async () => {
    const { workouts: [first] } = await parse(fullRun);
    const second = { ...first, id: "second", durationMin: 60, avgHeartRate: 160, activeEnergyKcal: 600 };
    const missing = { id: "missing", sport: "run" as const, date: first.date, durationMin: 90, intent: "unspecified" as const, source: "manual" as const, sourceName: "Manual" };
    const insights = { ...emptyInsights(), excludedWorkoutIds: ["excluded"] };
    const analysis = workoutMeasurementAnalysis([first, second, missing, { ...first, id: "excluded", avgHeartRate: 220 }], insights, "run");
    expect(analysis.find(m => m.key === "avgHeartRate")).toMatchObject({ count: 2, total: 3, value: 155, min: 145, max: 160 });
    expect(analysis.find(m => m.key === "activeEnergyKcal")?.value).toBeCloseTo(900);
    expect(analysis.find(m => m.key === "elevationM")).toMatchObject({ count: 2, value: 0 });
    expect(analysis.find(m => m.key === "avgPowerWatts")).toMatchObject({ count: 2, value: 240 });
  });
  it("separates measurement summaries by selected recording source", async () => {
    const { workouts: [first] } = await parse(fullRun);
    const second = { ...first, id: "second", sourceName: "Other Watch", avgHeartRate: 200 };
    const analysis = workoutMeasurementAnalysis([first, second], emptyInsights(), "run", "Watch");
    expect(analysis.find(metric => metric.key === "avgHeartRate")).toMatchObject({ value: 145, count: 1, total: 1 });
    expect(analysis.find(metric => metric.key === "avgCadence")?.label).toBe("Step rate from totals (estimate)");
  });

});
