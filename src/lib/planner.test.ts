import { describe, expect, it } from "vitest";
import { plans } from "../data/plans";
import { buildSchedule, createEnrollment, planStartDate, validateEnrollment } from "./planner";
import type { PlanDefinition } from "../types";

describe("built-in plan date anchors", () => {
  const plan: PlanDefinition = {
    ...plans[0], calendarMode: "fixed", totalDays: 14, goalDayOffset: 9,
  };
  it("aligns the goal while retaining the later recovery days", () => {
    expect(planStartDate(plan, "2027-03-14", "race")).toBe("2027-03-05");
    expect(planStartDate(plan, "2027-03-14", "final")).toBe("2027-03-01");
    expect(planStartDate(plan, "2027-03-14", "start")).toBe("2027-03-14");
    expect(planStartDate({ ...plan, goalDayOffset: undefined }, "2027-03-14", "race")).toBe("2027-03-01");
  });
  it("rejects invalid dates, unsupported anchors and date-range underflow", () => {
    expect(() => planStartDate(plan, "2027-02-29", "start")).toThrow(/valid date/);
    expect(() => planStartDate(plans[0], "2027-03-14", "race")).toThrow(/start date/);
    expect(() => planStartDate(plan, "1900-01-01", "race")).toThrow(/range/);
    expect(() => planStartDate({ ...plan, goalDayOffset: 14 }, "2027-03-14", "race")).toThrow(/invalid date anchor/);
  });
});

describe("published programme data", () => {
  it("keeps the final cycling week’s fourth ride and unspecified 50km duration", () => {
    const plan = plans.find((item) => item.sport === "bike")!;
    expect(plan.sessions).toHaveLength(25);
    expect(
      plan.sessions
        .filter((item) => item.week === 8)
        .map((item) => item.durationMin),
    ).toEqual([30, 30, 20, undefined]);
    expect(plan.sessions.at(-1)?.distanceKm).toBe(50);
  });
  it("preserves NHS progression and complete warm-up/main/cool-down totals", () => {
    const sessions = plans.find((item) => item.sport === "run")!.sessions;
    expect(sessions).toHaveLength(27);
    expect(
      sessions
        .filter((item) => item.week === 5)
        .map((item) => item.durationMin),
    ).toEqual([31, 31, 30]);
    expect(
      sessions
        .filter((item) => item.week === 6)
        .map((item) => item.durationMin),
    ).toEqual([34, 33, 35]);
    expect(sessions[0].durationMin).toBe(28.5);
    expect(sessions.at(-1)?.durationMin).toBe(40);
  });
  it("keeps swim totals separate from duration and labels app scheduling", () => {
    const plan = plans.find((item) => item.sport === "swim")!;
    expect(plan.sessions).toHaveLength(20);
    expect(plan.sessions.every((item) => item.durationMin === undefined)).toBe(
      true,
    );
    expect(plan.sessions.map((item) => item.distanceKm)).toEqual([
      0.3, 0.35, 0.45, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 0.95, 1, 1.1, 1.2, 1.25,
      1.35, 1.5, 1.55, 1.65, 1.8, 2,
    ]);
    expect(plan.sourceNote).toContain("not a ten-week");
  });
});

describe("enrolment validation", () => {
  it("requires rest across the running week boundary", () => {
    expect(validateEnrollment("nhs-c25k", "2026-12-07", [1, 3, 5])).toBeNull();
    expect(validateEnrollment("nhs-c25k", "2026-12-07", [0, 2, 6])).toMatch(
      /rest day/,
    );
  });
  it("rejects malformed dates, duplicate weekdays and impossible day counts", () => {
    expect(validateEnrollment("se-fitness", "2027-02-29", [1, 4])).toMatch(
      /valid start date/,
    );
    expect(validateEnrollment("se-fitness", "2028-02-29", [1, 4])).toBeNull();
    expect(validateEnrollment("se-fitness", "2026-12-07", [1, 1])).toMatch(
      /only once/,
    );
    expect(validateEnrollment("bc-sofa50", "2026-12-07", [2, 4, 0])).toMatch(
      /four/,
    );
    expect(() => createEnrollment("unknown", "2026-12-07", [1, 4])).toThrow();
  });
});

