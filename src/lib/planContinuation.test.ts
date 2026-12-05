import { describe, expect, it } from "vitest";
import type { AppState, Enrollment, PlanDefinition, Workout } from "../types";
import { initialState } from "./storage";
import { buildSchedule, createEnrollment } from "./planner";
import { emptyInsights } from "../features/insights/model";
import { applyAlternatives, defaultPlanning } from "../features/planning/model";
import {
  confirmPriorHealthMatch,
  continueExistingPlan,
  createContinuationEnrollment,
  possiblePriorHealthMatches,
} from "./planContinuation";

const fixed: PlanDefinition = {
  id: "continuation-test", sport: "run", title: "Source plan", provider: "Source",
  weeks: 2, sessionsPerWeek: 2, summary: "", prerequisite: "", sourceUrl: "", sourceNote: "",
  mode: "embedded", calendarMode: "fixed", totalDays: 14,
  sessions: [
    { id: "first", week: 1, sequence: 1, dayOffset: 0, title: "First", durationMin: 30, detail: "", sourceUrl: "" },
    { id: "second", week: 1, sequence: 2, dayOffset: 2, title: "Second", durationMin: 35, detail: "", sourceUrl: "" },
    { id: "anchor", week: 2, sequence: 1, dayOffset: 0, title: "Anchor", durationMin: 40, detail: "", sourceUrl: "" },
    { id: "last", week: 2, sequence: 2, dayOffset: 2, title: "Last", durationMin: 45, detail: "", sourceUrl: "" },
  ],
};
function fixture(): AppState {
  return {
    ...initialState(), personalPlans: [fixed],
    enrollments: [createContinuationEnrollment(fixed.id, "anchor", "2027-01-20", [], [fixed])],
    workouts: [], overrides: {}, insights: emptyInsights(),
  };
}
const workout = (id: string, patch: Partial<Workout> = {}): Workout => ({
  id, date: "2027-01-13", sport: "run", durationMin: 27, distanceKm: 4.2,
  avgHeartRate: 143, source: "apple-health", sourceName: "Apple Watch", intent: "unspecified", ...patch,
});
const scheduleFor = (state: AppState) => buildSchedule(state.enrollments, state.overrides, state.personalPlans);

