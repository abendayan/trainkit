import { describe, expect, it } from "vitest";
import { initialState, parseBackup } from "../../lib/storage";
import type { Workout } from "../../types";
import { emptyInsights } from "../insights/model";
import {
  emptyAthlete,
  equipmentDistance,
  validateAthlete,
  weeklyReview,
} from "./model";
import type {
  AthleteState,
  Equipment,
  FuelEntry,
  RaceEvent,
  StrengthBooking,
} from "./model";

const strength = (patch: Partial<StrengthBooking> = {}): StrengthBooking => ({
  id: "strength",
  date: "2026-12-01",
  durationMin: 20,
  status: "planned",
  routineId: "nhs-foundations",
  ...patch,
});
const fuel = (patch: Partial<FuelEntry> = {}): FuelEntry => ({
  id: "fuel",
  date: "2026-12-01",
  kind: "actual",
  foods: "One bottle; one banana",
  carbsG: 45,
  fluidMl: 500,
  durationMin: 90,
  tolerance: 4,
  notes: "Practiced before race",
  ...patch,
});
const gear = (patch: Partial<Equipment> = {}): Equipment => ({
  id: "gear",
  name: "Daily shoes",
  kind: "shoes",
  baselineKm: 100,
  lastServiceKm: 80,
  serviceEveryKm: 300,
  workoutIds: ["known", "unknown"],
  ...patch,
});
const race = (patch: Partial<RaceEvent> = {}): RaceEvent => ({
  id: "race",
  name: "Trail event",
  date: "2026-12-12",
  priority: "A",
  sport: "run",
  distanceKm: 50,
  elevationM: 1800,
  notes: "Walk steep climbs",
  taperNotes: "Follow source plan",
  checklist: ["Pack shoes", "Carry practiced fuel"],
  checked: ["Pack shoes"],
  aidStations: "20 km / 35 km",
  ...patch,
});
const workout = (
  id: string,
  date: string,
  patch: Partial<Workout> = {},
): Workout => ({
  id,
  date,
  sport: "run",
  durationMin: 30,
  distanceKm: 5,
  intent: "easy",
  source: "manual",
  sourceName: "Manual",
  ...patch,
});
const withSection = (key: keyof AthleteState, value: unknown) => ({
  ...emptyAthlete(),
  [key]: value,
});

describe("athlete backup validation", () => {
  it("round-trips all feature data without dropping planned-versus-actual distinctions", () => {
    const state = initialState();
    state.athlete = {
      ...emptyAthlete(),
      events: [race()],
      equipment: [gear()],
      strength: [strength(), strength({ id: "completed", status: "done" })],
      fuel: [fuel(), fuel({ id: "plan", kind: "plan", tolerance: undefined })],
      context: [
        {
          id: "travel",
          date: "2026-12-01",
          kind: "travel",
          notes: "No pool access",
        },
      ],
      weeklyGoalMin: 180,
      reviewNotes: { "2026-11-30": "Good sleep; shorter week" },
      reminder: "calendar",
    };
    expect(validateAthlete(state.athlete)).toBe(true);
    expect(parseBackup(JSON.stringify(state))).toEqual(state);
  });

  it.each(["strength", "fuel", "equipment", "events", "context"] as const)(
    "rejects duplicate %s identities",
    (key) => {
      const samples = {
        strength: strength(),
        fuel: fuel(),
        equipment: gear(),
        events: race(),
        context: {
          id: "context",
          date: "2026-12-01",
          kind: "illness",
          notes: "Resting",
        },
      };
      expect(
        validateAthlete(withSection(key, [samples[key], samples[key]])),
      ).toBe(false);
    },
  );

  it("keeps strength routine, date, duration and status within the saved contract", () => {
    expect(
      validateAthlete(
        withSection("strength", [strength({ durationMin: 1, status: "done" })]),
      ),
    ).toBe(true);
    expect(
      validateAthlete(
        withSection("strength", [
          strength({ durationMin: 1440, status: "skipped" }),
        ]),
      ),
    ).toBe(true);
    for (const patch of [
      { durationMin: 0 },
      { durationMin: -1 },
      { durationMin: Infinity },
      { durationMin: 1441 },
      { date: "2026-02-30" },
      { date: "1800-01-01" },
      { routineId: "invented-routine" },
      { status: "completed" },
    ]) {
      expect(
        validateAthlete(withSection("strength", [{ ...strength(), ...patch }])),
      ).toBe(false);
    }
  });

  it("accepts absent fuel measurements and measured zero without turning missing into zero", () => {
    expect(
      validateAthlete(
        withSection("fuel", [
          fuel({
            carbsG: undefined,
            fluidMl: undefined,
            durationMin: undefined,
            tolerance: undefined,
          }),
        ]),
      ),
    ).toBe(true);
    expect(
      validateAthlete(withSection("fuel", [fuel({ carbsG: 0, fluidMl: 0 })])),
    ).toBe(true);
    expect(fuel({ carbsG: undefined }).carbsG).toBeUndefined();
  });

  it("rejects invalid food, fluid, duration and tolerance records at the backup boundary", () => {
    for (const patch of [
      { carbsG: -1 },
      { carbsG: 3001 },
      { carbsG: NaN },
      { fluidMl: -1 },
      { fluidMl: 30001 },
      { durationMin: 0 },
      { durationMin: 10081 },
      { tolerance: 0 },
      { tolerance: 6 },
      { tolerance: 2.5 },
      { date: "2026-13-01" },
      { foods: "x".repeat(3001) },
    ]) {
      expect(
        validateAthlete(withSection("fuel", [{ ...fuel(), ...patch }])),
      ).toBe(false);
    }
  });

  it("rejects invalid equipment associations, intervals and calibration dates", () => {
    for (const patch of [
      { baselineKm: -1 },
      { baselineKm: Infinity },
      { lastServiceKm: -1 },
      { serviceEveryKm: 0 },
      { serviceEveryKm: 100001 },
      { workoutIds: ["same", "same"] },
      { calibrationDate: "2026-02-29" },
      { calibrationEveryDays: 0 },
      { calibrationEveryDays: 3651 },
    ]) {
      expect(
        validateAthlete(withSection("equipment", [{ ...gear(), ...patch }])),
      ).toBe(false);
    }
    expect(
      validateAthlete(
        withSection("equipment", [
          gear({
            serviceEveryKm: undefined,
            calibrationEveryDays: undefined,
            calibrationDate: undefined,
          }),
        ]),
      ),
    ).toBe(true);
  });

  it("rejects enum values that are arrays instead of coercing them to accepted strings", () => {
    for (const [key, row] of [
      ["strength", { ...strength(), status: ["done"] }],
      ["fuel", { ...fuel(), kind: ["actual"] }],
      ["equipment", { ...gear(), kind: ["shoes"] }],
      ["events", { ...race(), priority: ["A"] }],
      ["events", { ...race(), sport: ["run"] }],
      [
        "context",
        { id: "context", date: "2026-12-01", kind: ["travel"], notes: "" },
      ],
    ] as const) {
      expect(validateAthlete(withSection(key, [row]))).toBe(false);
    }
  });

  it("checks race checklist membership and weekly review note dates", () => {
    expect(
      validateAthlete(
        withSection("events", [race({ checked: ["Not a checklist item"] })]),
      ),
    ).toBe(false);
    expect(
      validateAthlete({
        ...emptyAthlete(),
        reviewNotes: { "2026-02-30": "No" },
      }),
    ).toBe(false);
    expect(
      validateAthlete({
        ...emptyAthlete(),
        reviewNotes: { "2026-11-30": "x".repeat(10001) },
      }),
    ).toBe(false);
    expect(validateAthlete({ ...emptyAthlete(), weeklyGoalMin: -1 })).toBe(
      false,
    );
    expect(validateAthlete({ ...emptyAthlete(), reminder: "push" })).toBe(
      false,
    );
  });
});