describe("calendar construction", () => {
  it("keeps civil dates across DST and respects exact source weeks", () => {
    const enrollment = createEnrollment("nhs-c25k", "2027-03-08", [1, 3, 5]);
    const schedule = buildSchedule([enrollment], {});
    expect(schedule.slice(0, 4).map((item) => item.date)).toEqual([
      "2027-03-08",
      "2027-03-10",
      "2027-03-12",
      "2027-03-15",
    ]);
    expect(schedule.at(-1)?.date).toBe("2027-05-07");
    expect(new Set(schedule.map((item) => item.date)).size).toBe(27);
    expect(buildSchedule([enrollment], {})).toEqual(schedule);
  });
  it("maps cycling to three primary days and four distinct final-week days", () => {
    const enrollment = createEnrollment(
      "bc-sofa50",
      "2026-12-07",
      [2, 4, 6, 0],
    );
    const schedule = buildSchedule([enrollment], {});
    expect(schedule.slice(0, 3).map((item) => item.date)).toEqual([
      "2026-12-08",
      "2026-12-10",
      "2026-12-13",
    ]);
    expect(
      schedule.filter((item) => item.week === 8).map((item) => item.date),
    ).toEqual(["2027-01-26", "2027-01-28", "2027-01-30", "2027-01-31"]);
    expect(new Set(schedule.map((item) => item.date)).size).toBe(25);
  });
  it("applies explicit overrides without stacking later missed sessions", () => {
    const enrollment = createEnrollment("se-fitness", "2026-12-07", [1, 4]);
    const original = buildSchedule([enrollment], {});
    const changed = buildSchedule([enrollment], {
      [original[0].id]: { date: "2026-12-09", status: "done", durationMin: 18 },
      [original[1].id]: { status: "skipped" },
      [original[2].id]: { date: "2026-02-30", durationMin: Number.NaN },
    });
    expect(changed.find((item) => item.id === original[0].id)).toMatchObject({
      date: "2026-12-09",
      status: "done",
      durationMin: 18,
      modified: true,
    });
    expect(changed.find((item) => item.id === original[1].id)?.status).toBe(
      "skipped",
    );
    expect(changed.find((item) => item.id === original[2].id)).toMatchObject({
      date: original[2].date,
    });
    expect(
      changed.find((item) => item.id === original[2].id)?.durationMin,
    ).toBeUndefined();
    expect(changed.slice(3)).toEqual(original.slice(3));
  });
  it("ignores invalid and duplicated backed-up enrolments", () => {
    const enrollment = createEnrollment("se-fitness", "2026-12-07", [1, 4]);
    expect(
      buildSchedule(
        [
          enrollment,
          enrollment,
          { ...enrollment, id: "bad", startDate: "bad" },
        ],
        {},
      ),
    ).toHaveLength(20);
  });
  it("allows personal high-frequency running and skips malformed source slots", () => {
    const custom = {
      ...plans[0],
      id: "personal-test",
      weeks: 2,
      sessionsPerWeek: 6,
      sessions: [
        { ...plans[0].sessions[0], id: "good", week: 1, sequence: 6 },
        { ...plans[0].sessions[0], id: "bad-sequence", week: 1, sequence: 9 },
        { ...plans[0].sessions[0], id: "bad-week", week: -1, sequence: 1 },
        { ...plans[0].sessions[0], id: "bad-fraction", week: 1.5, sequence: 1 },
      ],
    };
    expect(
      validateEnrollment(custom.id, "2026-12-07", [1, 2, 3, 4, 5, 6], [custom]),
    ).toBeNull();
    const enrollment = createEnrollment(
      custom.id,
      "2026-12-07",
      [1, 2, 3, 4, 5, 6],
      [custom],
    );
    expect(buildSchedule([enrollment], {}, [custom])).toHaveLength(1);
    expect(buildSchedule([enrollment], {}, [custom])[0].date).toBe(
      "2026-12-12",
    );
  });
  it("preserves fixed imported rest gaps and final race date without weekday remapping", () => {
    const custom: PlanDefinition = {
      ...plans[0],
      id: "personal-fixed",
      weeks: 2,
      calendarMode: "fixed",
      totalDays: 14,
      sessionsPerWeek: 2,
      sessions: [
        {
          ...plans[0].sessions[0],
          id: "first",
          week: 1,
          sequence: 1,
          dayOffset: 1,
        },
        {
          ...plans[0].sessions[0],
          id: "second",
          week: 1,
          sequence: 2,
          dayOffset: 4,
        },
        {
          ...plans[0].sessions[0],
          id: "race",
          week: 2,
          sequence: 1,
          dayOffset: 6,
        },
        {
          ...plans[0].sessions[0],
          id: "bad-offset",
          week: 2,
          sequence: 2,
          dayOffset: 7,
        },
      ],
    };
    const enrollment = createEnrollment(custom.id, "2027-03-08", [], [custom]);
    expect(
      buildSchedule([enrollment], {}, [custom]).map((item) => item.date),
    ).toEqual(["2027-03-09", "2027-03-12", "2027-03-21"]);
  });
});