describe("joining source plans already in progress", () => {
  it("back-calculates exact fixed anchors without inventing completion", () => {
    const state = fixture(), schedule = scheduleFor(state);
    expect(state.enrollments[0].startDate).toBe("2027-01-13");
    expect(schedule.find((s) => s.templateId === "anchor")?.date).toBe("2027-01-20");
    expect(schedule.filter((s) => s.beforeContinuation).map((s) => s.templateId)).toEqual(["first", "second"]);
    expect(schedule.every((s) => s.status === "planned")).toBe(true);
    expect(possiblePriorHealthMatches(state, state.enrollments[0], schedule).map((r) => r.suggestions)).toEqual([[], []]);
    expect(state.overrides).toEqual({});
  });
  it("uses the existing flexible scheduler for exact weekdays and the fourth final cycling ride", () => {
    const run = createContinuationEnrollment("nhs-c25k", "nhs-c25k-w3-s2", "2027-03-17", [1, 3, 5]);
    expect(buildSchedule([run], {}).find((s) => s.templateId === "nhs-c25k-w3-s2")?.date).toBe("2027-03-17");
    expect(() => createContinuationEnrollment("nhs-c25k", "nhs-c25k-w3-s2", "2027-03-16", [1, 3, 5])).toThrow(/cannot fall/);
    // Template ids come from the published source, including the special four-ride week.
    const bikePlan = createEnrollment("bc-sofa50", "2027-01-01", [0, 2, 4, 6]);
    const last = buildSchedule([bikePlan], {}).at(-1)!;
    const bike = createContinuationEnrollment("bc-sofa50", last.templateId, "2027-01-31", [0, 2, 4, 6]);
    expect(buildSchedule([bike], {}).find((s) => s.templateId === last.templateId)?.date).toBe("2027-01-31");
  });
  it("tags earlier same-day multisport source sequence independently of calendar moves", () => {
    const multi: PlanDefinition = {
      ...fixed, id: "same-day", multiSport: true, weeks: 1, totalDays: 7,
      sessions: [
        { ...fixed.sessions[0], id: "ride", sport: "bike" },
        { ...fixed.sessions[0], id: "run", sequence: 2, sport: "run" },
        { ...fixed.sessions[0], id: "swim", sequence: 3, sport: "swim" },
      ],
    };
    const e = createContinuationEnrollment(multi.id, "run", "2027-01-20", [], [multi]);
    const schedule = buildSchedule([e], { [`${e.id}:ride`]: { date: "2027-02-01" }, [`${e.id}:swim`]: { date: "2027-01-01" } }, [multi]);
    expect(schedule.find((s) => s.templateId === "ride")?.beforeContinuation).toBe(true);
    expect(schedule.find((s) => s.templateId === "run")?.beforeContinuation).toBeUndefined();
    expect(schedule.find((s) => s.templateId === "swim")?.beforeContinuation).toBeUndefined();
    expect(schedule.every((s) => s.status === "planned")).toBe(true);
  });
  it("rejects impossible source templates, invalid backups, range underflow and skill-course skipping", () => {
    const bad = { ...fixed, sessions: [...fixed.sessions, { ...fixed.sessions[0], id: "duplicate-slot" }, { ...fixed.sessions[0], id: "bad", dayOffset: 7 }] };
    for (const id of ["missing", "duplicate-slot", "bad"])
      expect(() => createContinuationEnrollment(bad.id, id, "2027-01-20", [], [bad])).toThrow(/workout|cannot fall/);
    expect(() => createContinuationEnrollment(fixed.id, "anchor", "1900-01-01", [], [fixed])).toThrow(/range/);
    expect(() => createContinuationEnrollment(fixed.id, "anchor", "2027-02-30", [], [fixed])).toThrow(/valid date/);
    const skills = { ...fixed, id: "skills-test", progression: "skills" as const };
    expect(() => createContinuationEnrollment(skills.id, "anchor", "2027-01-20", [], [skills])).toThrow(/instructor-reviewed/);
    const enrollment = fixture().enrollments[0];
    for (const continueFrom of [null, {}, { templateId: "missing", date: "2027-01-20" }, { templateId: "anchor", date: "2027-01-21" }, { templateId: "anchor", date: "bad" }])
      expect(buildSchedule([{ ...enrollment, continueFrom } as Enrollment], {}, [fixed])).toEqual([]);
    expect(buildSchedule([{ ...enrollment, planId: skills.id }], {}, [skills])).toEqual([]);
    const flexible = { ...fixed, id: "bad-flex", calendarMode: undefined, sessions: [{ ...fixed.sessions[0], sequence: 9 }] };
    expect(() => createContinuationEnrollment(flexible.id, "first", "2027-01-20", [1, 3], [flexible])).toThrow(/cannot fall/);
  });
  it("resumes an existing plan while retaining identity, history dates, links and manual adaptations", () => {
    const state = fixture();
    state.enrollments = [createEnrollment(fixed.id, "2027-01-01", [], [fixed])];
    const [first, second, anchor, last] = scheduleFor(state);
    state.overrides = { [first.id]: { status: "done", durationMin: 25 }, [second.id]: { status: "skipped" }, [anchor.id]: { date: "2027-01-18" }, [last.id]: { date: "2027-02-01" } };
    state.insights!.matches = [{ sessionId: first.id, workoutId: "existing", outcome: "full" }];
    const next = continueExistingPlan(state, state.enrollments[0].id, "anchor", "2027-01-20", []);
    expect(next.enrollments[0]).toMatchObject({ id: state.enrollments[0].id, createdAt: state.enrollments[0].createdAt, startDate: "2027-01-13" });
    expect(scheduleFor(next).find((s) => s.id === first.id)).toMatchObject({ date: "2027-01-01", durationMin: 25, status: "done", beforeContinuation: true });
    expect(scheduleFor(next).find((s) => s.id === second.id)).toMatchObject({ date: "2027-01-03", status: "skipped" });
    expect(scheduleFor(next).find((s) => s.id === anchor.id)?.date).toBe("2027-01-20");
    expect(scheduleFor(next).find((s) => s.id === last.id)?.date).toBe("2027-02-01");
    expect(next.insights).toBe(state.insights);
    expect(next.planning).toBe(state.planning);
    expect(() => continueExistingPlan(state, state.enrollments[0].id, "first", "2027-01-20", [])).toThrow(/planned/);
  });
});

