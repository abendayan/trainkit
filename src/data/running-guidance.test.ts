import { describe, expect, it } from "vitest";
import { getRunningGuidance } from "./running-guidance";
import { explBuiltInPlans } from "./expl-builtins";

describe("running workout guidance", () => {
  it("distinguishes Hansons half and full marathon pace", () => {
    expect(getRunningGuidance("expl-half_hansons", "3 x 2 km @ HMP -10s").join(" ")).toContain("half-marathon pace");
    expect(getRunningGuidance("expl-half_hansons", "3 x 2 km @ HMP -10s").join(" ")).not.toContain("goal marathon pace");
    expect(getRunningGuidance("expl-marathon_hansons", "MP - 10s").join(" ")).toContain("per mile faster");
  });
  it("identifies source plans requiring additional content", () => {
    expect(explBuiltInPlans.filter(p => p.mode === "guide")).toHaveLength(16);
    expect(explBuiltInPlans.filter(p => p.mode === "embedded")).toHaveLength(18);
    const corrected = explBuiltInPlans.find(p => p.id === "expl-marathon_pfitz_18_55")!;
    expect(corrected.sessions.some(s => s.detail.includes("28.97 km"))).toBe(true);
    const highMileage = explBuiltInPlans.find(p => p.id === "expl-marathon_pfitz_18_high")!;
    expect(highMileage.sessions.find(s => s.id === "day-107")?.detail).toContain("@ 5K race pace");
    expect(highMileage.sessions.find(s => s.id === "day-107")?.detail).toContain("Source transcription correction");
    const half = explBuiltInPlans.find(p => p.id === "expl-half_hansons_beginner")!;
    expect(half.sessions.some(s => s.distanceKm === 16.09344 && s.detail.includes("numeric distance field is zero"))).toBe(true);
  });
});
