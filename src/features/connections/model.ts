import type {
  AppState,
  DailyMetric,
  HealthImport,
  RecoveryMetric,
  Workout,
} from "../../types";
import { mergeWorkouts } from "../../lib/storage";
import { mergeRecoveryMetrics } from "../../lib/recovery";

export interface ConnectionsState {
  healthEnabled: boolean;
  healthStatus: "idle" | "ready" | "empty" | "error";
  lastHealthRefresh?: string;
  healthMessage?: string;
  healthCloudPaused?: boolean;
  healthCloud?: {
    workoutIds: string[];
    dailyKeys: string[];
    recoveryKeys: string[];
    lastSyncedAt?: string;
  };
}
export const defaultConnections = (): ConnectionsState => ({
  healthEnabled: false,
  healthStatus: "idle",
});
export function validateConnections(value: unknown): value is ConnectionsState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.healthEnabled === "boolean" &&
    ["idle", "ready", "empty", "error"].includes(String(v.healthStatus)) &&
    (v.lastHealthRefresh === undefined ||
      (typeof v.lastHealthRefresh === "string" &&
        v.lastHealthRefresh.length <= 50 &&
        Number.isFinite(Date.parse(v.lastHealthRefresh)))) &&
    (v.healthMessage === undefined ||
      (typeof v.healthMessage === "string" && v.healthMessage.length <= 1000)) &&
    (v.healthCloudPaused === undefined || typeof v.healthCloudPaused === "boolean") &&
    (v.healthCloud === undefined || validCloudOwnership(v.healthCloud))
  );
}
function validCloudOwnership(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return ["workoutIds", "dailyKeys", "recoveryKeys"].every(key =>
    Array.isArray(v[key]) && v[key].length <= 100000 && v[key].every((id: unknown) => typeof id === "string" && id.length <= 400),
  ) && (v.lastSyncedAt === undefined || (typeof v.lastSyncedAt === "string" && v.lastSyncedAt.length <= 50 && Number.isFinite(Date.parse(v.lastSyncedAt))));
}
export interface NativeSample {
  id: string;
  type: "workout" | "sleep" | "restingHeartRate" | "hrv";
  sourceName: string;
  sourceBundle: string;
  start: string;
  end: string;
  day: string;
  sport?: "run" | "bike" | "swim";
  value?: number;
  durationMin?: number;
  distanceKm?: number;
  avgHeartRate?: number;
  avgPowerWatts?: number;
  elevationM?: number;
  swimStrokeCount?: number;
  poolLengthM?: number;
}
export interface NativeHealthResult {
  samples: NativeSample[];
  queriedAt: string;
  warnings?: string[];
}
const dayPattern = /^\d{4}-\d\d-\d\d$/;
const positive = (n: unknown, max: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 && n <= max;
/** Match the cloud contract while keeping historical records without statistics valid. */
export function validNativeWorkoutMeasurements(s: NativeSample): boolean {
  if (s.type !== "workout") return [s.avgHeartRate, s.avgPowerWatts, s.elevationM, s.swimStrokeCount, s.poolLengthM].every(value => value === undefined);
  return (s.avgHeartRate === undefined || (positive(s.avgHeartRate, 250) && s.avgHeartRate >= 20)) &&
    (s.avgPowerWatts === undefined || (s.sport !== "swim" && positive(s.avgPowerWatts, 3000))) &&
    (s.elevationM === undefined || (s.sport !== "swim" && typeof s.elevationM === "number" && Number.isFinite(s.elevationM) && s.elevationM >= 0 && s.elevationM <= 100000)) &&
    (s.swimStrokeCount === undefined || (s.sport === "swim" && positive(s.swimStrokeCount, 1000000) && Number.isSafeInteger(s.swimStrokeCount))) &&
    (s.poolLengthM === undefined || (s.sport === "swim" && positive(s.poolLengthM, 1000)));
}
/** Samples use HealthKit UUIDs, source bundle IDs, and device-local civil dates.
 * Overlapping sleep stages are unioned within a source, never across devices. */
export function normalizeNativeHealth(
  result: NativeHealthResult,
): HealthImport {
  if (
    !result ||
    !Array.isArray(result.samples) ||
    result.samples.length > 500000 ||
    typeof result.queriedAt !== "string" ||
    result.queriedAt.length > 50 ||
    !Number.isFinite(Date.parse(result.queriedAt))
  )
    throw new Error("Invalid native health response.");
  const seen = new Set<string>();
  const workouts: Workout[] = [];
  const groups = new Map<
    string,
    {
      date: string;
      source: string;
      rhr: number[];
      hrv: number[];
      sleepMinutes?: number;
    }
  >();
  const sleepSources = new Map<
    string,
    { start: number; end: number; day: string }[]
  >();
  const groupFor = (day: string, source: string) => {
    const key = `${day}\0${source}`;
    const group = groups.get(key) ?? { date: day, source, rhr: [], hrv: [] };
    groups.set(key, group);
    return group;
  };
  for (const s of result.samples) {
    if (
      !s ||
      typeof s.id !== "string" ||
      !s.id ||
      s.id.length > 100 ||
      seen.has(s.id) ||
      typeof s.sourceName !== "string" ||
      s.sourceName.length > 150 ||
      typeof s.sourceBundle !== "string" ||
      s.sourceBundle.length > 140 ||
      !dayPattern.test(s.day) ||
      !Number.isFinite(Date.parse(`${s.day}T00:00:00Z`)) ||
      new Date(`${s.day}T00:00:00Z`).toISOString().slice(0, 10) !== s.day ||
      !Number.isFinite(Date.parse(s.start)) ||
      !Number.isFinite(Date.parse(s.end)) ||
      !validNativeWorkoutMeasurements(s)
    )
      continue;
    seen.add(s.id);
    const source = `${s.sourceName} (${s.sourceBundle})`;
    if (s.type === "workout") {
      if (
        !s.sport ||
        !["run", "bike", "swim"].includes(s.sport) ||
        !positive(s.durationMin, 10080)
      )
        continue;
      workouts.push({
        id: `healthkit-${s.id}`,
        sport: s.sport,
        date: s.day,
        startDate: s.start,
        durationMin: s.durationMin,
        ...(positive(s.distanceKm, 10000) ? { distanceKm: s.distanceKm } : {}),
        ...(s.avgHeartRate !== undefined ? { avgHeartRate: s.avgHeartRate } : {}),
        ...(s.avgPowerWatts !== undefined ? { avgPowerWatts: s.avgPowerWatts } : {}),
        ...(s.elevationM !== undefined ? { elevationM: s.elevationM } : {}),
        ...(s.swimStrokeCount !== undefined ? { swimStrokeCount: s.swimStrokeCount } : {}),
        ...(s.poolLengthM !== undefined ? { poolLengthM: s.poolLengthM } : {}),
        intent: "unspecified",
        source: "apple-health",
        sourceName: source,
      });
      continue;
    }
    const g = groupFor(s.day, source);
    if (s.type === "restingHeartRate" && positive(s.value, 300))
      g.rhr.push(s.value);
    if (s.type === "hrv" && positive(s.value, 1000)) g.hrv.push(s.value);
    if (s.type === "sleep") {
      const start = Date.parse(s.start),
        end = Date.parse(s.end);
      if (end > start && end - start <= 86400000) {
        const entries = sleepSources.get(source) ?? [];
        entries.push({ start, end, day: s.day });
        sleepSources.set(source, entries);
      }
    }
  }
  for (const [source, intervals] of sleepSources) {
    let session:
      | { start: number; end: number; day: string; minutes: number }
      | undefined;
    const finish = () => {
      if (!session || session.end - session.start > 86400000) return;
      const g = groupFor(session.day, source);
      g.sleepMinutes = (g.sleepMinutes ?? 0) + session.minutes;
    };
    for (const interval of intervals.sort(
      (a, b) => a.start - b.start || a.end - b.end,
    )) {
      if (!session || interval.start - session.end > 90 * 60000) {
        finish();
        session = {
          ...interval,
          minutes: (interval.end - interval.start) / 60000,
        };
      } else if (interval.end > session.end) {
        session.minutes +=
          (interval.end - Math.max(session.end, interval.start)) / 60000;
        session.end = interval.end;
        session.day = interval.day;
      }
    }
    finish();
  }
  const dailyMetrics: DailyMetric[] = [],
    recoveryMetrics: RecoveryMetric[] = [];
  const mean = (values: number[]) =>
    values.reduce((a, b) => a + b, 0) / values.length;
  for (const g of groups.values()) {
    if (g.rhr.length)
      dailyMetrics.push({
        date: g.date,
        source: g.source,
        restingHeartRate: mean(g.rhr),
      });
    const sleepMinutes =
      g.sleepMinutes && g.sleepMinutes <= 1440 ? g.sleepMinutes : undefined;
    if (g.hrv.length || sleepMinutes)
      recoveryMetrics.push({
        date: g.date,
        source: g.source,
        ...(g.hrv.length ? { hrvMs: mean(g.hrv) } : {}),
        ...(sleepMinutes ? { sleepMinutes } : {}),
      });
  }
  return {
    workouts,
    dailyMetrics,
    recoveryMetrics,
    recordCount: seen.size,
    warnings: Array.isArray(result.warnings)
      ? [
          ...new Set(
            result.warnings
              .filter(
                (warning): warning is string => typeof warning === "string",
              )
              .map((warning) => warning.slice(0, 1000)),
          ),
        ].slice(0, 10)
      : [],
  };
}
export function mergeNativeHealth(
  state: AppState,
  result: NativeHealthResult,
): AppState {
  const imported = normalizeNativeHealth(result);
  const previous = new Map(state.workouts.map((w) => [w.id, w]));
  const incoming = imported.workouts.map((w) => {
    const old = previous.get(w.id);
    return old
      ? {
          ...old,
          ...w,
          intent: old.intent,
          ...(old.rpe !== undefined ? { rpe: old.rpe } : {}),
          ...(old.benchmark !== undefined ? { benchmark: old.benchmark } : {}),
          ...(old.notes !== undefined ? { notes: old.notes } : {}),
        }
      : w;
  });
  const updated = new Set(incoming.map((w) => w.id));
  const daily = new Map(
    state.dailyMetrics.map((m) => [`${m.date}\0${m.source}`, m]),
  );
  for (const m of imported.dailyMetrics) daily.set(`${m.date}\0${m.source}`, m);
  const hasData =
    imported.workouts.length +
      imported.dailyMetrics.length +
      (imported.recoveryMetrics?.length ?? 0) >
    0;
  return {
    ...state,
    workouts: mergeWorkouts(
      state.workouts.filter((w) => !updated.has(w.id)),
      incoming,
    ),
    dailyMetrics: [...daily.values()],
    recoveryMetrics: mergeRecoveryMetrics(
      state.recoveryMetrics ?? [],
      imported.recoveryMetrics ?? [],
    ),
    connections: {
      healthEnabled: true,
      healthStatus: hasData ? "ready" : "empty",
      lastHealthRefresh: result.queriedAt,
      healthMessage: hasData
        ? [
            "Refreshed the last 365 days. Sources stay separate.",
            ...imported.warnings,
          ]
            .join(" ")
            .slice(0, 1000)
        : "No readable data. Health access may be denied, limited, or no samples exist. Check permissions in Apple Health.",
    },
  };
}
