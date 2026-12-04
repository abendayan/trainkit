import { describe, expect, it } from "vitest";
import snapshot from "./expl-builtins.json";
import { buildExplPlan } from "../lib/expl";
import { enrichHigdonSession, higdonSourceUrl } from "./higdon-guidance";

const rawPlans = snapshot.plans.filter(plan => plan.file.includes("higdon"));
const plans = rawPlans.map(({ workouts, name, file }) => buildExplPlan({ workouts }, name, file, `expl-${file.slice(0, -5)}`));
const enrich = (planId: string, detail: string) => enrichHigdonSession(planId, { id: "test", week: 1, sequence: 1, detail, title: detail, sourceUrl: "https://www.expl.space/plan" });
const advanced = "expl-marathon_higdon_advanced_2";

describe("locally complete Higdon instructions", () => {
  it("covers every training category in all six schedules without moving days or changing source distances", () => {
    expect(plans).toHaveLength(6);
    for (const plan of plans) {
      expect(higdonSourceUrl(plan.id)).toMatch(/^https:\/\/www.halhigdon.com\//);
      for (const before of plan.sessions) {
        const after = enrichHigdonSession(plan.id, before);
        expect(after.detail.length, `${plan.id} ${before.detail}`).toBeGreaterThan(before.detail.length);
        expect(after.detail.startsWith(before.detail + "\n\n")).toBe(true);
        for (const key of ["id", "week", "sequence", "dayOffset", "distanceKm", "sourceUrl"] as const) expect(after[key]).toBe(before[key]);
      }
    }
  });

  it("uses a disclosed cycling variant without inventing a fixed time from a range", () => {
    for (const plan of plans) for (const before of plan.sessions.filter(session => session.detail === "Cross")) {
      const after = enrichHigdonSession(plan.id, before);
      expect(after.sport).toBe("bike");
      expect(after.title).toContain("cycling option");
      expect(after.detail).toContain("swimming or walking");
      expect(after.distanceKm).toBeUndefined();
      if (plan.id.endsWith("novice_2")) expect(after.durationMin).toBe(60);
      else {
        expect(after.durationMin).toBeUndefined();
        expect(after.detail).toContain(plan.id.includes("intermediate") ? "30–60 minutes" : "no fixed time");
      }
    }
  });

  it("treats tempo numbers as total minutes and includes the progressive effort and recoveries", () => {
    for (const minutes of [30, 35, 40, 45, 50]) {
      const session = enrich(advanced, `${minutes} tempo`);
      expect(session.durationMin).toBe(minutes);
      expect(session.detail).toContain(`${minutes} minutes TOTAL`);
      expect(session.detail).toContain("easy beginning and ending");
      expect(session.detail).toContain("10K race effort");
      expect(session.detail).toContain("3–6 minutes");
      expect(session.distanceKm).toBeUndefined();
    }
  });

  it("specifies hill and 800 m recovery while preserving the source's flexible 400 m target", () => {
    const hill = enrich(advanced, "7 x hill");
    expect(hill.detail).toContain("7 uphill repetitions");
    expect(hill.detail).toContain("quarter-mile (about 400 m)");
    expect(hill.detail).toContain("jog back downhill");
    const intervals = enrich(advanced, "8 x 800");
    expect(intervals.detail).toContain("8 repetitions of 800 m faster than marathon pace");
    expect(intervals.detail).toContain("jog and/or walk 400 m");
    expect(intervals.detail).toContain("3:30 marathon → 3 min 30 sec per 800 m");
    const taper = enrich(advanced, "4 x 400");
    expect(taper.detail).toContain("4 fast repetitions of 400 m");
    expect(taper.detail).toContain("walking or jogging recovery");
    expect(taper.detail).toContain("no exact pace, recovery length");
    expect(taper.detail).not.toContain("5K pace");
    for (const session of [hill, intervals, taper]) {
      expect(session.durationMin).toBeUndefined();
      expect(session.distanceKm).toBeUndefined();
    }
  });

  it("distinguishes long runs, marathon pace and races", () => {
    for (const plan of plans) {
      const weekend = plan.sessions.find(session => session.detail === (plan.id.includes("novice_1") ? "9.7 km" : plan.id.includes("intermediate_1") || plan.id.includes("novice_2") ? "12.9 km" : "16.1 km"))!;
      expect(enrichHigdonSession(plan.id, weekend).detail).toContain("Long run:");
      const race = plan.sessions.find(session => session.detail === "Marathon")!;
      expect(enrichHigdonSession(plan.id, race).title).toBe("Marathon race");
    }
    expect(enrich(advanced, "16.1 km pace").detail).toContain("goal marathon");
    expect(enrich(advanced, "Half Marathon").title).toBe("Half-marathon race");
    const novice = plans.find(plan => plan.id.endsWith("novice_1"))!;
    const shakeout = { ...novice.sessions[0], week: 18, dayOffset: 5, detail: "3.2 km run" };
    expect(enrichHigdonSession(novice.id, shakeout).detail).not.toContain("Long run:");
    expect(Math.round(30 / 1.609344)).toBe(19);
    expect(Math.round(90 / 1.609344)).toBe(56);
  });

  it("leaves unrelated plans untouched", () => {
    const input = { id: "x", week: 1, sequence: 1, title: "Cross", detail: "Cross", sourceUrl: "source" };
    expect(enrichHigdonSession("expl-hansons", input)).toBe(input);
    expect(higdonSourceUrl("expl-hansons")).toBeUndefined();
    expect(higdonSourceUrl("toString")).toBeUndefined();
  });
});
