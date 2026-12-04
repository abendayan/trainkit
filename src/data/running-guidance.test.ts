import { describe, expect, it } from "vitest";
import { getRunningGuidance } from "./running-guidance";
import { explBuiltInPlans } from "./expl-builtins";

describe("running workout guidance", () => {
  it("distinguishes Hansons half and full marathon pace", () => {
    expect(getRunningGuidance("expl-half_hansons", "3 x 2 km @ HMP -10s").join(" ")).toContain("half-marathon pace");
    expect(getRunningGuidance("expl-half_hansons", "3 x 2 km @ HMP -10s").join(" ")).not.toContain("goal marathon pace");
    expect(getRunningGuidance("expl-marathon_hansons", "MP - 10s").join(" ")).toContain("per mile faster");
  });
  it("keeps preparation and shakeout recovery inside the stated daily distance", () => {
    for (const [id, day] of [["expl-5K_pfitz_40", 37], ["expl-5K_pfitz_55", 38], ["expl-5K_pfitz_70", 38]] as const) {
      const workout = explBuiltInPlans.find(plan => plan.id === id)!.sessions.find(session => session.id === `day-${day}`)!;
      expect(workout.detail).toContain("part of the total distance, not extra");
      expect(workout.detail).toContain("warm up and cool down");
    }
    const shakeout = explBuiltInPlans.find(plan => plan.id === "expl-marathon_hansons_from_scratch")!.sessions.find(session => session.id === "day-115")!;
    expect(shakeout.detail).toContain("including between efforts");
    expect(shakeout.detail).toContain("does not prescribe exact recovery");
    expect(getRunningGuidance("expl-pfitz", "Tune-up race 8–15 km; total 21 km").join(" ")).toContain("remaining mileage is easy preparation and recovery");
    expect(getRunningGuidance("expl-pfitz", "VO2max 6 × 800 m @ 5K race pace").join(" ")).not.toContain("named race or time trial");
  });
  it("explains separate runs, proportional recovery and Unicode VO₂ notation locally", () => {
    expect(getRunningGuidance("expl-pfitz", "a.m. 6.4 km / p.m. 9.7 km").join(" ")).toContain("separate morning and evening");
    expect(getRunningGuidance("expl-pfitz", "VO₂ Max, jog 50% of interval time").join(" ")).toContain("4-minute repetition has a 2-minute recovery");
    expect(getRunningGuidance("expl-pfitz", "VO₂ Max").join(" ")).toContain("not sprinting");
  });
  it("identifies source plans requiring additional content", () => {
    expect(explBuiltInPlans.filter(p => p.mode === "guide")).toHaveLength(10);
    expect(explBuiltInPlans.filter(p => p.mode === "embedded")).toHaveLength(24);
    const corrected = explBuiltInPlans.find(p => p.id === "expl-marathon_pfitz_18_55")!;
    expect(corrected.sessions.some(s => s.detail.includes("28.97 km"))).toBe(true);
    const highMileage = explBuiltInPlans.find(p => p.id === "expl-marathon_pfitz_18_high")!;
    expect(highMileage.sessions.find(s => s.id === "day-107")?.detail).toContain("@ 5K race pace");
    expect(highMileage.sessions.find(s => s.id === "day-107")?.detail).toContain("Source transcription correction");
    const half = explBuiltInPlans.find(p => p.id === "expl-half_hansons_beginner")!;
    expect(half.sessions.some(s => s.distanceKm === 16.09344 && s.detail.includes("numeric distance field is zero"))).toBe(true);
  });
});
