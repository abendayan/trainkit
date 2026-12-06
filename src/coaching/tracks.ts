import type { AppState, Workout } from "../types";

/** Recorded samples, never interpolated. Track boundaries and elapsed timestamps
 * are preserved; distance may reset at a lap or device recording boundary. */
export interface TrackPoint {
  timeMs: number;
  segment: number;
  distanceM?: number;
  heartRate?: number;
  altitudeM?: number;
  latitude?: number;
  longitude?: number;
  speedMps?: number;
  watts?: number;
  /** Raw TCX Cadence or RunCadence, not assumed to be steps/min. */
  cadence?: number;
  runCadence?: number;
}
export interface TrackLap {
  startMs: number;
  durationSec?: number;
  distanceM?: number;
}
export interface WorkoutTrack {
  version: 1;
  format: "tcx" | "fit" | "healthkit";
  startMs: number;
  points: TrackPoint[];
  laps: TrackLap[];
}
export const MAX_TRACK_POINTS = 60_000;
// Temporary bound while tracks are part of the existing backup/state format.
// Do not silently downsample, discard old activities, or exceed backup budgets.
export const TRACK_BUDGET_BYTES = 15 * 1024 * 1024;
export const MAX_TRACK_DURATION_MS = 7 * 86400_000;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const n = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
const optional = (x: unknown, lo: number, hi: number) => x === undefined || n(x, lo, hi);
const stamp = (x: unknown): x is number => n(x, 0, Date.UTC(2200, 0, 1)) && Number.isInteger(x);
export const pointRanges = {
  distanceM: [0, 10_000_000], heartRate: [0, 1000], altitudeM: [-12000, 30000],
  latitude: [-90, 90], longitude: [-180, 180], speedMps: [0, 300],
  watts: [0, 10000], cadence: [0, 1000], runCadence: [0, 1000],
} as const;
export function validWorkoutTrack(value: unknown): value is WorkoutTrack {
  if (!obj(value) || value.version !== 1 || !["tcx", "fit", "healthkit"].includes(String(value.format)) ||
      !stamp(value.startMs) || !Array.isArray(value.points) || !value.points.length ||
      value.points.length > MAX_TRACK_POINTS || !Array.isArray(value.laps) || value.laps.length > 2000) return false;
  const start = value.startMs;
  let last = start, segment = -1;
  for (const p of value.points) {
    if (!obj(p) || !stamp(p.timeMs) || p.timeMs < last || p.timeMs > start + MAX_TRACK_DURATION_MS ||
        !n(p.segment, 0, MAX_TRACK_POINTS) || !Number.isInteger(p.segment) || p.segment < segment ||
        Object.keys(p).some(k => k !== "timeMs" && k !== "segment" && !Object.hasOwn(pointRanges, k)) ||
        (p.latitude === undefined) !== (p.longitude === undefined) ||
        !Object.entries(pointRanges).every(([key, [lo, hi]]) => optional(p[key], lo, hi))) return false;
    last = p.timeMs; segment = p.segment;
  }
  let lapStart = start;
  for (const lap of value.laps) {
    if (!obj(lap) || !stamp(lap.startMs) || lap.startMs < lapStart ||
        lap.startMs > start + MAX_TRACK_DURATION_MS || !optional(lap.durationSec, 0.001, 604800) ||
        !optional(lap.distanceM, 0, 10_000_000)) return false;
    lapStart = lap.startMs;
  }
  return true;
}
export const trackCoverage = (track: WorkoutTrack) => ({
  points: track.points.length,
  heartRate: track.points.filter(p => p.heartRate !== undefined).length,
  gps: track.points.filter(p => p.latitude !== undefined && p.longitude !== undefined).length,
  elevation: track.points.filter(p => p.altitudeM !== undefined).length,
  distance: track.points.filter(p => p.distanceM !== undefined).length,
  power: track.points.filter(p => p.watts !== undefined).length,
  cadence: track.points.filter(p => p.cadence !== undefined || p.runCadence !== undefined).length,
  speed: track.points.filter(p => p.speedMps !== undefined).length,
});
/** Broad candidate filter for explicit review, never an automatic merge.
 * Compare clocks when present; otherwise require the recorded calendar day. */
export function trackMatches(workout: Workout, incoming: Workout): boolean {
  if (!incoming.track || workout.sport !== incoming.sport) return false;
  if (workout.startDate) {
    if (!Number.isFinite(Date.parse(workout.startDate)) ||
        Math.abs(Date.parse(workout.startDate) - incoming.track.startMs) > 120_000) return false;
  } else if (workout.date !== incoming.date) return false;
  if (Math.abs(workout.durationMin - incoming.durationMin) > Math.max(2, incoming.durationMin * .10)) return false;
  if (workout.distanceKm !== undefined && incoming.distanceKm !== undefined &&
      Math.abs(workout.distanceKm - incoming.distanceKm) > Math.max(.2, incoming.distanceKm * .10)) return false;
  return true;
}
export function checkTrackBudget(workouts: Workout[]): boolean {
  let bytes = 0;
  for (const workout of workouts) {
    if (!workout.track) continue;
    // Tracks contain numbers and ASCII keys, so character count equals UTF-8 bytes.
    bytes += JSON.stringify(workout.track).length;
    if (bytes > TRACK_BUDGET_BYTES) return false;
  }
  return true;
}
export function applyTrackImport(state: AppState, incoming: Workout, targetId?: string): AppState {
  if (!validWorkoutTrack(incoming.track)) throw new Error("Invalid workout track.");
  const existing = state.workouts.find(w => w.id === incoming.id);
  if (existing && existing.id !== targetId) {
    throw new Error("This file activity is already in your log. Attach it to that activity or remove the duplicate first.");
  }
  let workouts: Workout[];
  if (targetId !== undefined) {
    const target = state.workouts.find(w => w.id === targetId);
    if (!target || !trackMatches(target, incoming)) throw new Error("This activity no longer matches the selected recording.");
    // Do not replace the HealthKit identity, annotations, plan link, or recorded totals.
    // Only fill missing summary readings from the imported file.
    const fill: Partial<Workout> = {};
    for (const k of ["avgHeartRate", "minHeartRate", "maxHeartRate", "activeEnergyKcal", "avgPowerWatts", "maxPowerWatts", "elevationM", "elevationDescentM", "avgCadence"] as const) {
      if (target[k] === undefined && incoming[k] !== undefined) fill[k] = incoming[k];
    }
    workouts = state.workouts.map(w => w.id === targetId ? { ...w, ...fill, track: incoming.track } : w);
  } else {
    workouts = [...state.workouts, incoming];
  }
  if (!checkTrackBudget(workouts)) throw new Error("The local workout track budget is full. Export a backup and remove an older track before importing more.");
  return { ...state, workouts };
}
