import { describe, expect, it } from "vitest";
import { initialState } from "./storage";
import { buildSchedule, createEnrollment } from "./planner";
import { recordSessionActivity } from "./recordSessionActivity";
import type { Workout } from "../types";
const state = () => ({ ...initialState(), enrollments: [createEnrollment("nhs-c25k", "2026-12-07", [1, 3, 5])] });
const workout: Workout = { id: "recorded", date: "2026-12-07", sport: "run", durationMin: 25, intent: "easy", source: "manual", sourceName: "Manual log" };
describe("recording a scheduled activity", () => {
  it("saves, matches and completes the full session together, preserving existing edits", () => {
    const s = state(), session = buildSchedule(s.enrollments, {})[0];
    s.overrides = { [session.id]: { date: "2026-12-08", durationMin: 35 } };
    const next = recordSessionActivity(s, session, workout, "full");
    expect(next.workouts).toEqual([workout]);
    expect(next.insights?.matches).toEqual([{ sessionId: session.id, workoutId: workout.id, outcome: "full" }]);
    expect(next.overrides[session.id]).toEqual({ date: "2026-12-08", durationMin: 35, status: "done" });
    expect(s.workouts).toEqual([]);
  });
  it("keeps partial workouts and instructor-reviewed skills from becoming complete", () => {
    const s = state(), session = buildSchedule(s.enrollments, {})[0];
    const partial = recordSessionActivity(s, session, workout, "partial");
    expect(partial.insights?.matches[0].outcome).toBe("partial");
    expect(partial.overrides).toEqual({});
    expect(recordSessionActivity(s, { ...session, progression: "skills" }, workout, "full").overrides).toEqual({});
  });
  it("retains an existing match and records a different-sport substitution honestly", () => {
    const s = state(), session = buildSchedule(s.enrollments, {})[0];
    const first = recordSessionActivity(s, session, workout, "partial");
    const next = recordSessionActivity(first, session, { ...workout, id: "second" }, "full");
    expect(next.insights?.matches).toHaveLength(1);
    expect(next.workouts).toHaveLength(2);
    expect(next.overrides).toEqual({});
    const substitution = recordSessionActivity(s, session, { ...workout, sport: "bike" }, "full");
    expect(substitution.insights?.matches[0].outcome).toBe("substitution");
    expect(substitution.overrides).toEqual({});
  });
});
