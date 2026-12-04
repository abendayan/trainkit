import { describe, expect, it } from "vitest";
import { completeUltraPlans } from "./complete-ultra";
import { buildSchedule } from "../lib/planner";

describe("complete coach-published 100-mile trail plan", () => {
  const plan = completeUltraPlans[0];
  const session = (week: number, day: number) => plan.sessions.find((s) => s.week === week && s.dayOffset === day)!;

  it("retains source run days, optional Mondays and one race", () => {
    expect(plan.sessions).toHaveLength(149);
    expect(new Set(plan.sessions.map((s) => s.id)).size).toBe(149);
    expect(plan.sessions.filter((s) => s.title.startsWith("Optional"))).toHaveLength(24);
    expect(plan.sessions.filter((s) => s.distanceKm !== undefined)).toHaveLength(1);
    expect(session(1,5).durationMin).toBe(120);
    expect(session(23,5).durationMin).toBe(340);
    expect(session(24,2)).toBeUndefined();
    expect(session(24,4).title).toContain("intervals");
    expect(session(25,0).title).not.toContain("Optional");
    expect(plan.totalDays).toBe(175);
    expect(plan.goalDayOffset).toBe(173);
    expect(plan.sessions.every((s) => !/strength|open (?:the )?pdf/i.test(s.title + s.detail))).toBe(true);
  });

  it("preserves every interval recipe, last recovery and total", () => {
    const prescriptions = [
      [5,1,3,4,4], [6,1,2,6,3], [7,1,3,5,5], [9,1,2,8,4],
      [10,1,4,4,4], [11,1,2,10,5], [13,1,4,4,4], [14,1,2,12,6],
      [15,1,4,5,5], [17,1,2,12,6], [18,1,4,5,5], [19,1,2,12,6],
      [21,1,4,5,5], [22,1,2,12,6], [23,1,5,4,4], [24,4,2,12,6],
    ];
    expect(plan.sessions.filter((s) => s.title.includes("intervals"))).toHaveLength(prescriptions.length);
    for (const [week,day,repeats,hard,recovery] of prescriptions) {
      const run = session(week,day);
      expect(run.durationMin).toBe(40 + repeats * (hard + recovery));
      expect(run.detail).toContain(`${repeats} × (${hard} min hard`);
      expect(run.detail).toContain(`then ${recovery} min very easy`);
      expect(run.detail).toContain("Warm-up: run 20 min");
      expect(run.detail).toContain("Cooldown: run 20 min");
      expect(run.detail).toContain("including after the last");
    }
    expect(session(18,1).detail).toContain("table says 5 × 4");
    expect(session(19,5).detail).toContain("final 30 min");
  });

  it("keeps easy effort and hill practice within the published duration", () => {
    for (const run of plan.sessions.filter((s) => s.durationMin && !s.title.includes("intervals"))) {
      expect(run.detail).toContain(`Run ${run.durationMin} min at a conversational effort`);
      expect(run.detail).toContain("no separately timed warm-up");
    }
    expect(session(1,6).detail).toContain("Hike the uphills");
    expect(session(24,5).detail).toContain("Avoid substantial hills");
  });

  it("schedules the race start once and reserves its continuation day", () => {
    const schedule = buildSchedule([{id:"test",planId:plan.id,startDate:"2027-01-04",trainingDays:[],createdAt:"2026-01-01T00:00:00Z"}],{},[plan]);
    expect(schedule).toHaveLength(149);
    expect(schedule.at(-1)).toMatchObject({date:"2027-06-26",distanceKm:160.9344});
    expect(schedule.at(-1)?.detail).toContain("following day reserved");
    expect(schedule.filter((s) => s.date === "2027-06-27")).toHaveLength(0);
  });
});
