import {validateRunningCalibration} from "../../coaching/runningCalibration";
import type {RunningCalibration} from "../../coaching/runningCalibration";
import {normalizeExplPlanDistances} from "../../lib/explDistance";
import type { AppState, ScheduledSession, Workout } from "../../types";
import { civilDay } from "../../lib/planner";
import { plans } from "../../data/plans";

export interface IntervalSplit {
  durationSec: number;
  distanceM?: number;
}
export interface WorkoutDetail {
  elevationM?: number;
  environment?: string;
  route?: string;
  trainer?: string;
  equipment?: string;
  conditions?: string;
  poolLengthM?: number;
  stroke?: string;
  continuousSwimDistanceM?: number;
  splits?: IntervalSplit[];
  power?: { durationSec: number; watts: number }[];
}
export interface SessionMatch {
  sessionId: string;
  workoutId: string;
  outcome: "full" | "partial" | "substitution";
  /** Omitted for athlete-confirmed links, including legacy matches. */
  origin?: "automatic";
}
export interface FtpEntry {
  id: string;
  date: string;
  watts: number;
  trainer: string;
  method: string;
}
export interface InsightsState {
  matches: SessionMatch[];
  excludedWorkoutIds: string[];
  /** Unlinking a recording is an explicit choice. Do not auto-link it again. */
  autoMatchDismissedWorkoutIds?: string[];
  /** Moving a booking must not turn an already-recorded destination activity into its completion. */
  autoMatchBlockedPairs?: {sessionId:string;workoutId:string}[];
  perWorkout: Record<string, WorkoutDetail>;
  ftpHistory: FtpEntry[];
  runningCalibration?:RunningCalibration;
}
export const emptyInsights = (): InsightsState => ({
  matches: [],
  excludedWorkoutIds: [],
  perWorkout: {},
  ftpHistory: [],
});
export function sourcePrescription(state: AppState, session: ScheduledSession) {
  const enrollment = state.enrollments.find(
    (e) => e.id === session.enrollmentId,
  );
  const plan=[...plans,...(state.personalPlans??[])].find(p=>p.id===enrollment?.planId);
  return plan?normalizeExplPlanDistances(plan).sessions.find(t=>t.id===session.templateId):undefined;
}
/** Scheduled substitution provenance is supplied only when planning applies a reviewed source alternative. */
export function effectivePrescription(
  state: AppState,
  session: ScheduledSession,
) {
  const ref = session.substitutionSource;
  if (!ref) return sourcePrescription(state, session);
  const plan = [...plans, ...(state.personalPlans ?? [])].find(
    (p) => p.id === ref.planId,
  );
  if (
    !plan ||
    plan.mode !== "embedded" ||
    plan.progression === "skills" ||
    plan.multiSport
  )
    return undefined;
  return normalizeExplPlanDistances(plan).sessions.find(
    (t) => t.id === ref.templateId && (t.sport ?? plan.sport) === session.sport,
  );
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 300): v is string =>
  typeof v === "string" && v.length <= max;
const id = (v: unknown): v is string => text(v, 500) && !!v.trim();
const number = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const optional = (v: unknown, fn: (x: unknown) => boolean) =>
  v === undefined || fn(v);
