import { describe, expect, it } from "vitest";
import snapshot from "./expl-builtins.json";
import { buildExplPlan } from "../lib/expl";
import { enrichMeeSession, getMeeCompletion, getMeeGuidance, meePaceAtPercent } from "./mee-guidance";

const meePlans = snapshot.plans.filter(plan => plan.file.startsWith("expl_mee_"))
  .map(({ name, file, workouts }) => buildExplPlan({ workouts }, name, file, `expl-${file.slice(0, -5)}`));
const session = (planId: string, id: string) => meePlans.find(plan => plan.id === planId)!.sessions.find(item => item.id === id)!;

describe("Marathon Excellence guidance", () => {
  it("uses the author's pace convention in both directions", () => {
    expect(meePaceAtPercent(300, 85)).toBeCloseTo(345);
    expect(meePaceAtPercent(300, 90)).toBeCloseTo(330);
    expect(meePaceAtPercent(300, 100)).toBe(300);
    expect(meePaceAtPercent(300, 110)).toBeCloseTo(270);
    expect(meePaceAtPercent(300, 90)).not.toBeCloseTo(300 / 0.9);
    const notes = getMeeGuidance(meePlans[0].id, "6 km at 90% 5k").join(" ");
    expect(notes).toContain("90% is 5:30/km");
    expect(notes).toContain("current estimated 5 km race fitness");
    expect(notes).toContain("do not divide pace");
    for (const [pace, percent] of [[0, 90], [NaN, 90], [300, Infinity], [300, 200]]) {
      expect(() => meePaceAtPercent(pace, percent)).toThrow(RangeError);
    }
  });

  it("preserves every variant's calendar identity and quantitative fields", () => {
    expect(meePlans).toHaveLength(10);
    for (const plan of meePlans) {
      expect([12, 18]).toContain(plan.weeks);
      for (const item of plan.sessions) {
        const enriched = enrichMeeSession(plan.id, item);
        expect({ ...enriched, detail: item.detail }).toEqual(item);
        expect(enriched.detail.startsWith(`${item.detail}\n\n`)).toBe(true);
        expect(enriched.durationMin).toBeUndefined();
        expect(enriched.detail).not.toMatch(/(?:open|buy|consult) (?:the )?(?:book|guide|source)/i);
      }
    }
  });

  it("does not treat terminology explanations as a completed workout recipe", () => {
    for (const plan of meePlans) {
      const assessment = getMeeCompletion(plan.id)!;
      expect(assessment.complete).toBe(false);
      expect(assessment.blockers.some(item => item.code === "missing-preparation")).toBe(true);
      expect(assessment.blockers.every(item => item.sourceUrl.startsWith("https://"))).toBe(true);
    }
    expect(getMeeCompletion("expl-marathon_hansons_beginner")).toBeUndefined();
    expect(getMeeGuidance("expl-marathon_hansons_beginner", "easy with strides")).toEqual([]);
  });

  it("retains AM/PM, ranges and unexplained asterisks without inventing optionality", () => {
    const planId = "expl-expl_mee_gale_12";
    const original = meePlans.find(plan => plan.id === planId)!.sessions.find(item => item.detail.includes("easy* / PM:"))!;
    const result = enrichMeeSession(planId, original);
    expect(result.detail.startsWith(original.detail)).toBe(true);
    expect(result.detail).toContain("two separate runs on the same day");
    expect(result.detail).toContain("does not interpret it as optional");
    expect(result.detail).not.toContain("the AM run is optional");
    expect(result.distanceKm).toBe(original.distanceKm);
    const alternative = session("expl-expl_mee_hurricane_18", "day-83");
    expect(enrichMeeSession("expl-expl_mee_hurricane_18", alternative).detail).toContain("Choose one; do not combine them");
    expect(enrichMeeSession("expl-expl_mee_hurricane_18", alternative).detail).not.toContain("asterisk is retained");
  });

  it("explains progression, strides, nested recoveries and float running", () => {
    const id = "expl-expl_mee_breeze_18";
    expect(getMeeGuidance(id, "7 km Kenyan-style progression run with optional fast finish").join(" ")).toContain("begin much slower");
    expect(getMeeGuidance(id, "7 km Kenyan-style progression run with optional fast finish").join(" ")).toContain("no separate finishing distance");
    expect(getMeeGuidance(id, "4 × 20 sec strides").join(" ")).toContain("walk or jog between repetitions");
    expect(getMeeGuidance(id, "2 sets of (6 × 500m with 30 sec walk), 4 min walk between sets").join(" ")).toContain("longer recovery between groups");
    expect(getMeeGuidance(id, "7 × (2 km at 100% MP, 1 km at 85% MP)").join(" ")).toContain("do not insert an additional rest");
    expect(getMeeGuidance(id, "5-4-3-2-1 km at 98–102% MP with 1 km easy run").join(" ")).toContain("successive repetition distances");
    expect(getMeeGuidance(id, "5-4-3-2-1 km at 98–102% MP with 1 km easy run").join(" ")).not.toContain("low and high options");
    expect(getMeeGuidance(id, "7-9 km easy").join(" ")).not.toContain("Repeat the whole group");
  });

  it("exposes inconsistent and incomplete recipes without silently fixing them", () => {
    for (const [planId, id] of [["expl-expl_mee_gale_12", "day-44"], ["expl-expl_mee_gale_18", "day-43"]]) {
      const original = session(planId, id);
      const result = enrichMeeSession(planId, original);
      expect(result.detail).toContain("32 min of");
      expect(result.detail).toContain("source does not say how to finish the partial cycle");
      expect(result.distanceKm).toBe(original.distanceKm);
    }
    const special = enrichMeeSession("expl-expl_mee_hurricane_12", session("expl-expl_mee_hurricane_12", "day-38"));
    expect(special.detail).toContain("without specifying the repetition recovery");
    expect(special.detail).not.toContain("with 30 sec walk");
  });

  it("adds exact public preparation only to the two matching sample sessions", () => {
    const id = "expl-expl_mee_wind_18";
    const wednesday = enrichMeeSession(id, session(id, "day-80"));
    const saturday = enrichMeeSession(id, session(id, "day-83"));
    expect(wednesday.detail).toContain("1.5 mi (2.41 km) of progressive warm-up and 4 strides");
    expect(saturday.detail).toContain("main set itself covers 24 km");
    expect(enrichMeeSession("expl-expl_mee_wind_12", session("expl-expl_mee_wind_12", "day-59")).detail).not.toContain("Author's public sample");
  });
});
