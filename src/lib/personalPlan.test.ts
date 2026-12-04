import { describe, expect, it } from "vitest";
import { parsePersonalPlanCsv, personalPlanTemplate } from "./personalPlan";
const header = "week,session,sport,title,duration_min,distance_km,notes\n";
describe("personal plan CSV", () => {
  it("imports a real owned schedule without inventing missing duration", () => {
    const plan = parsePersonalPlanCsv(
      header + '1,1,run,Long trail day,,160.934,"Own plan, overnight"',
      "100 mile build",
    );
    expect(plan.sessions[0].durationMin).toBeUndefined();
    expect(plan.sessions[0].distanceKm).toBe(160.934);
    expect(plan.sessions[0].detail).toBe("Own plan, overnight");
  });
  it("accepts quoted multiline notes, BOM and an editable example", () => {
    expect(
      parsePersonalPlanCsv(personalPlanTemplate, "Mine").sessions,
    ).toHaveLength(3);
    const plan = parsePersonalPlanCsv(
      "\uFEFF" + header + '1,1,swim,"Pool ""A""",30,1,"first\nsecond"',
      "Pool",
    );
    expect(plan.sessions[0].title).toBe('Pool "A"');
    expect(plan.sessions[0].detail).toBe("first\nsecond");
  });
  it("rejects invalid schedules and unsafe links", () => {
    for (const text of [
      header + "1,1,run,X,NaN,,",
      header + "1,1,run,X,,,",
      header + "1,1,run,X,30,,\n1,1,run,X,30,,",
      header + "1,2,run,X,30,,",
    ]) {
      expect(() => parsePersonalPlanCsv(text, "Mine")).toThrow();
    }
    expect(() =>
      parsePersonalPlanCsv(personalPlanTemplate, "Mine", "javascript:alert(1)"),
    ).toThrow();
  });
  it("allows gaps for rest weeks and up to seven training days", () => {
    const plan = parsePersonalPlanCsv(
      header + "1,1,run,Easy,30,,\n3,1,run,Next,30,,",
      "Rest week",
    );
    expect(plan.weeks).toBe(3);
    expect(plan.sessionsPerWeek).toBe(1);
  });
});
