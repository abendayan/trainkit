import { describe, expect, it } from "vitest";
import { learnToSwimPlan as course } from "../data/learn-to-swim";
import { buildSchedule, createEnrollment } from "./planner";
import { initialState, parseBackup } from "./storage";
import type { SessionOverride } from "../types";

describe("self-paced skill course calendar", () => {
  const enrollment = createEnrollment(course.id, "2026-12-07", [2]);
  const key = (index: number) => `${enrollment.id}:${course.sessions[index].id}`;
  const calendar = (overrides: Record<string, SessionOverride> = {}) =>
    buildSchedule([enrollment], overrides);

  it("books only the first skill, without fabricated durations or future deadlines", () => {
    expect(calendar()).toHaveLength(1);
    expect(calendar()[0]).toMatchObject({ templateId: course.sessions[0].id, date: "2026-12-08", status: "planned" });
    expect(calendar()[0].durationMin).toBeUndefined();
    expect(calendar()[0].distanceKm).toBeUndefined();
  });

  it("keeps a repeated or paused skill active instead of advancing", () => {
    for (const status of ["planned", "skipped"] as const) {
      const schedule = calendar({ [key(0)]: { date: "2026-12-22", status, durationMin: 30 } });
      expect(schedule).toHaveLength(1);
      expect(schedule[0]).toMatchObject({ id: key(0), date: "2026-12-22", status, durationMin: 30 });
    }
  });

  it("adds the next skill after reviewed completion using the rebooked lesson date", () => {
    const afterFirst = calendar({ [key(0)]: { date: "2026-12-22", status: "done", durationMin: 20 } });
    expect(afterFirst.map(s => [s.templateId, s.date, s.status])).toEqual([
      [course.sessions[0].id, "2026-12-22", "done"],
      [course.sessions[1].id, "2026-12-29", "planned"],
    ]);
    const afterSecond = calendar({
      [key(0)]: { date: "2026-12-22", status: "done", durationMin: 20 },
      [key(1)]: { date: "2026-12-31", status: "done" },
    });
    expect(afterSecond.at(-1)).toMatchObject({ templateId: course.sessions[2].id, date: "2027-01-07" });
    expect(afterSecond[0]).toMatchObject({ date: "2026-12-22", durationMin: 20, status: "done" });
  });

  it("retains later completed history when an earlier skill is reopened", () => {
    const schedule = calendar({
      [key(0)]: { date: "2026-12-22", status: "planned" },
      [key(1)]: { date: "2026-12-15", status: "done" },
    });
    expect(schedule).toHaveLength(2);
    expect(schedule.find(s => s.id === key(0))?.status).toBe("planned");
    expect(schedule.find(s => s.id === key(1))).toMatchObject({ date: "2026-12-15", status: "done" });
    expect(schedule.some(s => s.templateId === course.sessions[2].id)).toBe(false);
  });

  it("preserves lesson progression in a backup without a schema migration", () => {
    const overrides = { [key(0)]: { date: "2027-03-28", status: "done" as const } };
    const state = parseBackup(JSON.stringify({ ...initialState(), enrollments: [enrollment], overrides }));
    expect(buildSchedule(state.enrollments, state.overrides)).toEqual(calendar(overrides));
    expect(calendar(overrides).at(-1)?.date).toBe("2027-04-04");
  });

  it("books the next skill after the latest reviewed lesson when revisiting earlier skills", () => {
    const schedule = calendar({
      [key(0)]: { date: "2027-01-05", status: "done" },
      [key(1)]: { date: "2026-12-15", status: "done" },
    });
    expect(schedule.find(s => s.id === key(1))).toMatchObject({ date: "2026-12-15", status: "done" });
    expect(schedule.find(s => s.id === key(2))?.date).toBe("2027-01-12");
  });

  it("finishes after nine reviewed skills without generating an extra lesson", () => {
    const overrides = Object.fromEntries(course.sessions.map((_, i) => [key(i), { status: "done" as const }]));
    const schedule = calendar(overrides);
    expect(schedule).toHaveLength(9);
    expect(schedule.every(s => s.status === "done")).toBe(true);
  });
});
