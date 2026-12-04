import { describe, expect, it } from "vitest";
import { additionalPlans } from "./indoor-and-beginner";
import { buildSchedule, createEnrollment } from "../lib/planner";

describe("beginner swim and indoor trainer guides", () => {
  it("preserves the published target and main-set progressions", () => {
    const [swimathon, swimjim] = additionalPlans;
    expect(swimathon.sessions.map((s) => s.distanceKm)).toEqual(
      [75, 100, 125, 150, 175, 200, 250, 300, 350, 400].flatMap((m) => [
        m / 1000,
        m / 1000,
      ]),
    );
    expect(
      swimathon.sessions
        .filter((s) => s.week === 8 || s.week === 9)
        .every((s) => s.detail.includes("printed components")),
    ).toBe(true);
    expect(
      swimjim.sessions.map((s) => s.title.match(/Main set (\d+) m/)?.[1]),
    ).toEqual(
      [100, 100, 150, 150, 200, 200, 250, 250].flatMap((m) => [
        String(m),
        String(m),
        String(m),
      ]),
    );
    expect(
      swimjim.sessions.every(
        (s) => s.distanceKm === undefined && s.durationMin === undefined,
      ),
    ).toBe(true);
  });
  it("preserves all indoor cycling durations in source order", () => {
    const byWeek = (id: string) => {
      const plan = additionalPlans.find((p) => p.id === id)!;
      return Array.from({ length: plan.weeks }, (_, i) =>
        plan.sessions.filter((s) => s.week === i + 1).map((s) => s.durationMin),
      );
    };
    expect(byWeek("rouvy-hermida")).toEqual([
      [58, 28],
      [34, 35],
      [28, 56],
      [42, 36],
      [90, 50],
      [69, 33],
    ]);
    expect(byWeek("hycys-indoor-hour")).toEqual([
      [60, 60, 60],
      [60, 60, 60],
      [60, 60, 60],
      [60, 60, 60],
    ]);
    expect(byWeek("rouvy-push-harder")).toEqual([
      [50, 60, 85],
      [56, 55, 50],
      [50, 70, 50],
      [54, 66, 90],
      [64, 60, 100],
      [60, 50, 70],
    ]);
  });
  it("schedules every session of each guide", () => {
    for (const plan of additionalPlans) {
      const days = plan.sessionsPerWeek === 2 ? [1, 4] : [1, 3, 5];
      const enrollment = createEnrollment(plan.id, "2026-12-07", days);
      const scheduled = buildSchedule([enrollment], {});
      expect(scheduled.map((s) => s.templateId)).toEqual(
        plan.sessions.map((s) => s.id),
      );
      expect(new Set(scheduled.map((s) => s.date)).size).toBe(
        plan.sessions.length,
      );
    }
  });
});
