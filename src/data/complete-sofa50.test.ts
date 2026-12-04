import { describe, expect, it, vi } from "vitest";
import { completeSofa50Plan } from "./complete-sofa50";
import { buildSchedule, createEnrollment, validateEnrollment } from "../lib/planner";

vi.mock("./plans", async () => {
  const { completeSofa50Plan: plan } = await import("./complete-sofa50");
  return { plans: [plan] };
});

const byId = (week: number, sequence: number) => completeSofa50Plan.sessions.find(session => session.id === `bc-sofa50-w${week}-s${sequence}`)!;

describe("complete outdoor Sofa to 50 km schedule", () => {
  it("preserves all 25 template identities, weeks, order and supported source totals", () => {
    const durations = [
      [30, 30, 30], [45, 45, 60], [60, 60, 90], [60, 60, 120],
      [60, 30, 60], [undefined, 60, 150], [undefined, 60, 90], [30, 30, 20, undefined],
    ];
    expect(completeSofa50Plan.id).toBe("bc-sofa50");
    expect(completeSofa50Plan.mode).toBe("embedded");
    expect(completeSofa50Plan.sport).toBe("bike");
    expect(completeSofa50Plan.sessions).toHaveLength(25);
    expect(completeSofa50Plan.sessions.map(session => [session.id, session.week, session.sequence, session.durationMin])).toEqual(
      durations.flatMap((week, wi) => week.map((minutes, si) => [`bc-sofa50-w${wi + 1}-s${si + 1}`, wi + 1, si + 1, minutes])),
    );
    expect(byId(8, 4).distanceKm).toBe(50);
    expect(completeSofa50Plan.calendarMode).toBeUndefined();
    expect(completeSofa50Plan.sessions.every(session => session.dayOffset === undefined)).toBe(true);
    for (const session of completeSofa50Plan.sessions) {
      expect(session.sourceUrl).toContain(`#page=${session.week}`);
      expect(session.detail).toMatch(/RPE/);
      expect(session.detail).not.toMatch(/open .*(pdf|guide)|calendar reference only/i);
    }
  });

  it("embeds the exact tempo progression with effort inside each phase", () => {
    for (const [week, sequence, middle, end] of [[3, 1, 20, 20], [3, 2, 20, 20], [4, 1, 20, 20], [4, 2, 20, 20], [5, 1, 20, 20], [6, 2, 25, 15], [7, 2, 30, 10]]) {
      const session = byId(week, sequence);
      expect(session.detail).toContain(`20 min easy at RPE 3–4; ${middle} min tempo at RPE 5–6; ${end} min easy at RPE 3–4`);
      expect(session.durationMin).toBe(20 + middle + end);
      expect(session.detail).toContain("short sentences");
      expect(session.detail).toContain("flat loop");
    }
  });

  it("retains all hill phases without concealing the source's nominal-duration problem", () => {
    const week6 = byId(6, 1), week7 = byId(7, 1);
    for (const [session, climbs, ending] of [[week6, 3, 25], [week7, 4, 20]] as const) {
      expect(session.durationMin).toBeUndefined();
      expect(session.detail).toContain("10 min easy");
      expect(session.detail).toContain(`${climbs} climbs of 5 min`);
      expect(session.detail).toContain("5 min for recovery between climbs");
      expect(session.detail).toContain(`${ending} min steady flat`);
      expect(session.detail).toContain("RPE 7–8");
      expect(session.detail).toContain("source labels this ride 60 min");
      expect(session.detail).toContain("last descent");
    }
    expect(week6.detail).toContain("add to 60 min");
    expect(week7.detail).toContain("add to 65 min");
    expect(week7.detail).toContain("1 min seated and 1 min standing");
  });

  it("includes cadence, long-ride fuelling, recovery and the final taper", () => {
    expect(byId(1, 1).detail).toContain("80–90 rpm");
    expect(byId(2, 2).detail).toContain("water bottle");
    expect(byId(3, 3).detail).toContain("after 60 min");
    expect(byId(4, 3).detail).toContain("every 20–30 min");
    expect(byId(5, 2).detail).toContain("recovery spin");
    expect(byId(6, 3).detail).toContain("RPE 5–6 on climbs");
    expect(byId(7, 3).detail).toContain("clothing, kit and fuelling");
    expect(byId(8, 3).durationMin).toBe(20);
    expect(byId(8, 4).durationMin).toBeUndefined();
    expect(completeSofa50Plan.sourceNote).toContain("0–60 min");
    expect(completeSofa50Plan.sourceNote).toContain("permits rest");
    expect(completeSofa50Plan.prerequisite).toContain("outdoor flat loops and hills");
  });

  it("keeps the existing flexible weekday placement, including the fourth final-week ride", () => {
    expect(validateEnrollment("bc-sofa50", "2026-12-07", [1, 3, 5])).toContain("at least four");
    const enrollment = createEnrollment("bc-sofa50", "2026-12-07", [2, 4, 6, 0]);
    const schedule = buildSchedule([enrollment], {});
    expect(schedule).toHaveLength(25);
    expect(schedule.filter(session => session.week === 1).map(session => session.date)).toEqual(["2026-12-08", "2026-12-10", "2026-12-13"]);
    expect(schedule.filter(session => session.week === 8).map(session => session.date)).toEqual(["2027-01-26", "2027-01-28", "2027-01-30", "2027-01-31"]);
    expect(schedule.every(session => session.detail === completeSofa50Plan.sessions.find(template => template.id === session.templateId)!.detail)).toBe(true);
  });
});
