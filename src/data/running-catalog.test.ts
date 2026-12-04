import { describe, expect, it } from "vitest";
import { runningCatalog } from "./running-catalog";

describe("running catalogue discovery", () => {
  it("covers the app’s canonical filters from C25K through 100 miles", () => {
    const distances = new Set(
      runningCatalog.flatMap((guide) => guide.distances),
    );
    for (const distance of [
      "C25K",
      "5K",
      "10K",
      "Half",
      "Marathon",
      "50K",
      "50mi",
      "100K",
      "100mi",
    ]) {
      expect(distances.has(distance), `missing filter ${distance}`).toBe(true);
    }
    expect(distances.has("Half marathon")).toBe(false);
    expect(distances.has("50 miles")).toBe(false);
    expect(distances.has("100 miles")).toBe(false);
    expect(
      runningCatalog.find((guide) => guide.embeddedPlanId === "nhs-c25k")
        ?.distances,
    ).toEqual(["C25K", "5K"]);
  });
  it("retains distinct Pfitzinger book variants and secure original-source references", () => {
    expect(
      runningCatalog.filter((guide) => guide.id.startsWith("pfitz-am-")),
    ).toHaveLength(8);
    expect(
      runningCatalog.some((guide) => guide.id.startsWith("pfitz-frr-")),
    ).toBe(true);
    expect(new Set(runningCatalog.map((guide) => guide.id)).size).toBe(
      runningCatalog.length,
    );
    for (const guide of runningCatalog) {
      expect(new URL(guide.sourceUrl).protocol).toBe("https:");
    }
  });
});
