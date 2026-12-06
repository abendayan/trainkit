import { workoutMetricDefinitions, workoutMetricKeys } from "../../../server/workout-metrics.js";
import type { Sport, Workout } from "../../types";
import { includedWorkouts } from "./model";
import type { InsightsState, IntervalSplit, WorkoutDetail } from "./model";

export function splitConsistency(splits: IntervalSplit[] = []): {
  count: number;
  distanceM: number;
  meanSec: number;
  variationPct: number;
}[] {
  const groups = new Map<number, number[]>();
  for (const split of splits) {
    if (split.distanceM == null) continue;
    groups.set(split.distanceM, [
      ...(groups.get(split.distanceM) ?? []),
      split.durationSec,
    ]);
  }
  return [...groups.entries()]
    .filter(([, times]) => times.length >= 2)
    .map(([distanceM, times]) => {
      const meanSec = times.reduce((a, b) => a + b, 0) / times.length;
      const variance =
        times.reduce((n, t) => n + (t - meanSec) ** 2, 0) / times.length;
      return {
        count: times.length,
        distanceM,
        meanSec,
        variationPct: (Math.sqrt(variance) / meanSec) * 100,
      };
    });
}

/** Base activity totals can be edited after enrichment; retain the data but withhold inconsistent summaries. */
export function workoutSplitConsistency(
  workout: Workout,
  detail?: WorkoutDetail,
) {
  const splits = detail?.splits ?? [];
  const seconds = splits.reduce((n, s) => n + s.durationSec, 0);
  const metres = splits.reduce((n, s) => n + (s.distanceM ?? 0), 0);
  if (
    seconds > workout.durationMin * 60 + 1 ||
    (workout.distanceKm != null && metres > workout.distanceKm * 1000 + 1)
  )
    return [];
  return splitConsistency(splits);
}
export interface RunComparison {
  context: string;
  workouts: Workout[];
}
const normalize = (s?: string) => s?.trim().toLowerCase() ?? "";
/** Exact recorded context + distance + intention + rounded pace; missing context is not evidence of comparability. */
export function comparableRuns(
  workouts: Workout[],
  insights: InsightsState,
): RunComparison[] {
  const groups = new Map<string, RunComparison>();
  for (const w of includedWorkouts(workouts, insights)) {
    const d = insights.perWorkout[w.id];
    if (
      w.sport !== "run" ||
      !w.distanceKm ||
      !w.avgHeartRate ||
      !w.sourceName.trim() ||
      w.intent === "unspecified" ||
      !d?.route?.trim() ||
      !d.environment?.trim() ||
      !d.conditions?.trim() ||
      !d.equipment?.trim()
    )
      continue;
    // Pace is rounded to 0.1 min/km, so comparable work stays close to the same recorded pace.
    const pace = (w.durationMin / w.distanceKm).toFixed(1);
    const elevationM = d.elevationM ?? w.elevationM;
    const key = JSON.stringify([
      w.distanceKm,
      normalize(w.sourceName),
      w.intent,
      pace,
      normalize(d.route),
      normalize(d.environment),
      normalize(d.conditions),
      normalize(d.equipment),
      elevationM ?? null,
    ]);
    const group = groups.get(key) ?? {
      context: `${w.sourceName} · ${d.route} · ${d.environment} · ${d.conditions} · ${d.equipment} · ${w.distanceKm} km · ${w.intent} · ≈${pace} min/km · elevation ${elevationM == null ? "missing" : `${elevationM} m`}`,
      workouts: [],
    };
    group.workouts.push(w);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((g) => g.workouts.length >= 2)
    .map((g) => ({
      ...g,
      workouts: g.workouts.sort((a, b) => a.date.localeCompare(b.date)),
    }));
}
export function sportSummary(
  workouts: Workout[],
  insights: InsightsState,
  sport: Sport,
) {
  const selected = includedWorkouts(workouts, insights).filter(
    (w) => w.sport === sport,
  );
  const elevation = selected
    .map((w) => insights.perWorkout[w.id]?.elevationM ?? w.elevationM)
    .filter((v): v is number => v != null);
  return {
    workouts: selected,
    sessions: selected.length,
    minutes: selected.reduce((n, w) => n + w.durationMin, 0),
    distanceKm: selected.some((w) => w.distanceKm != null)
      ? selected.reduce((n, w) => n + (w.distanceKm ?? 0), 0)
      : undefined,
    distanceSamples: selected.filter((w) => w.distanceKm != null).length,
    elevationM: elevation.length
      ? elevation.reduce((a, b) => a + b, 0)
      : undefined,
    elevationSamples: elevation.length,
  };
}
export function measuredPowerRecords(
  workouts: Workout[],
  insights: InsightsState,
  trainer: string,
) {
  const records = new Map<
    number,
    { durationSec: number; watts: number; date: string; workoutId: string }
  >();
  if (!trainer.trim()) return [];
  for (const w of includedWorkouts(workouts, insights)) {
    const d = insights.perWorkout[w.id];
    if (w.sport !== "bike" || normalize(d?.trainer) !== normalize(trainer))
      continue;
    for (const p of d?.power ?? []) {
      if (p.durationSec > w.durationMin * 60) continue;
      if (
        !records.has(p.durationSec) ||
        records.get(p.durationSec)!.watts < p.watts
      )
        records.set(p.durationSec, { ...p, date: w.date, workoutId: w.id });
    }
  }
  return [...records.values()].sort((a, b) => a.durationSec - b.durationSec);
}
export function detailError(
  detail: WorkoutDetail,
  workout: Workout,
): string | null {
  if (
    detail.continuousSwimDistanceM != null &&
    workout.distanceKm != null &&
    detail.continuousSwimDistanceM > workout.distanceKm * 1000
  )
    return "Continuous swim distance cannot exceed the recorded total distance.";
  if (detail.power?.some((p) => p.durationSec > workout.durationMin * 60))
    return "A power recording cannot be longer than the activity.";
  if (
    detail.splits &&
    detail.splits.reduce((n, s) => n + s.durationSec, 0) >
      workout.durationMin * 60 + 1
  )
    return "Recorded intervals cannot exceed total activity time.";
  if (
    detail.splits &&
    workout.distanceKm != null &&
    detail.splits.reduce((n, s) => n + (s.distanceM ?? 0), 0) >
      workout.distanceKm * 1000 + 1
  )
    return "Recorded interval distances cannot exceed total activity distance.";
  return null;
}

/** Context overrides stay explicit; all other values come from the recording. */
export function workoutMetricValues(workout: Workout, detail?: WorkoutDetail) {
  return {
    ...workout,
    ...(detail?.elevationM !== undefined ? { elevationM: detail.elevationM } : {}),
    ...(detail?.poolLengthM !== undefined ? { poolLengthM: detail.poolLengthM } : {}),
  };
}

/** Analyse every available measurement. Missing samples never become zeros. */
export function workoutMeasurementAnalysis(workouts: Workout[], insights: InsightsState, sport: Sport, source?: string) {
  const selected = includedWorkouts(workouts, insights).filter(workout => workout.sport === sport && (!source || workout.sourceName === source));
  const rows = selected.map(workout => ({ workout, values: workoutMetricValues(workout, insights.perWorkout[workout.id]) }));
  return workoutMetricKeys.filter(key => workoutMetricDefinitions[key].sports.includes(sport)).map(key => {
    const definition = workoutMetricDefinitions[key];
    let count = 0, sum = 0, weighted = 0, minutes = 0, min = Infinity, max = -Infinity;
    for (const { workout, values } of rows) {
      const value = values[key];
      if (value === undefined || !Number.isFinite(value) || value < definition.min || value > definition.max) continue;
      count++; sum += value; weighted += value * workout.durationMin; minutes += workout.durationMin;
      min = Math.min(min, value); max = Math.max(max, value);
    }
    return {
      key, ...definition, label: workoutMetricLabel(key, sport), count, total: selected.length,
      value: !count ? undefined : definition.aggregate === "sum" ? sum : definition.aggregate === "min" ? min : definition.aggregate === "max" ? max : definition.aggregate === "range" ? undefined : weighted / minutes,
      min: count ? min : undefined, max: count ? max : undefined,
    };
  });
}

export function workoutMetricLabel(key: keyof typeof workoutMetricDefinitions, sport: Sport) {
  return key === "avgCadence" && sport === "run" ? "Step rate from totals (estimate)" : workoutMetricDefinitions[key].label;
}
