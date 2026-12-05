import { describe, it, expect } from "vitest";
import { initialState, parseBackup } from "./storage";
import { createContinuationEnrollment } from "./planContinuation";
import { getWeekStart } from "./week";

describe("week preferences and continuation backups", () => {
  it("anchors a first workout of week three to the chosen Monday", () => {
    expect(createContinuationEnrollment("nhs-c25k", "nhs-c25k-w3-s1", "2026-12-07", [1, 3, 5]).continueFrom?.date).toBe("2026-12-07");
  });
  it("preserves Sunday and the selected workout through a backup round trip", () => {
    const state = initialState();
    state.profile.weekStartsOn = 0;
    state.enrollments = [createContinuationEnrollment("nhs-c25k", "nhs-c25k-w3-s2", "2026-12-09", [1, 3, 5])];
    const restored = parseBackup(JSON.stringify(state));
    expect(restored).toEqual(state);
    expect(getWeekStart("2026-12-06", restored.profile.weekStartsOn)).toBe("2026-12-06");
  });
  it("accepts earlier backups with Monday as the effective default", () => {
    const state = initialState();
    delete state.profile.weekStartsOn;
    const restored = parseBackup(JSON.stringify(state));
    expect(getWeekStart("2026-12-06", restored.profile.weekStartsOn)).toBe("2026-11-30");
  });
  it("rejects unsupported weekday settings and malformed continuation metadata", () => {
    const state = initialState();
    for (const weekStartsOn of [2, "0", null, -1])
      expect(() => parseBackup(JSON.stringify({ ...state, profile: { ...state.profile, weekStartsOn } }))).toThrow();
    const enrollment = { id: "e", planId: "nhs-c25k", startDate: "2026-12-01", trainingDays: [1, 3, 5], createdAt: "2026-12-01T10:00:00Z" };
    for (const continueFrom of [null, "week3", {}, { templateId: "", date: "2026-12-05" }, { templateId: "s", date: "2026-02-30" }])
      expect(() => parseBackup(JSON.stringify({ ...state, enrollments: [{ ...enrollment, continueFrom }] }))).toThrow();
  });
});
