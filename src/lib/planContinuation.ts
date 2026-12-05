import { plans } from "../data/plans";
import type { AppState, Enrollment, PlanDefinition, ScheduledSession, Workout } from "../types";
import { emptyInsights, matchSuggestions, matchWorkout } from "../features/insights/model";
import { applyAlternatives } from "../features/planning/model";
import { buildSchedule, civilDay, createEnrollment, dateString, validateEnrollment } from "./planner";

const DAY = 86_400_000;

/** Anchor a real source session; earlier prescriptions remain unconfirmed history. */
export function createContinuationEnrollment(
  planId: string,
  templateId: string,
  date: string,
  trainingDays: number[],
  customPlans: PlanDefinition[] = [],
): Enrollment {
  const plan = [...plans, ...customPlans].find((p) => p.id === planId);
  if (!plan || plan.mode !== "embedded") throw new Error("Choose a published plan with source workouts.");
  if (plan.progression === "skills")
    throw new Error("Skill courses need instructor-reviewed progression. Continue through the existing lesson flow.");
  const target = civilDay(date);
  if (target === null) throw new Error("Choose a valid date between 1900 and 2200.");
  const validation = validateEnrollment(planId, date, trainingDays, customPlans);
  if (validation) throw new Error(validation);
  const template = Array.isArray(plan.sessions) && plan.sessions.find((s) => s?.id === templateId);
  if (!template || !Number.isInteger(template.week) || template.week < 1 || template.week > plan.weeks)
    throw new Error("Choose an eligible source workout from this plan.");
  const base = target - (template.week - 1) * 7 * DAY;
  const offsets = plan.calendarMode === "fixed" ? [template.dayOffset] : [0, 1, 2, 3, 4, 5, 6];
  for (const offset of offsets) {
    if (!Number.isInteger(offset) || offset! < 0 || offset! > 6) continue;
    const startDate = dateString(base - offset! * DAY);
    if (civilDay(startDate) === null) continue;
    const enrollment = createEnrollment(planId, startDate, trainingDays, customPlans);
    // Reuse the scheduler for weekday placement, Sofa50's final week, malformed
    // source slots, and fixed-plan bounds instead of duplicating those rules.
    const session = buildSchedule([enrollment], {}, customPlans).find((s) => s.templateId === templateId);
    if (session?.date !== date) continue;
    return { ...enrollment, continueFrom: { templateId, date } };
  }
  throw new Error("This source workout cannot fall on that date with these training days, or the full plan is outside the supported date range.");
}

function currentSchedule(state: AppState): ScheduledSession[] {
  return applyAlternatives(
    buildSchedule(state.enrollments, state.overrides, state.personalPlans),
    state.planning,
    state.personalPlans,
  );
}

/** Keep identity, matches, adaptations and completed calendar history when resuming. */
export function continueExistingPlan(
  state: AppState,
  enrollmentId: string,
  templateId: string,
  date: string,
  trainingDays: number[],
): AppState {
  const existing = state.enrollments.find((e) => e.id === enrollmentId);
  if (!existing) throw new Error("This plan is no longer enrolled.");
  const previous = currentSchedule(state).filter((s) => s.enrollmentId === enrollmentId);
  const selected = previous.find((s) => s.templateId === templateId);
  if (!selected || selected.status !== "planned") throw new Error("Choose a planned source workout to continue from.");
  const enrollment = {
    ...existing,
    ...createContinuationEnrollment(existing.planId, templateId, date, trainingDays, state.personalPlans),
    id: existing.id,
    createdAt: existing.createdAt,
  };
  const overrides = { ...state.overrides };
  for (const session of previous) {
    if (session.status === "done" || session.status === "skipped")
      overrides[session.id] = { ...overrides[session.id], date: session.date };
  }
  overrides[selected.id] = { ...overrides[selected.id], date };
  return {
    ...state,
    enrollments: state.enrollments.map((e) => e.id === enrollmentId ? enrollment : e),
    overrides,
  };
}

export interface PriorHealthReview {
  session: ScheduledSession;
  suggestions: Workout[];
}
export interface ReviewedPriorHealthMatch {
  session: ScheduledSession;
  workout: Workout;
}
const sameSnapshot = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Possibilities only: missing activities and suggestions never change completion. */
export function possiblePriorHealthMatches(
  state: AppState,
  enrollment: Enrollment,
  schedule: ScheduledSession[],
): PriorHealthReview[] {
  const current = state.enrollments.find((e) => e.id === enrollment.id);
  if (!current?.continueFrom || !sameSnapshot(current, enrollment)) return [];
  const insights = state.insights ?? emptyInsights();
  const latest = currentSchedule(state);
  const prior = schedule.filter((s) =>
    s.enrollmentId === enrollment.id && s.beforeContinuation && s.progression !== "skills" &&
    latest.some((actual) => actual.id === s.id && sameSnapshot(actual, s)),
  );
  const counts = new Map<string, number>();
  for (const w of state.workouts) counts.set(w.id, (counts.get(w.id) ?? 0) + 1);
  const activities = state.workouts.filter((w) => w.source === "apple-health" && counts.get(w.id) === 1);
  return prior.map((session) => ({
    session: structuredClone(session),
    suggestions: session.status === "planned" ? activities.filter((workout) =>
      matchSuggestions(workout, [session], insights).length > 0,
    ).map((workout) => ({ ...workout })) : [],
  }));
}

/** Apply only the exact reviewed records against the latest state. */
export function confirmPriorHealthMatch(
  state: AppState,
  review: ReviewedPriorHealthMatch,
  outcome: "full" | "partial",
  confirmed: boolean,
): AppState {
  if (confirmed !== true) throw new Error("Explicitly confirm the reviewed Health activity match.");
  if (outcome !== "full" && outcome !== "partial") throw new Error("Choose a full or partial match.");
  const enrollment = state.enrollments.find((e) => e.id === review.session.enrollmentId);
  const rows = enrollment ? possiblePriorHealthMatches(state, enrollment, currentSchedule(state)) : [];
  const row = rows.find((r) => r.session.id === review.session.id && sameSnapshot(r.session, review.session));
  const workout = row?.suggestions.find((w) => w.id === review.workout.id && sameSnapshot(w, review.workout));
  if (!row || !workout)
    throw new Error("This reviewed match has changed or is no longer available. Review the latest activities and plan again.");
  return {
    ...state,
    insights: matchWorkout(state.insights ?? emptyInsights(), row.session, workout, outcome),
    overrides: {
      ...state.overrides,
      [row.session.id]: {
        ...state.overrides[row.session.id],
        status: outcome === "full" ? "done" : "planned",
      },
    },
  };
}