describe("equipment distance ownership", () => {
  it("adds baseline and associated recorded distance, flags unknown distance, ignores unrelated activity", () => {
    const workouts = [
      workout("known", "2026-12-01", { distanceKm: 12.5 }),
      workout("unknown", "2026-12-02", { distanceKm: undefined }),
      workout("unrelated", "2026-12-03", { distanceKm: 500 }),
    ];
    expect(equipmentDistance(gear(), workouts)).toEqual({
      km: 112.5,
      unknown: 1,
    });
    expect(equipmentDistance(gear({ workoutIds: [] }), workouts)).toEqual({
      km: 100,
      unknown: 0,
    });
  });

  it("keeps manual gear associations independent of analysis exclusions and tolerates removed activity references", () => {
    const state = initialState();
    state.workouts = [workout("known", "2026-12-01")];
    state.insights = { ...emptyInsights(), excludedWorkoutIds: ["known"] };
    expect(equipmentDistance(gear(), state.workouts)).toEqual({
      km: 105,
      unknown: 0,
    });
    expect(equipmentDistance(gear(), [])).toEqual({ km: 100, unknown: 0 });
  });
});

describe("weekly recorded review", () => {
  it("uses inclusive civil week boundaries, exclusions and distinct activity days", () => {
    const state = initialState();
    state.workouts = [
      workout("before", "2026-11-29"),
      workout("a", "2026-11-30"),
      workout("b", "2026-11-30", { durationMin: 20, sport: "bike" }),
      workout("excluded", "2026-12-01", { durationMin: 60 }),
      workout("sunday", "2026-12-06", { durationMin: 40 }),
      workout("after", "2026-12-07"),
    ];
    state.insights = { ...emptyInsights(), excludedWorkoutIds: ["excluded"] };
    state.athlete = {
      ...emptyAthlete(),
      strength: [
        strength({
          id: "done",
          date: "2026-12-01",
          status: "done",
          durationMin: 25,
        }),
        strength({ id: "planned", status: "planned" }),
        strength({ id: "skipped", status: "skipped" }),
        strength({ id: "after", date: "2026-12-07", status: "done" }),
      ],
    };
    state.checkIns = [
      { date: "2026-11-30", fatigue: 2, stress: 2, soreness: 1 },
      { date: "2026-12-06", fatigue: 1, stress: 1, soreness: 1 },
      { date: "2026-12-07", fatigue: 1, stress: 1, soreness: 1 },
    ];
    expect(weeklyReview(state, "2026-11-30")).toEqual({
      sessions: 3,
      minutes: 90,
      activeDays: 2,
      strength: 25,
      checkins: 2,
    });
    state.insights.excludedWorkoutIds = [];
    expect(weeklyReview(state, "2026-11-30").minutes).toBe(150);
  });

  it("reports no records in an empty or invalid week, without inventing a zero-quality score", () => {
    expect(weeklyReview(initialState(), "2026-11-30")).toEqual({
      sessions: 0,
      minutes: 0,
      activeDays: 0,
      strength: 0,
      checkins: 0,
    });
    expect(weeklyReview(initialState(), "bad-date")).toEqual({
      sessions: 0,
      minutes: 0,
      activeDays: 0,
      strength: 0,
      checkins: 0,
    });
  });
});
