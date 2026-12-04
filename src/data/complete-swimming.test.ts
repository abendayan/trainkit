import { describe, expect, it } from "vitest";
import { completeSwimmingPlans } from "./complete-swimming";

describe("complete beginner swim plans", () => {
  const [swimathon, swimjim] = completeSwimmingPlans;
  it("contains the published Swimathon components and flags inconsistent targets", () => {
    expect(swimathon.mode).toBe("embedded");
    expect(swimathon.sessions).toHaveLength(20);
    expect(swimathon.sessions.filter(s => s.sequence === 1).map(s => s.distanceKm)).toEqual([.075, .1, .125, .15, .175, .2, .25, .25, .325, .4]);
    const first = swimathon.sessions[0].detail;
    expect(first).toContain("Warm-up: 25 m");
    expect(first).toContain("Main: 25 m");
    expect(first).toContain("Cool-down: 25 m");
    expect(swimathon.sessions.find(s => s.week === 6)!.detail).toContain("2 × 25 m slow swimming with fast transitions");
    expect(swimathon.sessions.find(s => s.week === 8)!.detail).toContain("printed target is 300 m");
    expect(swimathon.sessions.find(s => s.week === 9)!.detail).toContain("printed target is 350 m");
  });
  it("keeps SwimJim's warm-up choice, rest targets and unspecified total", () => {
    expect(swimjim.mode).toBe("embedded");
    expect(swimjim.sessions).toHaveLength(24);
    expect(swimjim.sessions.every(s => s.distanceKm === undefined && s.durationMin === undefined)).toBe(true);
    expect(swimjim.sessions[0].detail).toContain("100–200 m");
    expect(swimjim.sessions[0].detail).toContain("4 pool lengths");
    expect(swimjim.sessions[0].detail).toContain("poolside");
    expect(swimjim.sessions[0].detail).toContain("does not specify a distance");
    expect(swimjim.sessions.find(s => s.week === 6)!.detail).toContain("6 × 25 m freestyle");
    expect(swimjim.sessions.find(s => s.week === 8)!.detail).toContain("15 breaths or fewer of rest");
  });
});
