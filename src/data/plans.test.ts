import { describe, expect, it } from "vitest";
import { plans } from "./plans";
import { additionalPlans } from "./indoor-and-beginner";
import { buildSchedule } from "../lib/planner";

describe("built-in library upgrades", () => {
  it("has unique registry IDs and retains old guide IDs for saved calendars", () => {
    expect(new Set(plans.map((plan) => plan.id)).size).toBe(plans.length);
    for (const old of additionalPlans)
      expect(plans.some((plan) => plan.id === old.id)).toBe(true);
  });

  it("adds complete swim instructions without losing saved dates or completion", () => {
    for (const id of ["swimathon-400", "swimjim-beginner"]) {
      const old = additionalPlans.find((plan) => plan.id === id)!;
      const updated = plans.find((plan) => plan.id === id)!;
      expect(updated.mode).toBe("embedded");
      expect(updated.sessions.map((session) => session.id)).toEqual(
        old.sessions.map((session) => session.id),
      );
      const sessionId = `existing:${old.sessions[0].id}`;
      const calendar = buildSchedule(
        [{ id: "existing", planId: id, startDate: "2026-12-07",
          trainingDays: old.sessionsPerWeek === 2 ? [2, 5] : [1, 3, 5],
          createdAt: "2026-12-01T00:00:00Z" }],
        { [sessionId]: { date: "2026-12-09", status: "done", durationMin: 17 } },
      );
      expect(calendar.find((session) => session.id === sessionId)).toMatchObject({
        date: "2026-12-09", status: "done", durationMin: 17,
        detail: expect.stringContaining("Warm-up:"),
      });
    }
  });
});