describe("reviewing possible prior Health activities", () => {
  it("reviews the actual saved substitute prescription and rejects a changed substitution", () => {
    const state = fixture(); state.workouts = [workout("actual")];
    const alternative = { ...fixed, id: "alternative", sessions: [{ ...fixed.sessions[0], id: "short", durationMin: 20, distanceKm: 3 }] };
    state.personalPlans!.push(alternative);
    const first = scheduleFor(state)[0];
    state.planning = { ...defaultPlanning(state), alternatives: { [first.id]: { planId: alternative.id, templateId: "short" } } };
    const schedule = applyAlternatives(scheduleFor(state), state.planning, state.personalPlans);
    const row = possiblePriorHealthMatches(state, state.enrollments[0], schedule)[0];
    expect(row.session).toMatchObject({ durationMin: 20, distanceKm: 3, substitutionSource: { planId: alternative.id, templateId: "short" } });
    const review = { session: row.session, workout: row.suggestions[0] };
    expect(confirmPriorHealthMatch(state, review, "partial", true).insights!.matches[0].outcome).toBe("partial");
    expect(() => confirmPriorHealthMatch({ ...state, planning: { ...state.planning!, alternatives: {} } }, review, "full", true)).toThrow(/changed|available/);
  });
  it("returns actual metrics and only nearby same-sport Health activities respecting one-to-one links and exclusions", () => {
    const state = fixture(), schedule = scheduleFor(state);
    state.workouts = [workout("actual"), workout("near", { date: "2027-01-11" }), workout("far", { date: "2027-01-10" }), workout("wrong-sport", { sport: "bike" }), workout("manual", { source: "manual" }), workout("demo", { source: "demo" }), workout("excluded"), workout("occupied"), workout("bad-date", { date: "bad" }), workout("duplicate"), workout("duplicate")];
    state.insights!.excludedWorkoutIds = ["excluded"];
    state.insights!.matches = [{ sessionId: "another-session", workoutId: "occupied", outcome: "partial" }];
    const rows = possiblePriorHealthMatches(state, state.enrollments[0], schedule);
    expect(rows[0].suggestions.map((w) => w.id)).toEqual(["actual", "near"]);
    expect(rows[0].suggestions[0]).toEqual(state.workouts[0]);
    expect(rows[0].suggestions[0]).toMatchObject({ durationMin: 27, distanceKm: 4.2, avgHeartRate: 143 });
    expect(state.overrides).toEqual({});
    state.insights!.matches.push({ sessionId: schedule[0].id, workoutId: "other", outcome: "partial" });
    expect(possiblePriorHealthMatches(state, state.enrollments[0], schedule)[0].suggestions).toEqual([]);
  });
  it("requires explicit review confirmation; full marks done and partial remains planned without changing other state", () => {
    const state = fixture(); state.workouts = [workout("actual")];
    const row = possiblePriorHealthMatches(state, state.enrollments[0], scheduleFor(state))[0];
    const review = { session: row.session, workout: row.suggestions[0] };
    expect(() => confirmPriorHealthMatch(state, review, "full", false)).toThrow(/Explicitly/);
    const full = confirmPriorHealthMatch(state, review, "full", true);
    expect(full.overrides[row.session.id].status).toBe("done");
    expect(full.insights!.matches).toEqual([{ sessionId: row.session.id, workoutId: "actual", outcome: "full" }]);
    expect(full.workouts).toBe(state.workouts); expect(full.enrollments).toBe(state.enrollments); expect(full.planning).toBe(state.planning);
    const partial = confirmPriorHealthMatch(state, review, "partial", true);
    expect(partial.overrides[row.session.id].status).toBe("planned");
    expect(partial.insights!.matches[0].outcome).toBe("partial");
    expect(state.insights!.matches).toEqual([]); expect(state.overrides).toEqual({});
    const doneState = { ...state, overrides: { [row.session.id]: { status: "done" as const } } };
    expect(possiblePriorHealthMatches(doneState, doneState.enrollments[0], scheduleFor(doneState))[0].suggestions).toEqual([]);
    expect(() => confirmPriorHealthMatch(doneState, review, "partial", true)).toThrow(/changed|available/);
  });
  it("revalidates deleted/changed activities, sessions, exclusions, links and source data against latest state", () => {
    const state = fixture(); state.workouts = [workout("actual")];
    const row = possiblePriorHealthMatches(state, state.enrollments[0], scheduleFor(state))[0];
    const review = { session: row.session, workout: row.suggestions[0] };
    const variants: AppState[] = [
      { ...state, workouts: [] },
      { ...state, workouts: [workout("actual", { durationMin: 28 })] },
      { ...state, workouts: [workout("actual", { source: "manual" })] },
      { ...state, enrollments: [] },
      { ...state, overrides: { [row.session.id]: { date: "2027-02-01" } } },
      { ...state, personalPlans: [{ ...fixed, sessions: fixed.sessions.map((s) => s.id === "first" ? { ...s, durationMin: 60 } : s) }] },
      { ...state, insights: { ...emptyInsights(), excludedWorkoutIds: ["actual"] } },
      { ...state, insights: { ...emptyInsights(), matches: [{ sessionId: "other", workoutId: "actual", outcome: "full" }] } },
      { ...state, insights: { ...emptyInsights(), matches: [{ sessionId: row.session.id, workoutId: "other", outcome: "partial" }] } },
    ];
    for (const latest of variants)
      expect(() => confirmPriorHealthMatch(latest, review, "full", true)).toThrow(/changed|available/);
    // Review snapshots retain the exact displayed metrics even if an importer
    // mutates an existing record before the confirmation callback runs.
    state.workouts[0].durationMin = 99;
    expect(() => confirmPriorHealthMatch(state, review, "full", true)).toThrow(/changed|available/);
  });
});
