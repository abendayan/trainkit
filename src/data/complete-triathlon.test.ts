import { describe, expect, it } from "vitest";
import { completeTriathlonPlan as plan } from "./complete-triathlon";

describe("complete California Triathlon sprint programme", () => {
  it("embeds all twelve weeks and 72 dated sport entries with source links", () => {
    expect(plan.sessions).toHaveLength(72);
    expect(new Set(plan.sessions.map((s) => s.week)).size).toBe(12);
    expect(new Set(plan.sessions.map((s) => s.id)).size).toBe(72);
    expect(
      plan.sessions.every(
        (s) =>
          s.sourceUrl === plan.sourceUrl &&
          s.detail.length > 20 &&
          s.sport &&
          s.dayOffset !== undefined,
      ),
    ).toBe(true);
    expect(plan.multiSport).toBe(true);
    expect(plan.totalDays).toBe(84);
    expect(plan.goalDayOffset).toBe(83);
  });
  it("preserves first week warm-up totals, missing cool-down and rest positions", () => {
    const w1 = plan.sessions.filter((s) => s.week === 1);
    expect(w1.map((s) => s.durationMin)).toEqual([20, 40, 35, 20, 45, 35]);
    expect(w1.map((s) => s.dayOffset)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(w1.at(-1)?.detail).toContain("does not specify");
    for (const week of [4, 8])
      expect(
        plan.sessions.filter((s) => s.week === week).map((s) => s.dayOffset),
      ).toEqual([1, 3, 5]);
    expect(plan.sessions.some((s) => s.dayOffset === 0)).toBe(false);
  });
  it("does not invent ambiguous swim, bike or race totals", () => {
    const intervals = plan.sessions.filter(
      (s) => s.title === "Swim repetitions",
    );
    expect(intervals).toHaveLength(8);
    expect(intervals.every((s) => s.durationMin === undefined)).toBe(true);
    expect(
      plan.sessions.find((s) => s.week === 7 && s.dayOffset === 5)?.durationMin,
    ).toBeUndefined();
    expect(plan.sourceNote).toContain("two rest days");
  });
  it("retains both legs for each bike-run brick and all three race-week rehearsal legs", () => {
    for (const week of [9, 10, 11]) {
      const brick = plan.sessions.filter(
        (s) => s.week === week && s.dayOffset === 5,
      );
      expect(brick.map((s) => s.sport)).toEqual(["bike", "run"]);
      expect(brick.map((s) => s.durationMin)).toEqual([
        week === 10 ? 65 : 55,
        10,
      ]);
      expect(new Set(brick.map((s) => s.sequence)).size).toBe(2);
    }
    const rehearsal = plan.sessions.filter(
      (s) => s.week === 12 && s.dayOffset === 5,
    );
    expect(rehearsal.map((s) => [s.sport, s.durationMin])).toEqual([
      ["swim", 10],
      ["bike", 15],
      ["run", 10],
    ]);
  });
  it("retains the final race date and separate source distances without estimates", () => {
    const goal = plan.sessions.filter(
      (s) => s.week === 12 && s.dayOffset === 6,
    );
    expect(goal.map((s) => [s.sport, s.distanceKm, s.durationMin])).toEqual([
      ["swim", 0.75, undefined],
      ["bike", 20, undefined],
      ["run", 5, undefined],
    ]);
    expect(plan.sessions.filter((s) => s.week === 12)).toHaveLength(9);
    expect(plan.sessions.some((s) => s.week === 12 && s.dayOffset === 4)).toBe(
      false,
    );
  });
});
