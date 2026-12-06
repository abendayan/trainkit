import {workoutEventKinds,validWorkoutTrack,trackCoverage} from "../../server/track-schema.js";
export {workoutEventKinds,validWorkoutTrack,trackCoverage,MAX_TRACK_POINTS,MAX_TRACK_DURATION_MS,pointRanges} from "../../server/track-schema.js";
import type { AppState, Workout } from "../types";

/** Recorded samples, never interpolated. Track boundaries and elapsed timestamps
 * are preserved; distance may reset at a lap or device recording boundary. */
export interface TrackPoint {
  timeMs: number;
  segment: number;
  /** HealthKit quantity intervals preserve their start and end. */
  sampleEndMs?: number;
  distanceDeltaM?: number;
  stepCount?: number;
  energyDeltaKcal?: number;
  strideLengthM?: number;
  groundContactTimeMs?: number;
  verticalOscillationCm?: number;
  swimStrokeCount?: number;
  horizontalAccuracyM?: number;
  verticalAccuracyM?: number;
  gpsSpeedMps?: number;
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

export type WorkoutEventKind = typeof workoutEventKinds[number];
/** HealthKit events retain their original date intervals. Activity summaries
 * are only present when HKWorkoutActivity supplies them, never apportioned
 * from a whole-workout statistic. Events may overlap; they are not block labels. */
export interface RecordedWorkoutEvent {
  kind: WorkoutEventKind;
  startMs: number;
  endMs: number;
  distanceM?: number;
  durationSec?: number;
  avgHeartRate?: number;
  avgPowerWatts?: number;
}
export interface NativeTrackRead {
  version: 2;
  routeRequested: boolean;
  warnings?: string[];
}
export interface WorkoutTrack {
  version: 1;
  format: "tcx" | "fit" | "healthkit";
  startMs: number;
  points: TrackPoint[];
  laps: TrackLap[];
  /** Actual HealthKit workout end, even when the last sensor sample is earlier. */
  workoutEndMs?: number;
  events?: RecordedWorkoutEvent[];
  nativeRead?: NativeTrackRead;
  /** Per-series source and association evidence for native samples. */
  seriesSources?: Record<string, string>;
}
/** Small persisted pointer to an authenticated backend recording. Raw
 * acknowledged tracks are hydrated in memory, not copied into state snapshots. */
export interface CloudTrackPointer {
  generation:string; epoch:string; version:string; digest:string;
  points:number;events:number;gps:boolean;plainBytes:number;bytes:number;
  format:WorkoutTrack["format"];
}
const cloudUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function validCloudTrackPointer(v:unknown):v is CloudTrackPointer{
  if(!v||typeof v!=="object")return false;
  const x=v as CloudTrackPointer;
  return [x.generation,x.epoch,x.version].every(s=>typeof s==="string"&&cloudUuid.test(s))&&
    typeof x.digest==="string"&&/^[a-f0-9]{64}$/.test(x.digest)&&
    Number.isSafeInteger(x.points)&&x.points>=0&&x.points<=60000&&Number.isSafeInteger(x.events)&&x.events>=0&&x.events<=4000&&
    Number.isSafeInteger(x.plainBytes)&&x.plainBytes>0&&x.plainBytes<=16*1024*1024&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=2750000&&
    typeof x.gps==="boolean"&&["healthkit","fit","tcx"].includes(x.format);
}
const acknowledgedTracks=new WeakMap<WorkoutTrack,string>();
const pointerKey=(p:CloudTrackPointer)=>p.generation+"/"+p.epoch+"/"+p.version+"/"+p.digest;
export const sameCloudTrack=(a:CloudTrackPointer|undefined,b:CloudTrackPointer|undefined)=>!!a&&!!b&&pointerKey(a)===pointerKey(b);
/** Call only after validating a server download or exact upload acknowledgement.
 * Object identity prevents a changed/unverified local recording from being
 * removed from persistence merely because a backup contains a matching ID. */
export function markCloudTrack(track:WorkoutTrack,pointer:CloudTrackPointer){acknowledgedTracks.set(track,pointerKey(pointer));}
export function isCloudBacked(w:Workout){return !!w.track&&!!w.cloudTrack&&acknowledgedTracks.get(w.track)===pointerKey(w.cloudTrack);}
export function compactCloudTracks(state:AppState):AppState{
  return {...state,workouts:state.workouts.map(w=>isCloudBacked(w)?{...w,track:undefined}:w)};
}
// The runtime schema is plain ESM so production Node and the client use identical validation.
export const TRACK_BUDGET_BYTES = 15 * 1024 * 1024;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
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
    if (!workout.track || isCloudBacked(workout)) continue;
    bytes += new TextEncoder().encode(JSON.stringify(workout.track)).length;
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

const nativeWorkoutId = /^healthkit-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const canReadNativeTrack = (workout: Workout) =>
  workout.source === "apple-health" && nativeWorkoutId.test(workout.id) &&
  !!workout.startDate && Number.isFinite(Date.parse(workout.startDate));
export interface NativeTrackResult {
  workoutId: string;
  sport: Workout["sport"];
  track: WorkoutTrack;
  warnings: string[];
}
export function validateNativeTrackResult(workout: Workout, result: unknown): result is NativeTrackResult {
  return canReadNativeTrack(workout) && obj(result) && typeof result.workoutId === "string" &&
    result.workoutId.toLowerCase() === workout.id.toLowerCase() && result.sport === workout.sport &&
    validWorkoutTrack(result.track) && result.track.format === "healthkit" &&
    Math.abs(result.track.startMs - Date.parse(workout.startDate!)) <= 1500 &&
    Array.isArray(result.warnings) && result.warnings.length <= 30 &&
    result.warnings.every(w => typeof w === "string" && w.length <= 300);
}
export function attachNativeTrack(state: AppState, workoutId: string, result: unknown): AppState {
  const workout = state.workouts.find(w => w.id === workoutId);
  if (!workout || !validateNativeTrackResult(workout, result))
    throw new Error("The raw HealthKit data no longer matches this workout. Nothing was changed.");
  const workouts = state.workouts.map(w => w.id === workoutId ? { ...w, track: result.track, nativeDetailsDisabled: undefined } : w);
  if (!checkTrackBudget(workouts)) throw new Error("The local workout track budget is full. Export a backup and remove an older track before importing more.");
  return { ...state, workouts };
}
