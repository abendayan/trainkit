import { validateCoachingJournal } from "../coaching/journal";
import { validCoachingLocal } from "../../server/coaching-state.js";
import { validateWorkoutFeedback } from "../coaching/feedback";
import { validateSegmentReview } from "../coaching/segmentation";
import { validWorkoutTrack, checkTrackBudget, validCloudTrackPointer, compactCloudTracks } from "../coaching/tracks";
import { validatePrescription } from "../coaching/prescriptions";
import { validWorkoutMetrics } from "../../server/workout-metrics.js";
import { get, set } from "idb-keyval";
import type { AppState, Workout } from "../types";
import { validatePlanning } from "../features/planning/model";
import { validateInsights } from "../features/insights/model";
import { validateConnections } from "../features/connections/model";
import { validateAthlete } from "../features/athlete/model";
import { accountStorageKey } from "./accountScope";

const KEY = "trainkit-state-v1";
export function initialState(): AppState {
  return {
    version: 1,
    profile: {
      name: "",
      weeklyBudgetMin: 300,
      daysAvailable: [1, 2, 3, 4, 5, 6, 0],
      weekStartsOn: 1,
    },
    enrollments: [],
    overrides: {},
    workouts: [],
    dailyMetrics: [],
    checkIns: [],
  };
}
const obj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 1000): v is string =>
  typeof v === "string" && v.length <= max;
const finite = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const optional = (v: unknown, fn: (v: unknown) => boolean) =>
  v === undefined || fn(v);
