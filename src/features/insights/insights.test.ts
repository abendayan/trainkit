import { describe, expect, it } from "vitest";
import type { ScheduledSession, Workout } from "../../types";
import { initialState } from "../../lib/storage";
import {
  comparableRuns,
  detailError,
  measuredPowerRecords,
  splitConsistency,
  sportSummary,
  workoutSplitConsistency,
} from "./analysis";
import {
  duplicateCandidates,
  emptyInsights,
  includedWorkouts,
  matchSuggestions,
  matchWorkout,
  sourcePrescription,
  effectivePrescription,
  validateInsights,
} from "./model";

const workout = (id: string, patch: Partial<Workout> = {}): Workout => ({
  id,
  date: "2026-12-01",
  sport: "run",
  durationMin: 30,
  distanceKm: 5,
  intent: "easy",
  source: "manual",
  sourceName: "Watch",
  ...patch,
});
const session = (
  id: string,
  patch: Partial<ScheduledSession> = {},
): ScheduledSession => ({
  id,
  enrollmentId: "enrollment",
  templateId: "template",
  title: "Run",
  week: 1,
  sequence: 1,
  detail: "",
  sourceUrl: "",
  sport: "run",
  date: "2026-12-01",
  status: "planned",
  durationMin: 35,
  ...patch,
});

