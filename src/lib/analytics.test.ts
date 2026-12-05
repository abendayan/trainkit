import { describe, expect, it } from "vitest";
import { compareBenchmarks, formatPace, weeklySeries } from "./analytics";
import { initialState, parseBackup } from "./storage";
import type { Workout } from "../types";
const w = (id: string, date: string, distanceKm = 5): Workout => ({
  id,
  date,
  sport: "run",
  durationMin: 30,
  distanceKm,
  benchmark: "5k",
  source: "manual",
  sourceName: "Manual",
  intent: "easy",
});
describe("analytics", () => {
  it("groups weekly actuals and ignores other sports", () => {
    const result = weeklySeries(
      [w("a", "2025-04-01"), { ...w("b", "2025-04-03"), sport: "bike" }],
      "run",
      2,
      "2025-04-07T12:00:00",
    );
    expect(result).toEqual([
      { week: "2025-03-31", minutes: 30, distanceKm: 5, sessions: 1 },
      { week: "2025-04-07", minutes: 0, distanceKm: 0, sessions: 0 },
    ]);
  });
  it("uses the civil day for a date-only now in a western time zone", () => {
    const before = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      expect(weeklySeries([], "all", 1, "2025-04-07")[0].week).toBe(
        "2025-04-07",
      );
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
  it("regroups the same actuals into Sunday weeks across a year and DST", () => {
    const workouts = [w("sat", "2027-01-02"), w("sun", "2027-01-03")];
    const before = structuredClone(workouts);
    expect(weeklySeries(workouts, "all", 2, "2027-01-03", 0)).toEqual([
      { week: "2026-12-27", minutes: 30, distanceKm: 5, sessions: 1 },
      { week: "2027-01-03", minutes: 30, distanceKm: 5, sessions: 1 },
    ]);
    expect(weeklySeries(workouts, "all", 1, "2027-01-03")[0].minutes).toBe(60);
    expect(workouts).toEqual(before);
    const previous = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      expect(weeklySeries([
        w("sat", "2027-03-13"), w("sun", "2027-03-14"),
      ], "all", 2, "2027-03-14", 0).map((p) => [p.week, p.minutes])).toEqual([
        ["2027-03-07", 30], ["2027-03-14", 30],
      ]);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
  it("compares only matching benchmarks and distances", () => {
    const pair = compareBenchmarks(
      [w("a", "2025-01-01"), w("b", "2025-02-01", 10), w("c", "2025-03-01")],
      "run",
    );
    expect(pair?.previous.id).toBe("a");
    expect(pair?.current.id).toBe("c");
    expect(formatPace(30, 5, "run")).toBe("6:00 /km");
    expect(formatPace(30, 1, "swim")).toBe("3:00 /100m");
  });
});
describe("backup validation", () => {
  it("validates personal plan session positions and identities", () => {
    const state = initialState();
    const session = {
      id: "one",
      week: 1,
      sequence: 1,
      title: "Run",
      detail: "",
      sourceUrl: "",
    };
    const plan = {
      id: "personal-test",
      sport: "run",
      title: "Mine",
      provider: "",
      weeks: 2,
      sessionsPerWeek: 2,
      summary: "",
      prerequisite: "",
      sourceUrl: "",
      sourceNote: "",
      mode: "embedded",
      sessions: [session],
    };
    const backup = (personalPlans: unknown) =>
      JSON.stringify({ ...state, personalPlans });
    expect(() => parseBackup(backup([plan]))).not.toThrow();
    for (const bad of [
      { ...plan, id: "nhs-c25k" },
      { ...plan, sessions: [] },
      { ...plan, sessions: [{ ...session, sequence: 7 }] },
      { ...plan, sessions: [{ ...session, sequence: 2 }] },
      { ...plan, sessions: [session, { ...session }] },
      { ...plan, sessions: [session, { ...session, id: "two" }] },
    ])
      expect(() => parseBackup(backup([bad]))).toThrow();
    expect(() => parseBackup(backup([plan, plan]))).toThrow();
  });
  it("accepts versioned backup and rejects invalid dates, sources and non-finite values", () => {
    const state = initialState();
    state.workouts.push(w("a", "2025-04-01"));
    expect(parseBackup(JSON.stringify(state))).toEqual(state);
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...state,
          workouts: [state.workouts[0], state.workouts[0]],
        }),
      ),
    ).toThrow();
    for (const change of [
      { date: "2025-02-30" },
      { source: "unknown" },
      { source: ["apple-health"] },
      { sport: ["run"] },
      { intent: ["easy"] },
      { durationMin: null },
    ]) {
      expect(() =>
        parseBackup(
          JSON.stringify({
            ...state,
            workouts: [{ ...state.workouts[0], ...change }],
          }),
        ),
      ).toThrow();
    }
  });
});
