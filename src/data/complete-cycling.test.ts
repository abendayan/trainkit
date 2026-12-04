import { describe, expect, it } from "vitest";
import { completeCyclingPlans } from "./complete-cycling";
import { buildSchedule, createEnrollment } from "../lib/planner";

describe("complete published indoor cycling workouts", () => {
  it("preserves the published frequencies and baseline durations", () => {
    expect(
      completeCyclingPlans.map((plan) => ({
        id: plan.id,
        weeks: plan.weeks,
        sessionsPerWeek: plan.sessionsPerWeek,
        durations: plan.sessions.map((session) => session.durationMin),
      })),
    ).toEqual([
      { id: "twheels-cardio-start", weeks: 1, sessionsPerWeek: 2, durations: [15, 15] },
      { id: "twheels-base-endurance", weeks: 1, sessionsPerWeek: 2, durations: [25, 25] },
      { id: "bodybike-ftp6", weeks: 6, sessionsPerWeek: 3, durations: Array(18).fill(60) },
    ]);
  });

  it("includes all timed phases and sums them to the calendar duration", () => {
    for (const plan of completeCyclingPlans) {
      expect(plan.sport).toBe("bike");
      expect(plan.mode).toBe("embedded");
      expect(plan.sourceUrl).toMatch(/^https:\/\//);
      expect(plan.sessions).toHaveLength(plan.weeks * plan.sessionsPerWeek);
      expect(new Set(plan.sessions.map((session) => session.id)).size).toBe(plan.sessions.length);
      for (const session of plan.sessions) {
        expect(session.detail).toContain("Warm-up (");
        expect(session.detail).toContain("Main set (");
        expect(session.detail).toContain("Cool-down (");
        expect(session.detail).not.toMatch(/open .*(?:guide|pdf)|calendar reference only|members? only/i);
        const phaseMinutes = [...session.detail.matchAll(
          /(?:Warm-up|Main set|Recovery|Cool-down) \(([\d.]+) min\):/g,
        )].map((match) => Number(match[1]));
        expect(phaseMinutes.length).toBeGreaterThanOrEqual(3);
        expect(phaseMinutes.every((minutes) => minutes > 0)).toBe(true);
        expect(phaseMinutes.reduce((sum, minutes) => sum + minutes, 0)).toBe(session.durationMin);
      }
    }
  });

  it("keeps recovery and calibration distinct from FTP work", () => {
    const ftp = completeCyclingPlans.find((plan) => plan.id === "bodybike-ftp6")!;
    expect(ftp.sessions.every((session) =>
      session.detail.includes("Recovery (4 min):") &&
      session.detail.includes("50% of your calibrated maximum-watt level") &&
      session.detail.includes("not 50% of FTP") &&
      session.detail.includes("Cool-down (6 min): Cool down at 100 rpm."),
    )).toBe(true);
    expect(new Set(ftp.sessions.map((session) => session.detail)).size).toBe(1);
    expect(ftp.sessions[0].detail).toContain("85–95% of FTP");
    expect(ftp.sessions[0].detail).toContain("number and length open");
  });

  it("labels short routines as repeatable weeks rather than fabricated courses", () => {
    for (const plan of completeCyclingPlans.filter((item) => item.provider.startsWith("TWHEELS"))) {
      expect(plan.title).toContain("repeatable");
      expect(plan.sourceNote).toContain("2–3");
      expect(plan.prerequisite).toContain("32-level bike");
    }
    expect(completeCyclingPlans[0].sessions[0].detail).toContain("omits the source’s optional accelerations");
    expect(completeCyclingPlans[1].sessions[0].detail).toContain("no interval recovery is prescribed");
  });

  it("can schedule every complete session without external workout lookup", () => {
    for (const plan of completeCyclingPlans) {
      const trainingDays = plan.sessionsPerWeek === 2 ? [1, 4] : [1, 3, 5];
      const enrollment = createEnrollment(plan.id, "2026-12-07", trainingDays, [plan]);
      const schedule = buildSchedule([enrollment], {}, [plan]);
      expect(schedule.map((session) => session.templateId)).toEqual(plan.sessions.map((session) => session.id));
      expect(schedule.every((session) => session.detail.includes("Main set ("))).toBe(true);
    }
  });
});