const day = (v: unknown) => {
  if (!str(v, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const timestamp = (v: unknown) =>
  str(v, 50) &&
  /^\d{4}-\d\d-\d\dT/.test(v) &&
  day(v.slice(0, 10)) &&
  Number.isFinite(Date.parse(v));
const list = (v: unknown, max: number, fn: (v: unknown) => boolean) =>
  Array.isArray(v) && v.length <= max && v.every(fn);
const days = (v: unknown) =>
  list(v, 7, (x) => finite(x, 0, 6) && Number.isInteger(x)) &&
  new Set(v as number[]).size === (v as number[]).length;
const safeUrl = (v: unknown) =>
  str(v, 2000) &&
  (v === "" ||
    (/^https:\/\//i.test(v) &&
      (() => {
        try {
          return new URL(v).protocol === "https:";
        } catch {
          return false;
        }
      })()));
const integer = (v: unknown, min: number, max: number) =>
  finite(v, min, max) && Number.isInteger(v);
const workout = (v: unknown): v is Workout =>
  obj(v) &&
  str(v.id, 200) &&
  !!v.id &&
  typeof v.sport === "string" &&
  ["run", "bike", "swim"].includes(v.sport) &&
  day(v.date) &&
  optional(v.startDate, timestamp) &&
  finite(v.durationMin, 0.001, 10080) &&
  optional(v.distanceKm, (x) => finite(x, 0.000001, 10000)) &&
  optional(v.avgHeartRate, (x) => finite(x, 1, 300)) &&
  validWorkoutMetrics({ ...v, avgHeartRate: undefined }, v.sport) &&
  optional(v.rpe, (x) => finite(x, 0, 10)) &&
  typeof v.intent === "string" &&
  ["easy", "moderate", "hard", "unspecified"].includes(v.intent) &&
  typeof v.source === "string" &&
  ["manual", "apple-health", "demo", "file"].includes(v.source) &&
  str(v.sourceName, 300) &&
  optional(v.notes, (x) => str(x, 10000)) &&
  optional(v.benchmark, (x) => str(x, 300)) &&
  optional(v.track, validWorkoutTrack) &&
  optional(v.cloudTrack, validCloudTrackPointer) &&
  optional(v.nativeDetailsDisabled, (x) => typeof x === "boolean") &&
  optional(v.segmentReview, validateSegmentReview) &&
  optional(v.feedback, validateWorkoutFeedback);
export function validateTrainingState(v: unknown): v is AppState {
  if (
    !obj(v) ||
    !optional(v.planning, validatePlanning) ||
    !optional(v.insights, validateInsights) ||
    !optional(v.connections, validateConnections) ||
    !optional(v.athlete, validateAthlete) ||
    !optional(v.coaching, validateCoachingJournal) ||
    !optional(v.coachingSync, validCoachingLocal)
  )
    return false;
  if (
    !obj(v) ||
    v.version !== 1 ||
    !obj(v.profile) ||
    !str(v.profile.name, 300) ||
    !finite(v.profile.weeklyBudgetMin, 0, 10080) ||
    !days(v.profile.daysAvailable) ||
    !optional(v.profile.weekStartsOn, (x) => x === 0 || x === 1)
  )
    return false;
  if (
    !list(v.workouts, 100000, workout) ||
    !checkTrackBudget(v.workouts as Workout[]) ||
    !list(
      v.dailyMetrics,
      200000,
      (m) =>
        obj(m) &&
        day(m.date) &&
        finite(m.restingHeartRate, 1, 300) &&
        str(m.source, 300),
    ) ||
    !list(
      v.checkIns,
      10000,
      (c) =>
        obj(c) &&
        day(c.date) &&
        finite(c.fatigue, 1, 5) &&
        finite(c.stress, 1, 5) &&
        finite(c.soreness, 1, 5) &&
        optional(c.sleepHours, (x) => finite(x, 0, 24)) &&
        optional(c.sleepQuality, (x) => integer(x, 1, 5)) &&
        optional(c.mood, (x) => integer(x, 1, 5)) &&
        optional(c.motivation, (x) => integer(x, 1, 5)) &&
        optional(c.pain, (x) => finite(x, 0, 10)) &&
        optional(c.painLocation, (x) => str(x, 300)) &&
        optional(c.illness, (x) => typeof x === "boolean") &&
        optional(c.restingHeartRate, (x) => finite(x, 1, 300)) &&
        optional(c.hrvMs, (x) => finite(x, 1, 1000)) &&
        optional(c.notes, (x) => str(x, 10000)),
    )
  )
    return false;
  if (
    !optional(v.recoveryMetrics, (entries) =>
      list(
        entries,
        200000,
        (m) =>
          obj(m) &&
          day(m.date) &&
          str(m.source, 300) &&
          !!m.source &&
          optional(m.sleepMinutes, (x) => finite(x, 0, 1440)) &&
          optional(m.hrvMs, (x) => finite(x, 0, 1000) && x !== 0) &&
          (m.sleepMinutes !== undefined || m.hrvMs !== undefined),
      ),
    )
  )
    return false;
  if (
    new Set((v.workouts as Workout[]).map((w) => w.id)).size !==
    (v.workouts as Workout[]).length
  )
    return false;
  if (
    !list(
      v.enrollments,
      1000,
      (e) =>
        obj(e) &&
        str(e.id, 200) &&
        !!e.id &&
        str(e.planId, 200) &&
        !!e.planId &&
        day(e.startDate) &&
        days(e.trainingDays) &&
        timestamp(e.createdAt) &&
        optional(e.continueFrom, (x) => obj(x) && str(x.templateId, 200) && !!x.templateId && day(x.date)),
    )
  )
    return false;
  if (
    !obj(v.overrides) ||
    Object.keys(v.overrides).length > 100000 ||
    !Object.entries(v.overrides).every(
      ([key, o]) =>
        key.length <= 500 &&
        obj(o) &&
        optional(o.date, day) &&
        optional(
          o.status,
          (x) =>
            typeof x === "string" && ["planned", "done", "skipped"].includes(x),
        ) &&
        optional(o.durationMin, (x) => finite(x, 0.001, 10080)),
    )
  )
    return false;
  if (
    !optional(v.personalPlans, (plans) => {
      const planIds = new Set<string>();
      return list(plans, 100, (p) => {
        if (
          !obj(p) ||
          !str(p.id, 200) ||
          !/^personal-.+/.test(p.id) ||
          planIds.has(p.id) ||
          typeof p.sport !== "string" ||
          !["run", "bike", "swim"].includes(p.sport) ||
          !str(p.title, 300) ||
          !p.title ||
          !str(p.provider, 300) ||
          !integer(p.weeks, 1, 104) ||
          !integer(p.sessionsPerWeek, 1, 7) ||
          !str(p.summary, 10000) ||
          !str(p.prerequisite, 10000) ||
          !safeUrl(p.sourceUrl) ||
          !str(p.sourceNote, 10000) ||
          typeof p.mode !== "string" ||
          !["embedded", "guide"].includes(p.mode) ||
          !optional(p.attribution, (x) => str(x, 10000))
        )
          return false;
        const fixed = p.calendarMode === "fixed";
        if (
          !(p.calendarMode === undefined || fixed) ||
          (fixed
            ? !integer(p.totalDays, 1, 728) ||
              p.weeks !== Math.ceil((p.totalDays as number) / 7)
            : p.totalDays !== undefined)
        )
          return false;
        planIds.add(p.id);
        const offsets = new Set<number>();
        const ids = new Set<string>(),
          sequences = new Map<number, Set<number>>();
        if (
          !list(p.sessions, 728, (session) => {
            if (
              !obj(session) ||
              !str(session.id, 200) ||
              !session.id ||
              ids.has(session.id) ||
              !integer(session.week, 1, p.weeks as number) ||
              !integer(session.sequence, 1, p.sessionsPerWeek as number) ||
              !str(session.title, 300) ||
              !session.title ||
              !optional(session.durationMin, (x) => finite(x, 0.001, 10080)) ||
              !optional(session.distanceKm, (x) =>
                finite(x, 0.000001, 10000),
              ) ||
              !str(session.detail, 10000) ||
              !safeUrl(session.sourceUrl) ||
              !optional(session.prescription, p => validatePrescription(p, { distanceKm: session.distanceKm as number | undefined, durationMin: session.durationMin as number | undefined }))
            )
              return false;
            if (fixed) {
              if (!integer(session.dayOffset, 0, 6)) return false;
              const index =
                ((session.week as number) - 1) * 7 +
                (session.dayOffset as number);
              if (index >= (p.totalDays as number) || offsets.has(index))
                return false;
              offsets.add(index);
            } else if (session.dayOffset !== undefined) return false;
            ids.add(session.id);
            const week = session.week as number,
              sequence = session.sequence as number;
            const set = sequences.get(week) ?? new Set<number>();
            if (set.has(sequence)) return false;
            set.add(sequence);
            sequences.set(week, set);
            return true;
          }) ||
          (p.sessions as unknown[]).length === 0
        )
          return false;
        return [...sequences.values()].every(
          (set) =>
            set.size <= (p.sessionsPerWeek as number) &&
            [...set].every((n) => n <= set.size),
        );
      });
    })
  )
    return false;
  return optional(
    v.lastImport,
    (i) =>
      obj(i) &&
      timestamp(i.importedAt) &&
      finite(i.workouts, 0, 100000) &&
      Number.isInteger(i.workouts) &&
      list(i.warnings, 1000, (w) => str(w, 1000)),
  );
}
export function parseBackup(text: string): AppState {
  if (text.length > 50 * 1024 * 1024) throw new Error("Backup is too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Backup is not valid JSON.");
  }
  if (!validateTrainingState(data))
    throw new Error("Backup has an unsupported version or invalid data.");
  return withoutCoachingSync(data);
}
/** Portable backups cannot grant device-specific cloud consent. */
export function withoutCoachingSync(state:AppState):AppState {
  const {coachingSync: _local,...portable}=state;
  return portable;
}
export async function loadState(): Promise<AppState> {
  const storageKey = accountStorageKey(KEY);
  const value: unknown = await get(storageKey);
  if (value === undefined) return initialState();
  if (!validateTrainingState(value))
    throw new Error("Saved data is invalid. Restore a backup to continue.");
  return value;
}
export async function saveState(state: AppState): Promise<void> {
  return createStateSaver()(state);
}
/** Bind before queuing work so an account change cannot redirect later writes. */
export function createStateSaver(): (state: AppState) => Promise<void> {
  const storageKey = accountStorageKey(KEY);
  return async (state) => {
    const compact=compactCloudTracks(state);
    if (!validateTrainingState(compact)) throw new Error("Cannot save invalid training data.");
    await set(storageKey, compact);
  };
}
export function mergeWorkouts(
  existing: Workout[],
  incoming: Workout[],
): Workout[] {
  const merged = new Map(existing.map((w) => [w.id, w]));
  for (const workout of incoming) {
    const old = merged.get(workout.id);
    merged.set(workout.id, old ? {
      ...old, ...workout,
      intent: old.intent === "unspecified" ? workout.intent : old.intent,
      rpe: old.rpe ?? workout.rpe,
      notes: old.notes ?? workout.notes,
      benchmark: old.benchmark ?? workout.benchmark,
    } : workout);
  }
  return [...merged.values()];
}