const array = (
  v: unknown,
  max: number,
  fn: (x: unknown) => boolean,
): v is unknown[] => Array.isArray(v) && v.length <= max && v.every(fn);
export function validateWorkoutDetail(v: unknown): v is WorkoutDetail {
  return (
    object(v) &&
    optional(v.elevationM, (x) => number(x, 0, 30000)) &&
    [
      "environment",
      "route",
      "trainer",
      "equipment",
      "conditions",
      "stroke",
    ].every((key) => optional(v[key], (x) => text(x))) &&
    optional(v.poolLengthM, (x) => number(x, 1, 1000)) &&
    optional(v.continuousSwimDistanceM, (x) => number(x, 1, 100000)) &&
    optional(v.splits, (x) =>
      array(
        x,
        1000,
        (split) =>
          object(split) &&
          number(split.durationSec, 0.01, 604800) &&
          optional(split.distanceM, (d) => number(d, 0.01, 1000000)),
      ),
    ) &&
    optional(v.power, (x) =>
      array(
        x,
        1000,
        (p) =>
          object(p) &&
          number(p.durationSec, 1, 604800) &&
          number(p.watts, 1, 4000),
      ),
    )
  );
}
export function validateInsights(v: unknown): v is InsightsState {
  if (
    !object(v) ||
    !array(
      v.matches,
      100000,
      (m) =>
        object(m) &&
        id(m.sessionId) &&
        id(m.workoutId) &&
        typeof m.outcome === "string" &&
        ["full", "partial", "substitution"].includes(m.outcome) &&
        (m.origin === undefined || m.origin === "automatic" && m.outcome === "full"),
    ) ||
    !array(v.excludedWorkoutIds, 100000, id) ||
    !optional(v.autoMatchDismissedWorkoutIds, x => array(x,100000,id) && new Set(x as string[]).size === (x as string[]).length) ||
    !optional(v.autoMatchBlockedPairs, x => array(x,100000,p=>object(p)&&id(p.sessionId)&&id(p.workoutId)) &&
      new Set((x as {sessionId:string;workoutId:string}[]).map(p=>JSON.stringify([p.sessionId,p.workoutId]))).size===(x as unknown[]).length) ||
    !optional(v.runningCalibration,validateRunningCalibration) ||
    !object(v.perWorkout) ||
    Object.keys(v.perWorkout).length > 100000 ||
    !Object.entries(v.perWorkout).every(
      ([key, value]) => id(key) && validateWorkoutDetail(value),
    ) ||
    !array(
      v.ftpHistory,
      10000,
      (f) =>
        object(f) &&
        id(f.id) &&
        text(f.date, 10) &&
        civilDay(f.date) !== null &&
        number(f.watts, 1, 2000) &&
        id(f.trainer) &&
        text(f.trainer) &&
        id(f.method) &&
        text(f.method),
    )
  )
    return false;
  const matches = v.matches as unknown as SessionMatch[];
  return (
    new Set(matches.map((m) => m.workoutId)).size === matches.length &&
    new Set(matches.map((m) => m.sessionId)).size === matches.length &&
    new Set(v.excludedWorkoutIds).size === v.excludedWorkoutIds.length &&
    new Set((v.ftpHistory as unknown as FtpEntry[]).map((f) => f.id)).size ===
      v.ftpHistory.length
  );
}
export function includedWorkouts(
  workouts: Workout[],
  insights?: InsightsState,
): Workout[] {
  const excluded = new Set(insights?.excludedWorkoutIds ?? []);
  const seen = new Set<string>();
  return workouts.filter((w) => {
    if (excluded.has(w.id) || seen.has(w.id)) return false;
    seen.add(w.id);
    return true;
  });
}
export function matchWorkout(
  insights: InsightsState,
  session: ScheduledSession,
  workout: Workout,
  outcome: SessionMatch["outcome"],
): InsightsState {
  if (
    insights.matches.some(
      (m) => m.sessionId === session.id || m.workoutId === workout.id,
    )
  )
    throw new Error(
      "Unlink the existing match before linking another activity or session.",
    );
  if (session.sport !== workout.sport && outcome !== "substitution")
    throw new Error("Choose substitution for a different sport.");
  if (insights.excludedWorkoutIds.includes(workout.id))
    throw new Error("Include this activity in analysis before matching it.");
  return {
    ...insights,
    matches: [
      ...insights.matches,
      { sessionId: session.id, workoutId: workout.id, outcome },
    ],
  };
}
/** Manual unlink must also suppress future automatic matching for this recording. */
export function unlinkWorkout(insights:InsightsState,sessionId:string):InsightsState{
  const match=insights.matches.find(m=>m.sessionId===sessionId);
  if(!match)return insights;
  return {...insights,matches:insights.matches.filter(m=>m.sessionId!==sessionId),
    autoMatchDismissedWorkoutIds:[...new Set([...(insights.autoMatchDismissedWorkoutIds??[]),match.workoutId])].slice(-100000)};
}
export function matchSuggestions(
  workout: Workout,
  schedule: ScheduledSession[],
  insights: InsightsState,
): ScheduledSession[] {
  if (
    insights.matches.some((m) => m.workoutId === workout.id) ||
    insights.excludedWorkoutIds.includes(workout.id)
  )
    return [];
  const day = civilDay(workout.date);
  if (day === null) return [];
  return schedule
    .filter(
      (s) =>
        s.sport === workout.sport &&
        s.status !== "skipped" &&
        !insights.matches.some((m) => m.sessionId === s.id) &&
        civilDay(s.date) !== null &&
        Math.abs(civilDay(s.date)! - day) <= 2 * 86400000,
    )
    .sort(
      (a, b) =>
        Math.abs(civilDay(a.date)! - day) - Math.abs(civilDay(b.date)! - day) ||
        a.id.localeCompare(b.id),
    );
}
/** Heuristic candidates only; no automatic merging or deletion. */
export function duplicateCandidates(workouts: Workout[]): [Workout, Workout][] {
  const days = new Map<string, Workout[]>();
  for (const w of workouts) {
    const key = `${w.sport}:${w.date}`;
    days.set(key, [...(days.get(key) ?? []), w]);
  }
  const result: [Workout, Workout][] = [];
  for (const group of days.values())
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i],
          b = group[j];
        if (a.id === b.id) continue;
        if (
          Math.abs(a.durationMin - b.durationMin) >
          Math.max(2, Math.min(a.durationMin, b.durationMin) * 0.05)
        )
          continue;
        if (
          a.distanceKm != null &&
          b.distanceKm != null &&
          Math.abs(a.distanceKm - b.distanceKm) >
            Math.max(0.1, Math.min(a.distanceKm, b.distanceKm) * 0.03)
        )
          continue;
        if (
          a.startDate &&
          b.startDate &&
          Math.abs(Date.parse(a.startDate) - Date.parse(b.startDate)) >
            5 * 60000
        )
          continue;
        result.push([a, b]);
      }
  return result;
}
