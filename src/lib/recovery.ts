import type { AppState, RecoveryMetric, Workout } from "../types";
import { civilDay, dateString } from "./planner";

export type RecoveryMetricKey = "sleep" | "restingHeartRate" | "hrv";
export interface RecoveryPoint {
  date: string;
  value: number;
}
const DAY = 86_400_000;
const MANUAL = "Manual check-in";
const importedSource = (name: string) => `Apple Health · ${name}`;

/** Reimports replace supplied aggregates, preserving other metric fields when
 * an export contains only one type. Do not add snapshot totals together. */
export function mergeRecoveryMetrics(
  existing: RecoveryMetric[],
  incoming: RecoveryMetric[],
): RecoveryMetric[] {
  const entries = new Map(existing.map((m) => [`${m.date}\0${m.source}`, m]));
  for (const m of incoming) {
    const key = `${m.date}\0${m.source}`;
    entries.set(key, { ...entries.get(key), ...m });
  }
  return [...entries.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source),
  );
}

function observations(state: AppState, key: RecoveryMetricKey) {
  const manualField =
    key === "sleep"
      ? "sleepHours"
      : key === "hrv"
        ? "hrvMs"
        : "restingHeartRate";
  const points: (RecoveryPoint & { source: string })[] = state.checkIns.flatMap(
    (c) => {
      const value = c[manualField];
      return value === undefined
        ? []
        : [{ date: c.date, value, source: MANUAL }];
    },
  );
  if (key === "restingHeartRate") {
    for (const m of state.dailyMetrics)
      points.push({
        date: m.date,
        value: m.restingHeartRate,
        source: importedSource(m.source),
      });
  } else {
    for (const m of state.recoveryMetrics ?? []) {
      const value =
        key === "sleep"
          ? m.sleepMinutes === undefined
            ? undefined
            : m.sleepMinutes / 60
          : m.hrvMs;
      if (value !== undefined)
        points.push({ date: m.date, value, source: importedSource(m.source) });
    }
  }
  return points.filter(
    (p) => Number.isFinite(p.value) && civilDay(p.date) !== null,
  );
}
export function recoverySources(
  state: AppState,
  key: RecoveryMetricKey,
): string[] {
  return [...new Set(observations(state, key).map((p) => p.source))].sort();
}
/** Each series belongs to exactly one metric type and one source. Missing days
 * have no point; repeated date/source observations use the most recent entry. */
export function recoverySeries(
  state: AppState,
  key: RecoveryMetricKey,
  source: string,
): RecoveryPoint[] {
  const dates = new Map<string, RecoveryPoint>();
  for (const p of observations(state, key))
    if (p.source === source)
      dates.set(p.date, { date: p.date, value: p.value });
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}
/** Display convention, not a readiness threshold: compare the latest observed
 * value with the previous 28 calendar days, only after seven distinct days. */
export function compareRecovery(
  points: RecoveryPoint[],
  asOf: string,
): {
  latest?: RecoveryPoint;
  baseline?: number;
  baselineDays: number;
  difference?: number;
} {
  const cutoff = civilDay(asOf);
  if (cutoff === null) return { baselineDays: 0 };
  const unique = new Map(
    points
      .filter(
        (p) =>
          Number.isFinite(p.value) &&
          civilDay(p.date) !== null &&
          p.date <= asOf,
      )
      .map((p) => [p.date, p]),
  );
  const sorted = [...unique.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const latest = sorted.at(-1);
  if (!latest) return { baselineDays: 0 };
  const first = dateString(civilDay(latest.date)! - 28 * DAY);
  const values = sorted
    .filter((p) => p.date >= first && p.date < latest.date)
    .map((p) => p.value)
    .sort((a, b) => a - b);
  if (values.length < 7) return { latest, baselineDays: values.length };
  const middle = Math.floor(values.length / 2);
  const baseline =
    values.length % 2
      ? values[middle]
      : (values[middle - 1] + values[middle]) / 2;
  return {
    latest,
    baseline,
    baselineDays: values.length,
    difference: latest.value - baseline,
  };
}
/** Session-RPE × actual recorded minutes, in arbitrary units. Never estimate
 * missing RPE, and never count scheduled or marked-done calendar sessions. */
export function trainingLoad(
  workouts: Workout[],
  start: string,
  end: string,
  source = "all",
) {
  const selected = workouts.filter(
    (w) =>
      w.date >= start &&
      w.date <= end &&
      (source === "all" || w.sourceName === source),
  );
  const rated = selected.filter(
    (w) => w.rpe !== undefined && Number.isFinite(w.rpe),
  );
  return {
    minutes: selected.reduce((total, w) => total + w.durationMin, 0),
    load: rated.reduce((total, w) => total + w.durationMin * w.rpe!, 0),
    ratedCount: rated.length,
    totalCount: selected.length,
    activeDays: new Set(selected.map((w) => w.date)).size,
  };
}
