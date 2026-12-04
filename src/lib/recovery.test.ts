import { describe, expect, it } from "vitest";
import { initialState, parseBackup } from "./storage";
import {
  compareRecovery,
  mergeRecoveryMetrics,
  recoverySeries,
  recoverySources,
  trainingLoad,
} from "./recovery";
import type { Workout } from "../types";

describe("recovery observations", () => {
  it("reimports replace supplied aggregates without doubling or erasing other metrics", () => {
    const previous = [
      { date: "2026-12-01", source: "Watch", sleepMinutes: 420, hrvMs: 45 },
    ];
    const incoming = [{ date: "2026-12-01", source: "Watch", hrvMs: 50 }];
    expect(mergeRecoveryMetrics(previous, incoming)).toEqual([
      { ...previous[0], hrvMs: 50 },
    ]);
    expect(
      mergeRecoveryMetrics(mergeRecoveryMetrics(previous, incoming), incoming),
    ).toEqual([{ ...previous[0], hrvMs: 50 }]);
    expect(previous[0].hrvMs).toBe(45);
  });
  it("keeps manual, device and metric series separate with missing days absent", () => {
    const state = initialState();
    state.checkIns = [
      {
        date: "2026-12-01",
        fatigue: 2,
        stress: 3,
        soreness: 1,
        sleepHours: 0,
        hrvMs: 40,
      },
    ];
    state.dailyMetrics = [
      { date: "2026-12-01", source: "Watch", restingHeartRate: 55 },
    ];
    state.recoveryMetrics = [
      { date: "2026-12-01", source: "Watch", sleepMinutes: 420, hrvMs: 60 },
      { date: "2026-12-01", source: "Ring", sleepMinutes: 480 },
      { date: "2026-12-03", source: "Watch", hrvMs: 50 },
    ];
    expect(recoverySources(state, "sleep")).toEqual([
      "Apple Health · Ring",
      "Apple Health · Watch",
      "Manual check-in",
    ]);
    expect(recoverySeries(state, "sleep", "Manual check-in")).toEqual([
      { date: "2026-12-01", value: 0 },
    ]);
    expect(recoverySeries(state, "sleep", "Apple Health · Watch")).toEqual([
      { date: "2026-12-01", value: 7 },
    ]);
    expect(
      recoverySeries(state, "hrv", "Apple Health · Watch").map((p) => p.value),
    ).toEqual([60, 50]);
    expect(
      recoverySeries(state, "restingHeartRate", "Manual check-in"),
    ).toEqual([]);
  });
  it("compares only seven distinct previous days inside the 28-day window", () => {
    const samples = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-11-${String(i + 10).padStart(2, "0")}`,
      value: 50 + i,
    }));
    const latest = { date: "2026-12-01", value: 60 };
    expect(
      compareRecovery([...samples.slice(0, 6), latest], "2026-12-01").baseline,
    ).toBeUndefined();
    const result = compareRecovery(
      [
        { date: "2026-10-01", value: 500 },
        ...samples,
        samples[0],
        latest,
        { date: "2027-01-01", value: 999 },
      ],
      "2026-12-04",
    );
    expect(result).toEqual({
      latest,
      baseline: 53,
      baselineDays: 7,
      difference: 7,
    });
    expect(compareRecovery([], "2026-12-04")).toEqual({ baselineDays: 0 });
    expect(compareRecovery(samples, "invalid")).toEqual({ baselineDays: 0 });
  });
  it("reports partial session-RPE coverage and never imputes missing effort", () => {
    const base = {
      sport: "run",
      intent: "unspecified",
      source: "manual",
      sourceName: "Manual",
      date: "2026-12-01",
    } as const;
    const workouts: Workout[] = [
      { ...base, id: "one", durationMin: 30, rpe: 5 },
      { ...base, id: "two", durationMin: 20, rpe: 0 },
      { ...base, id: "unknown", durationMin: 40, sourceName: "Watch" },
      { ...base, id: "older", date: "2026-11-01", durationMin: 100, rpe: 10 },
    ];
    expect(trainingLoad(workouts, "2026-11-28", "2026-12-04")).toEqual({
      minutes: 90,
      load: 150,
      ratedCount: 2,
      totalCount: 3,
      activeDays: 1,
    });
    expect(trainingLoad(workouts, "2026-11-28", "2026-12-04", "Watch")).toEqual(
      { minutes: 40, load: 0, ratedCount: 0, totalCount: 1, activeDays: 1 },
    );
  });
  it("accepts old backups and round-trips extended recovery data", () => {
    const state = initialState();
    state.checkIns = [
      { date: "2026-12-01", fatigue: 2, stress: 3, soreness: 1 },
    ];
    expect(parseBackup(JSON.stringify(state))).toEqual(state);
    Object.assign(state.checkIns[0], {
      sleepHours: 7.5,
      sleepQuality: 4,
      mood: 3,
      motivation: 4,
      pain: 0,
      painLocation: "",
      illness: false,
      restingHeartRate: 50,
      hrvMs: 42,
    });
    state.recoveryMetrics = [
      { date: "2026-12-01", source: "Watch", sleepMinutes: 450, hrvMs: 45 },
    ];
    expect(parseBackup(JSON.stringify(state))).toEqual(state);
    for (const bad of [
      { sleepHours: 25 },
      { sleepQuality: 0 },
      { pain: 11 },
      { illness: "false" },
      { hrvMs: NaN },
    ]) {
      const invalid = {
        ...state,
        checkIns: [{ ...state.checkIns[0], ...bad }],
      };
      expect(() => parseBackup(JSON.stringify(invalid))).toThrow(
        /invalid data/,
      );
    }
    for (const bad of [
      { sleepMinutes: 1441 },
      { hrvMs: -1 },
      { sleepMinutes: null },
      { source: "" },
    ]) {
      expect(() =>
        parseBackup(
          JSON.stringify({
            ...state,
            recoveryMetrics: [{ ...state.recoveryMetrics![0], ...bad }],
          }),
        ),
      ).toThrow(/invalid data/);
    }
  });
});
