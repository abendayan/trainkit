import { describe, expect, it } from "vitest";
import { planFitFacts } from "./PlanFit";
import type { AppState, PlanDefinition } from "../../types";
const state: AppState = {
  version: 1,
  profile: { name: "A", weeklyBudgetMin: 100, daysAvailable: [1] },
  enrollments: [],
  overrides: {},
  dailyMetrics: [],
  checkIns: [],
  workouts: [
    {
      id: "w",
      sport: "bike",
      date: "2027-03-15",
      durationMin: 80,
      distanceKm: 20,
      intent: "easy",
      source: "manual",
      sourceName: "Manual",
    },
    {
      id: "old",
      sport: "bike",
      date: "2027-01-01",
      durationMin: 1000,
      intent: "easy",
      source: "manual",
      sourceName: "Manual",
    },
  ],
};
const plan: PlanDefinition = {
  id: "p",
  title: "P",
  sport: "bike",
  multiSport: true,
  weeks: 2,
  sessionsPerWeek: 2,
  provider: "P",
  prerequisite: "P",
  summary: "P",
  sourceUrl: "https://example.com",
  sourceNote: "P",
  mode: "embedded",
  sessions: [
    {
      id: "b",
      week: 1,
      sequence: 1,
      title: "bike",
      sport: "bike",
      durationMin: 40,
      detail: "P",
      sourceUrl: "https://example.com",
    },
    {
      id: "s",
      week: 1,
      sequence: 2,
      title: "swim",
      sport: "swim",
      distanceKm: 1,
      detail: "P",
      sourceUrl: "https://example.com",
    },
    {
      id: "b2",
      week: 2,
      sequence: 1,
      title: "bike",
      sport: "bike",
      durationMin: 60,
      detail: "P",
      sourceUrl: "https://example.com",
    },
  ],
};
describe("plan-fit comparisons", () => {
  it("separates sports, limits actuals to 28 days and preserves unknown values", () => {
    const facts = planFitFacts(state, plan, "2027-03-15"),
      bike = facts.find((f) => f.sport === "bike")!,
      swim = facts.find((f) => f.sport === "swim")!;
    expect(bike.recentMinutes / 4).toBe(20);
    expect(bike.recentDistanceKm / 4).toBe(5);
    expect(bike.first.knownMinutes).toBe(40);
    expect(bike.peak.week).toBe(2);
    expect(swim.first.unknownMinutes).toBe(1);
    expect(swim.first.distanceKm).toBe(1);
    expect(facts.some((f) => f.sport === "run")).toBe(false);
  });
});
