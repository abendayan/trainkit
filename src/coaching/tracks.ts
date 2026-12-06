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
export const workoutEventKinds = ["lap","segment","marker","pause","resume","motion-paused","motion-resumed","pause-resume-request","activity"] as const;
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
  distanceDeltaM: [0, 10_000_000], stepCount: [0, 1_000_000],
  energyDeltaKcal: [0, 100000], strideLengthM: [0, 10],
  groundContactTimeMs: [0, 2000], verticalOscillationCm: [0, 100],
  swimStrokeCount: [0, 1_000_000], horizontalAccuracyM: [0, 100000],
  verticalAccuracyM: [0, 100000], gpsSpeedMps: [0, 300],
} as const;
export function validWorkoutTrack(value: unknown): value is WorkoutTrack {
  if (!obj(value) || value.version !== 1 || !["tcx", "fit", "healthkit"].includes(String(value.format)) ||
      !stamp(value.startMs) || !Array.isArray(value.points) || (!value.points.length && !(value.format==="healthkit"&&Array.isArray(value.events)&&value.events.length>0)) ||
      value.points.length > MAX_TRACK_POINTS || !Array.isArray(value.laps) || value.laps.length > 2000) return false;
  if (value.seriesSources !== undefined && (!obj(value.seriesSources) ||
      Object.entries(value.seriesSources).some(([k,v]) => (!Object.hasOwn(pointRanges,k) && k !== "gps") ||
        typeof v !== "string" || !v.length || v.length > 200))) return false;
  const start = value.startMs;
  if(value.workoutEndMs!==undefined&&(!stamp(value.workoutEndMs)||value.workoutEndMs<=start||value.workoutEndMs>start+MAX_TRACK_DURATION_MS))return false;
  const end=value.workoutEndMs as number|undefined;
  if(value.events!==undefined){
    if(value.format!=="healthkit"||!Array.isArray(value.events)||value.events.length>4000)return false;
    let previous=start;
    for(const e of value.events){
      if(!obj(e)||!workoutEventKinds.includes(e.kind as WorkoutEventKind)||
        !stamp(e.startMs)||!stamp(e.endMs)||e.startMs<previous||e.endMs<e.startMs||e.endMs>(end??start+MAX_TRACK_DURATION_MS)||
        Object.keys(e).some(k=>!["kind","startMs","endMs","distanceM","durationSec","avgHeartRate","avgPowerWatts"].includes(k))||
        !optional(e.distanceM,0,10_000_000)||!optional(e.durationSec,0.001,604800)||
        !optional(e.avgHeartRate,20,250)||!optional(e.avgPowerWatts,0,5000)||
        (e.durationSec!==undefined&&(e.kind!=="activity"||e.durationSec as number>(e.endMs-e.startMs)/1000+1))||
        ((e.avgHeartRate!==undefined||e.avgPowerWatts!==undefined)&&e.kind!=="activity"))return false;
      previous=e.startMs;
    }
  }
  if(value.nativeRead!==undefined&&(!obj(value.nativeRead)||value.format!=="healthkit"||value.nativeRead.version!==2||
      typeof value.nativeRead.routeRequested!=="boolean"||!Array.isArray(value.events)||end===undefined||
      (value.nativeRead.warnings!==undefined&&(!Array.isArray(value.nativeRead.warnings)||value.nativeRead.warnings.length>30||
        value.nativeRead.warnings.some(w=>typeof w!=="string"||w.length>300)))))return false;
  let last = start, segment = -1;
  for (const p of value.points) {
    if (!obj(p) || !stamp(p.timeMs) || p.timeMs < last || p.timeMs > (end??start + MAX_TRACK_DURATION_MS) ||
        !n(p.segment, 0, MAX_TRACK_POINTS) || !Number.isInteger(p.segment) || p.segment < segment ||
        (p.sampleEndMs !== undefined && (!stamp(p.sampleEndMs) || p.sampleEndMs < p.timeMs || p.sampleEndMs > (end??start + MAX_TRACK_DURATION_MS))) ||
        Object.keys(p).some(k => k !== "timeMs" && k !== "segment" && k !== "sampleEndMs" && !Object.hasOwn(pointRanges, k)) ||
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
  events: track.events?.length??0,
  intervals: track.events?.filter(e=>["lap","segment","activity"].includes(e.kind)&&e.endMs>e.startMs).length??0,
  heartRate: track.points.filter(p => p.heartRate !== undefined).length,
  gps: track.points.filter(p => p.latitude !== undefined && p.longitude !== undefined).length,
  elevation: track.points.filter(p => p.altitudeM !== undefined).length,
  distance: track.points.filter(p => p.distanceM !== undefined || p.distanceDeltaM !== undefined).length,
  power: track.points.filter(p => p.watts !== undefined).length,
  cadence: track.points.filter(p => p.cadence !== undefined || p.runCadence !== undefined).length,
  speed: track.points.filter(p => p.speedMps !== undefined || p.gpsSpeedMps !== undefined).length,
  steps: track.points.filter(p => p.stepCount !== undefined).length,
  runningForm: track.points.filter(p => p.strideLengthM !== undefined || p.groundContactTimeMs !== undefined || p.verticalOscillationCm !== undefined).length,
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
