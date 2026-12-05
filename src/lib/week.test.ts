import { describe, expect, it } from "vitest";
import { getWeekStart, orderedWeekdays } from "./week";
import { monday } from "./demo";

describe("civil calendar weeks", () => {
  it("defaults to Monday and keeps the existing Monday helper", () => {
    expect(getWeekStart("2027-01-03")).toBe("2026-12-28");
    expect(monday("2027-01-03")).toBe("2026-12-28");
    expect(orderedWeekdays()).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  it("starts Sunday weeks on the exact boundary across a year", () => {
    expect(getWeekStart("2027-01-03", 0)).toBe("2027-01-03");
    expect(getWeekStart("2027-01-02", 0)).toBe("2026-12-27");
    expect(orderedWeekdays(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(getWeekStart("2027-02-30", 0)).toBe("");
  });

  it("does civil arithmetic across DST and timezone-skipped dates", () => {
    const previous = process.env.TZ;
    try {
      for (const zone of ["America/Los_Angeles", "Asia/Jerusalem", "Pacific/Apia"]) {
        process.env.TZ = zone;
        expect(getWeekStart("2027-03-14", 0)).toBe("2027-03-14");
        expect(getWeekStart("2027-03-14", 1)).toBe("2027-03-08");
        expect(getWeekStart("2027-11-07", 0)).toBe("2027-11-07");
        expect(getWeekStart("2011-12-30", 0)).toBe("2011-12-25");
      }
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
