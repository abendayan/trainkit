import { describe, expect, it } from "vitest";
import { learnToSwimPlan } from "./learn-to-swim";

describe("adult learn-to-swim skill progression", () => {
  it("keeps the published general teaching order as self-paced stages", () => {
    expect(learnToSwimPlan.progression).toBe("skills");
    expect(learnToSwimPlan.sessions.map(({ title }) => title)).toEqual([
      "Bubbles and bobs", "Front float", "Stand up from a float", "Back float",
      "Front glide", "Back glide", "Flutter kick", "Link arms and kick", "Freestyle with breathing",
    ]);
    expect(learnToSwimPlan.sessions.map(({ week, sequence }) => [week, sequence]))
      .toEqual(Array.from({ length: 9 }, (_, index) => [index + 1, 1]));
    expect(learnToSwimPlan.sourceUrl).toMatch(/^https:\/\/www\.usms\.org\//);
  });

  it("requires instructor-led practice without invented workout targets", () => {
    expect(learnToSwimPlan.mode).toBe("embedded");
    expect(learnToSwimPlan.prerequisite).toMatch(/No swimming ability required/i);
    expect(learnToSwimPlan.prerequisite).toMatch(/instructor in the water/i);
    expect(learnToSwimPlan.sourceNote).toMatch(/not a USMS frequency or deadline/i);
    expect(learnToSwimPlan.sourceNote).toMatch(/do not hyperventilate/i);
    for (const stage of learnToSwimPlan.sessions) {
      expect(stage.distanceKm).toBeUndefined();
      expect(stage.durationMin).toBeUndefined();
      expect(stage.detail).toMatch(/Progress when:/);
      expect(stage.detail).not.toMatch(/\b\d+\s*(?:m|metres?|meters?|minutes?|reps?)\b/i);
    }
  });
});