describe("explicit activity matching", () => {
  it("leaves overlapping suggestions ambiguous and never mutates planned or skills completion", () => {
    const insights = emptyInsights();
    const skill = session("skill", { progression: "skills", sport: "swim" });
    const actual = workout("swim", { sport: "swim" });
    expect(
      matchSuggestions(
        actual,
        [skill, session("other", { sport: "swim" })],
        insights,
      ),
    ).toHaveLength(2);
    expect(insights.matches).toEqual([]);
    const result = matchWorkout(insights, skill, actual, "partial");
    expect(result.matches).toEqual([
      { sessionId: "skill", workoutId: "swim", outcome: "partial" },
    ]);
    expect(skill.status).toBe("planned");
    expect(insights.matches).toEqual([]);
  });
  it("enforces one-to-one links and explicit cross-sport substitutions", () => {
    const linked = matchWorkout(
      emptyInsights(),
      session("a"),
      workout("a"),
      "full",
    );
    expect(() =>
      matchWorkout(linked, session("a"), workout("b"), "full"),
    ).toThrow(/Unlink/);
    expect(() =>
      matchWorkout(linked, session("b"), workout("a"), "full"),
    ).toThrow(/Unlink/);
    expect(() =>
      matchWorkout(
        emptyInsights(),
        session("a"),
        workout("bike", { sport: "bike" }),
        "partial",
      ),
    ).toThrow(/substitution/);
    expect(
      matchWorkout(
        emptyInsights(),
        session("a"),
        workout("bike", { sport: "bike" }),
        "substitution",
      ).matches[0].outcome,
    ).toBe("substitution");
  });
  it("filters dates, sports, occupied and excluded activities without autoaccepting", () => {
    const insights = emptyInsights();
    const actual = workout("actual");
    const candidates = [
      session("near", { date: "2026-12-03" }),
      session("far", { date: "2026-12-04" }),
      session("wrong", { sport: "swim" }),
      session("skip", { status: "skipped" }),
    ];
    expect(
      matchSuggestions(actual, candidates, insights).map((s) => s.id),
    ).toEqual(["near"]);
    insights.excludedWorkoutIds = ["actual"];
    expect(matchSuggestions(actual, candidates, insights)).toEqual([]);
    expect(() => matchWorkout(insights, candidates[0], actual, "full")).toThrow(
      /Include/,
    );
  });
  it("uses source prescription separately from the calendar time block", () => {
    const state = initialState();
    state.enrollments = [
      {
        id: "enrollment",
        planId: "personal",
        startDate: "2026-12-01",
        trainingDays: [1],
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];
    state.personalPlans = [
      {
        id: "personal",
        sport: "run",
        title: "Mine",
        provider: "Me",
        weeks: 1,
        sessionsPerWeek: 1,
        summary: "",
        prerequisite: "",
        sourceUrl: "",
        sourceNote: "",
        mode: "embedded",
        sessions: [
          {
            id: "template",
            week: 1,
            sequence: 1,
            title: "Run",
            durationMin: 40,
            detail: "",
            sourceUrl: "",
          },
        ],
      },
    ];
    expect(
      sourcePrescription(
        state,
        session("a", { durationMin: 20, modified: true }),
      )?.durationMin,
    ).toBe(40);
    state.personalPlans.push({
      ...state.personalPlans[0],
      id: "substitute",
      sessions: [
        {
          ...state.personalPlans[0].sessions[0],
          id: "short",
          durationMin: 15,
          distanceKm: 2,
        },
      ],
    });
    const substituted = session("a", {
      durationMin: 15,
      modified: true,
      substitutionSource: { planId: "substitute", templateId: "short" },
    });
    expect(effectivePrescription(state, substituted)?.durationMin).toBe(15);
    expect(sourcePrescription(state, substituted)?.durationMin).toBe(40);
    expect(
      effectivePrescription(state, { ...substituted, sport: "swim" }),
    ).toBeUndefined();
    expect(
      effectivePrescription(state, { ...substituted, status: "done" })
        ?.durationMin,
    ).toBe(15);
  });
});

describe("duplicate review and analysis exclusions", () => {
  it("flags similar simultaneous devices but keeps separate sessions apart", () => {
    const a = workout("watch", { startDate: "2026-12-01T08:00:00Z" });
    const b = workout("phone", {
      sourceName: "Phone",
      startDate: "2026-12-01T08:01:00Z",
      durationMin: 31,
    });
    const c = workout("later", { startDate: "2026-12-01T18:00:00Z" });
    expect(
      duplicateCandidates([a, b, c]).map((pair) => pair.map((w) => w.id)),
    ).toEqual([["watch", "phone"]]);
  });
  it("excludes reversibly without deleting raw values or double counting duplicate ids", () => {
    const workouts = [workout("a"), workout("b"), workout("b")];
    const insights = { ...emptyInsights(), excludedWorkoutIds: ["b"] };
    expect(includedWorkouts(workouts, insights).map((w) => w.id)).toEqual([
      "a",
    ]);
    expect(sportSummary(workouts, insights, "run").minutes).toBe(30);
    expect(workouts).toHaveLength(3);
    expect(sportSummary(workouts, emptyInsights(), "run").minutes).toBe(60);
  });
  it("keeps unknown elevation and distance missing, and reports observation coverage", () => {
    const workouts = [workout("a", { distanceKm: undefined }), workout("b")];
    expect(
      sportSummary(workouts.slice(0, 1), emptyInsights(), "run").distanceKm,
    ).toBeUndefined();
    const insights = {
      ...emptyInsights(),
      perWorkout: { a: { elevationM: 0 } },
    };
    expect(sportSummary(workouts, insights, "run")).toMatchObject({
      distanceKm: 5,
      distanceSamples: 1,
      elevationM: 0,
      elevationSamples: 1,
    });
  });
});

describe("recorded sport metrics", () => {
  it("groups comparable run heart rates by recorded context, pace, distance and effort", () => {
    const context = {
      route: "Park",
      environment: "Outdoor",
      conditions: "Dry",
      equipment: "Shoes A",
      elevationM: 20,
    };
    const workouts = [
      workout("a", { avgHeartRate: 140 }),
      workout("b", { avgHeartRate: 145 }),
      workout("other", { avgHeartRate: 150 }),
      workout("missing", { avgHeartRate: 140 }),
      workout("fast", { durationMin: 25, avgHeartRate: 140 }),
    ];
    const insights = {
      ...emptyInsights(),
      perWorkout: {
        a: context,
        b: { ...context, route: " park " },
        other: { ...context, conditions: "Wet" },
        fast: context,
      },
    };
    expect(
      comparableRuns(workouts, insights).map((g) =>
        g.workouts.map((w) => w.id),
      ),
    ).toEqual([["a", "b"]]);
    insights.excludedWorkoutIds = ["a"];
    expect(comparableRuns(workouts, insights)).toEqual([]);
  });
  it("does not treat matching runs from different recording sources as comparable", () => {
    const context = { route: "Park", environment: "Outdoor", conditions: "Dry", equipment: "Shoes", elevationM: 0 };
    const insights = { ...emptyInsights(), perWorkout: { a: context, b: context, c: context } };
    const runs = [workout("a", { avgHeartRate: 140, sourceName: "Watch A" }), workout("b", { avgHeartRate: 145, sourceName: "Watch B" }), workout("c", { avgHeartRate: 142, sourceName: "Watch A" })];
    expect(comparableRuns(runs, insights).map(group => group.workouts.map(run => run.id))).toEqual([["a", "c"]]);
  });
  it("compares equal-distance actual splits and does not pool differing repeats", () => {
    const groups = splitConsistency([
      { durationSec: 60, distanceM: 200 },
      { durationSec: 62, distanceM: 200 },
      { durationSec: 120, distanceM: 400 },
      { durationSec: 80 },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 2, distanceM: 200, meanSec: 61 });
    expect(groups[0].variationPct).toBeCloseTo(100 / 61);
  });
  it("uses measured cycling durations only, same trainer, included activities", () => {
    const workouts = [
      workout("a", { sport: "bike" }),
      workout("b", { sport: "bike" }),
      workout("c", { sport: "bike" }),
    ];
    const insights = {
      ...emptyInsights(),
      perWorkout: {
        a: { trainer: "Trainer A", power: [{ durationSec: 60, watts: 250 }] },
        b: { trainer: "Trainer B", power: [{ durationSec: 60, watts: 400 }] },
        c: {
          trainer: "Trainer A",
          power: [
            { durationSec: 60, watts: 300 },
            { durationSec: 7200, watts: 800 },
          ],
        },
      },
    };
    expect(measuredPowerRecords(workouts, insights, "Trainer A")).toEqual([
      { durationSec: 60, watts: 300, date: "2026-12-01", workoutId: "c" },
    ]);
    expect(measuredPowerRecords(workouts, insights, "")).toEqual([]);
    insights.excludedWorkoutIds = ["c"];
    expect(measuredPowerRecords(workouts, insights, "Trainer A")[0].watts).toBe(
      250,
    );
  });
  it("rejects physically inconsistent aggregate records at entry without inventing missing values", () => {
    expect(
      detailError(
        { continuousSwimDistanceM: 2000 },
        workout("s", { sport: "swim", distanceKm: 1 }),
      ),
    ).toMatch(/Continuous/);
    expect(
      detailError(
        { power: [{ durationSec: 4000, watts: 250 }] },
        workout("b", { sport: "bike" }),
      ),
    ).toMatch(/longer/);
    expect(
      detailError({ splits: [{ durationSec: 2000 }] }, workout("r")),
    ).toMatch(/time/);
    expect(detailError({}, workout("s", { sport: "swim" }))).toBeNull();
  });
  it("withholds interval summaries after edited base totals become inconsistent without deleting recordings", () => {
    const detail = {
      splits: [
        { durationSec: 100, distanceM: 200 },
        { durationSec: 102, distanceM: 200 },
      ],
    };
    expect(workoutSplitConsistency(workout("r"), detail)).toHaveLength(1);
    expect(
      workoutSplitConsistency(workout("r", { durationMin: 2 }), detail),
    ).toEqual([]);
    expect(
      workoutSplitConsistency(workout("r", { distanceKm: 0.3 }), detail),
    ).toEqual([]);
    expect(detail.splits).toHaveLength(2);
  });
});

describe("insights backup boundary", () => {
  it("accepts valid metadata and rejects non-finite values, invalid dates and duplicate links", () => {
    const valid = {
      ...emptyInsights(),
      perWorkout: {
        a: {
          elevationM: 0,
          splits: [{ durationSec: 60, distanceM: 100 }],
          power: [{ durationSec: 60, watts: 250 }],
        },
      },
      ftpHistory: [
        {
          id: "ftp",
          date: "2026-12-01",
          watts: 200,
          trainer: "Trainer",
          method: "Recorded test",
        },
      ],
    };
    expect(validateInsights(valid)).toBe(true);
    expect(
      validateInsights({
        ...valid,
        matches: [{ sessionId: "s", workoutId: "a", outcome: ["full"] }],
      }),
    ).toBe(false);
    expect(
      validateInsights({ ...valid, perWorkout: { a: { elevationM: NaN } } }),
    ).toBe(false);
    expect(
      validateInsights({
        ...valid,
        ftpHistory: [{ ...valid.ftpHistory[0], date: "2026-02-30" }],
      }),
    ).toBe(false);
    expect(
      validateInsights({
        ...valid,
        perWorkout: { a: { splits: [{ durationSec: -1 }] } },
      }),
    ).toBe(false);
    expect(validateInsights({ ...valid, excludedWorkoutIds: ["a", "a"] })).toBe(
      false,
    );
    expect(
      validateInsights({
        ...valid,
        matches: [
          { sessionId: "s", workoutId: "a", outcome: "full" },
          { sessionId: "s", workoutId: "b", outcome: "partial" },
        ],
      }),
    ).toBe(false);
    expect(
      validateInsights({
        ...valid,
        matches: [
          { sessionId: "s", workoutId: "a", outcome: "full" },
          { sessionId: "t", workoutId: "a", outcome: "partial" },
        ],
      }),
    ).toBe(false);
  });
});


describe("recorded elevation in sport analysis", () => {
  it("includes native climbing in totals while retaining explicit manual context and zero", () => {
    const insights = emptyInsights();
    insights.perWorkout.override = { elevationM: 0 };
    const workouts = [workout("native", { elevationM: 125 }), workout("override", { elevationM: 300 }), workout("missing")];
    expect(sportSummary(workouts, insights, "run")).toMatchObject({ elevationM: 125, elevationSamples: 2 });
  });
  it("compares recorded elevation when full run context exists, with manual context taking precedence", () => {
    const insights = emptyInsights();
    for (const id of ["a", "b", "c"]) insights.perWorkout[id] = { route: "Loop", environment: "outdoor", conditions: "dry", equipment: "shoes" };
    const workouts = [workout("a", { avgHeartRate: 140, elevationM: 50 }), workout("b", { avgHeartRate: 145, elevationM: 50 }), workout("c", { avgHeartRate: 140, elevationM: 100 })];
    expect(comparableRuns(workouts, insights)[0].workouts.map(w => w.id)).toEqual(["a", "b"]);
    insights.perWorkout.b.elevationM = 100;
    expect(comparableRuns(workouts, insights)[0].workouts.map(w => w.id)).toEqual(["b", "c"]);
    expect(comparableRuns(workouts, insights)[0].context).toContain("elevation 100 m");
  });
});
