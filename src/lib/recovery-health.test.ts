import { describe, expect, it } from "vitest";
import { createHealthParser, parseHealthFile } from "./health-core";
import { initialState, parseBackup } from "./storage";

const sleep = (value: string, start: string, end: string, source = "Watch") =>
  `<Record type="HKCategoryTypeIdentifierSleepAnalysis" value="${value}" startDate="${start}" endDate="${end}" sourceName="${source}"/>`;
const hrv = (
  value: string,
  unit = "ms",
  start = "2025-04-02 08:00:00 +0300",
  end = start,
  source = "Watch",
) =>
  `<Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" value="${value}" unit="${unit}" startDate="${start}" endDate="${end}" sourceName="${source}"/>`;
const parse = (...records: string[]) =>
  parseHealthFile(new Blob([`<HealthData>${records.join("")}</HealthData>`]));

describe("Apple Health recovery import", () => {
  it("skips oversized source names for sleep, HRV, resting heart rate and workouts", async () => {
    const source = "x".repeat(301);
    const result = await parse(
      sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300", source),
      hrv("50", "ms", "2025-04-02 08:00:00 +0300", undefined, source),
      `<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="60" unit="count/min" startDate="2025-04-02 08:00:00 +0300" sourceName="${source}"/>`,
      `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" startDate="2025-04-02 08:00:00 +0300" sourceName="${source}"/>`,
    );
    expect(result.recoveryMetrics).toEqual([]);
    expect(result.dailyMetrics).toEqual([]);
    expect(result.workouts).toEqual([]);
    expect(result.warnings).toEqual(["Ignored 4 invalid or unsupported records or values."]);
  });

  it("round-trips a positive HRV below 0.001ms and the maximum source-name length through backup", async () => {
    const source = "x".repeat(300);
    const imported = await parse(
      hrv("0.0001", "ms", "2025-04-02 08:00:00 +0300", undefined, source),
      sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300", source),
      `<Record type="HKQuantityTypeIdentifierRestingHeartRate" value="60" unit="count/min" startDate="2025-04-02 08:00:00 +0300" sourceName="${source}"/>`,
      `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" startDate="2025-04-02 08:00:00 +0300" sourceName="${source}"/>`,
    );
    const state = { ...initialState(), workouts: imported.workouts, dailyMetrics: imported.dailyMetrics, recoveryMetrics: imported.recoveryMetrics };
    expect(parseBackup(JSON.stringify(state))).toEqual(state);
    expect(imported.recoveryMetrics).toEqual([{ date: "2025-04-02", source, hrvMs: 0.0001, sleepMinutes: 480 }]);
    expect(imported.workouts).toHaveLength(1);
    expect(imported.dailyMetrics).toHaveLength(1);
    expect(imported.warnings).toEqual([]);
  });

  it("averages normalized HRV samples per local date and source, deduplicating samples", async () => {
    const result = await parse(
      hrv("40"),
      hrv("40"),
      hrv("0.040", "s"),
      hrv("0.060", "s", "2025-04-02 09:00:00 +0300"),
      hrv("80", "ms", "2025-04-02 08:00:00 +0300", undefined, "Phone"),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Phone", hrvMs: 80 },
      { date: "2025-04-02", source: "Watch", hrvMs: 50 },
    ]);
    expect(result.dailyMetrics).toEqual([]);
  });

  it("unions legacy totals and overlapping stages before assigning the local wake date", async () => {
    const legacy = sleep(
      "HKCategoryValueSleepAnalysisAsleep",
      "2025-04-01 22:00:00 +0300",
      "2025-04-02 06:00:00 +0300",
    );
    const result = await parse(
      sleep(
        "HKCategoryValueSleepAnalysisAsleepDeep",
        "2025-04-01 22:30:00 +0300",
        "2025-04-01 23:30:00 +0300",
      ),
      legacy,
      legacy,
      sleep(
        "HKCategoryValueSleepAnalysisAsleepCore",
        "2025-04-01 23:00:00 +0300",
        "2025-04-02 04:00:00 +0300",
      ),
      sleep(
        "HKCategoryValueSleepAnalysisAsleepREM",
        "2025-04-02 03:30:00 +0300",
        "2025-04-02 06:00:00 +0300",
      ),
      sleep(
        "HKCategoryValueSleepAnalysisInBed",
        "2025-04-01 21:00:00 +0300",
        "2025-04-02 08:00:00 +0300",
      ),
      sleep(
        "HKCategoryValueSleepAnalysisAwake",
        "2025-04-02 06:00:00 +0300",
        "2025-04-02 08:00:00 +0300",
      ),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Watch", sleepMinutes: 480 },
    ]);
  });

  it("anchors interrupted overnight stages together and combines separate same-day naps", async () => {
    const result = await parse(
      sleep("3", "2025-04-01 22:00:00 +0300", "2025-04-01 23:30:00 +0300"),
      sleep("4", "2025-04-02 00:15:00 +0300", "2025-04-02 06:00:00 +0300"),
      sleep("5", "2025-04-02 13:00:00 +0300", "2025-04-02 14:00:00 +0300"),
      sleep("1", "2025-04-02 13:30:00 +0300", "2025-04-02 14:30:00 +0300"),
      sleep(
        "HKCategoryValueSleepAnalysisAsleepUnspecified",
        "2025-04-02 22:00:00 +0300",
        "2025-04-03 06:00:00 +0300",
      ),
      sleep(
        "1",
        "2025-04-01 22:00:00 +0300",
        "2025-04-02 06:00:00 +0300",
        "Phone",
      ),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Phone", sleepMinutes: 480 },
      { date: "2025-04-02", source: "Watch", sleepMinutes: 525 },
      { date: "2025-04-03", source: "Watch", sleepMinutes: 480 },
    ]);
  });

  it("uses absolute elapsed time through DST while keeping the recorded local end date", async () => {
    const result = await parse(
      sleep("1", "2025-03-08 22:00:00 -0500", "2025-03-09 06:00:00 -0400"),
      sleep("1", "2025-11-01 22:00:00 -0400", "2025-11-02 06:00:00 -0500"),
      sleep(
        "1",
        "2025-04-01T22:00:00+14:00",
        "2025-04-02T06:00:00+14:00",
        "East",
      ),
      hrv("50", "ms", "2025-04-02T00:30:00+14:00"),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-03-09", source: "Watch", sleepMinutes: 420 },
      { date: "2025-04-02", source: "East", sleepMinutes: 480 },
      { date: "2025-04-02", source: "Watch", hrvMs: 50 },
      { date: "2025-11-02", source: "Watch", sleepMinutes: 540 },
    ]);
  });

  it("ignores invalid HRV units, values and times and emits no zero placeholders", async () => {
    const result = await parse(
      ...["0", "-2", "NaN", "Infinity", "1001"].map((v) => hrv(v)),
      hrv("50", "bpm"),
      hrv("1.1", "s"),
      hrv("30", "__proto__"),
      hrv("40", "ms", "2025-02-30 08:00:00 +0300"),
      hrv("40", "ms", "2025-04-02 08:00:00"),
      hrv("40", "ms", "2025-04-02 08:00:00 +0300", "2025-04-02 07:00:00 +0300"),
      sleep("0", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300"),
      sleep("2", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300"),
    );
    expect(result.recoveryMetrics).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });

  it("rejects invalid sleep categories, timestamps and durations", async () => {
    const result = await parse(
      sleep("6", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300"),
      sleep("Asleep", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300"),
      sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-01 22:00:00 +0300"),
      sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-01 21:00:00 +0300"),
      sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-03 06:00:00 +0300"),
      sleep("1", "2025-02-30 22:00:00 +0300", "2025-03-01 06:00:00 +0300"),
      sleep("1", "2025-04-01 25:00:00 +0300", "2025-04-02 06:00:00 +0300"),
    );
    expect(result.recoveryMetrics).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });

  it("never counts a continuous overlap chain on multiple dates or emits more than 24h", async () => {
    const result = await parse(
      sleep("1", "2025-04-01 00:00:00 +0000", "2025-04-02 00:00:00 +0000"),
      sleep("3", "2025-04-01 12:00:00 +0000", "2025-04-02 12:00:00 +0000"),
      hrv("50"),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Watch", hrvMs: 50 },
    ]);
    expect(result.warnings).toHaveLength(1);
  });

  it("rejects a source/date above 24h even when recorded timezone changes put separate sessions on one date", async () => {
    const result = await parse(
      sleep("1", "2025-04-02 00:00:00 +1400", "2025-04-02 14:00:00 +1400"),
      sleep("1", "2025-04-02 10:00:00 -1200", "2025-04-02 23:00:00 -1200"),
      hrv("50"),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Watch", hrvMs: 50 },
    ]);
    expect(result.warnings).toHaveLength(1);
  });

  it("accepts the 24h sleep boundary and the 1000ms HRV boundary", async () => {
    const result = await parse(
      sleep("1", "2025-04-01 06:00:00 +0300", "2025-04-02 06:00:00 +0300"),
      hrv("1", "s"),
    );
    expect(result.recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Watch", sleepMinutes: 1440, hrvMs: 1000 },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("bounds the sleep-record collection independently of the total-record limit", () => {
    const parser = createHealthParser();
    parser.push(new TextEncoder().encode("<HealthData>"));
    const record = new TextEncoder().encode(
      '<Record type="HKCategoryTypeIdentifierSleepAnalysis" value="0"/>',
    );
    for (let i = 0; i < 200_000; i++) parser.push(record);
    expect(() => parser.push(record)).toThrow(/too many sleep records/);
  });

  it("keeps asleep/HRV fields optional and works across arbitrary XML chunks", () => {
    const parser = createHealthParser();
    const bytes = new TextEncoder().encode(
      `<HealthData>${sleep("1", "2025-04-01 22:00:00 +0300", "2025-04-02 06:00:00 +0300")}${hrv("50")}</HealthData>`,
    );
    for (let i = 0; i < bytes.length; i += 7)
      parser.push(bytes.slice(i, i + 7), i + 7 >= bytes.length);
    expect(parser.result().recoveryMetrics).toEqual([
      { date: "2025-04-02", source: "Watch", sleepMinutes: 480, hrvMs: 50 },
    ]);
  });
});
