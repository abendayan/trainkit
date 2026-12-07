import { describe, expect, it } from "vitest";
import snapshot from "./expl-builtins.json";
import { explBuiltInPlans } from "./expl-builtins";
import { plans } from "./plans";
import { buildSchedule } from "../lib/planner";

describe("bundled EXPL schedules", () => {
  it("contains all source plans with stable IDs, provenance, and complete daily offsets", () => {
    expect(snapshot.plans).toHaveLength(34);
    expect(snapshot.source).toBe("https://www.expl.space/resources/plans.json");
    expect(snapshot.catalogSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(explBuiltInPlans).toHaveLength(34);
    expect(new Set(explBuiltInPlans.map(p => p.id)).size).toBe(34);
    let days = 0;
    for (const [i, source] of snapshot.plans.entries()) {
      const plan = explBuiltInPlans[i];
      expect(source.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(plan.id).toBe(`expl-${source.file.slice(0, -5)}`);
      expect(plans).toContain(plan);
      expect(plan.calendarMode).toBe("fixed");
      expect(plan.totalDays).toBe(source.workouts.length);
      expect(plan.sourceUrl).toBe("https://www.expl.space/plan");
      expect(new Set(plan.sessions.map(s => s.id)).size).toBe(plan.sessions.length);
      days += source.workouts.length;
      for (const session of plan.sessions) {
        const offset = (session.week - 1) * 7 + session.dayOffset!;
        const original = source.workouts[offset];
        expect(original).toBeDefined();
        if(source.file==="marathon_pfitz_12_55.json"&&offset===60){
          expect(session.distanceKm).toBeUndefined();
          expect(session.title).toContain("distance needs review");
        }else if(original.totalDistance>0)
          expect(session.distanceKm).toBeCloseTo(original.totalDistance*1.609344,8);
        const pair=/^Long run (\d+(?:\.\d+)?) mi \((\d+(?:\.\d+)?) km\)$/.exec(original.description);
        if(pair&&Number(pair[1])===original.totalDistance){
          expect(session.title).toBe("Long run "+Number((Number(pair[1])*1.609344).toFixed(2))+" km");
          expect(session.detail).not.toContain(original.description);
          expect(session.prescription?.blocks[0].distanceM).toBeCloseTo(original.totalDistance*1609.344,6);
        }
      }
    }
    expect(days).toBe(3675);
    expect(explBuiltInPlans.reduce((n,p) => n + p.sessions.length, 0)).toBe(3185);
  });

  it("retains a goal offset before subsequent recovery days", () => {
    const plan = explBuiltInPlans.find(p => p.goalDayOffset !== undefined && p.goalDayOffset < p.totalDays! - 1)!;
    expect(plan).toBeDefined();
    const goalOffset = plan.goalDayOffset!;
    const goalDate = new Date(Date.UTC(2027, 4, 1));
    const startDate = new Date(goalDate.getTime() - goalOffset * 86_400_000).toISOString().slice(0, 10);
    const schedule = buildSchedule([{id:"test",planId:plan.id,startDate,trainingDays:[],createdAt:"2026-01-01T00:00:00.000Z"}], {}, [plan]);
    const goal = schedule.find(s => s.templateId === `day-${goalOffset + 1}`);
    expect(goal?.date).toBe("2027-05-01");
    expect(plan.totalDays! - goalOffset - 1).toBeGreaterThan(0);
  });
});
