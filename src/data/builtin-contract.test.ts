import { describe, expect, it } from "vitest";
import { plans } from "./plans";
import { buildSchedule } from "../lib/planner";

const selectable = plans.filter(plan => plan.mode === "embedded");

describe("self-contained built-in plans", () => {
  it("includes local instructions for every selectable workout without requiring an external guide or import", () => {
    expect(selectable.length).toBeGreaterThan(30);
    for (const plan of selectable) {
      expect(plan.sessions.length, plan.id).toBeGreaterThan(0);
      for (const session of plan.sessions) {
        expect(session.detail.trim(), `${plan.id}/${session.id}`).not.toBe("");
        expect(session.detail, `${plan.id}/${session.id}`).not.toMatch(
          /open (?:the )?(?:original |publisher |British Cycling )?(?:guide|PDF)|consult (?:EXPL|the source)|calendar reference only|\[\[/i,
        );
      }
    }
  });

  it("carries the full recipe into the calendar, including the cycling option in running plans", () => {
    const higdon = selectable.filter(plan => plan.id.includes("higdon"));
    expect(higdon).toHaveLength(6);
    for (const plan of higdon) {
      const schedule = buildSchedule([{
        id: "saved", planId: plan.id, startDate: "2027-01-04",
        trainingDays: [], createdAt: "2026-12-04T00:00:00Z",
      }], {});
      expect(schedule).toHaveLength(plan.sessions.length);
      for (const template of plan.sessions) {
        const session = schedule.find(item => item.templateId === template.id)!;
        expect(session.detail).toBe(template.detail);
        expect(session.sport).toBe(template.sport ?? plan.sport);
      }
      for (const session of schedule.filter(item => item.title.includes("cycling option"))) {
        expect(session.sport).toBe("bike");
        expect(session.detail).toContain("Cycle easily");
      }
    }
  });

  it("keeps incomplete transcriptions out of the selectable library while retaining saved calendar identities", () => {
    const incomplete = plans.filter(plan => plan.id.includes("expl_mee_"));
    expect(incomplete).toHaveLength(10);
    for (const plan of incomplete) {
      expect(plan.mode).toBe("guide");
      expect(selectable).not.toContain(plan);
      expect(plan.sourceNote).toContain("Retained for existing calendars only");
      expect(buildSchedule([{
        id: "legacy", planId: plan.id, startDate: "2027-01-04",
        trainingDays: [], createdAt: "2026-12-04T00:00:00Z",
      }], {})).toHaveLength(plan.sessions.length);
    }
  });
});
