// Shared, directly importable ESM validation for browser and deployed Node.
/** @typedef {import('../src/coaching/tracks.js').WorkoutTrack} WorkoutTrack */
/** @typedef {import('../src/coaching/tracks.js').WorkoutEventKind} WorkoutEventKind */
export const workoutEventKinds = /** @type {const} */ (["lap","segment","marker","pause","resume","motion-paused","motion-resumed","pause-resume-request","activity"]);
export const MAX_TRACK_POINTS = 60_000;
export const MAX_TRACK_DURATION_MS = 7 * 86400_000;
/** @param {unknown} x @returns {x is Record<string, unknown>} */
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** @param {unknown} x @param {number} lo @param {number} hi @returns {x is number} */
const n = (x, lo, hi) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
/** @param {unknown} x @param {number} lo @param {number} hi */
const optional = (x, lo, hi) => x === undefined || n(x, lo, hi);
/** @param {unknown} x @returns {x is number} */
const stamp = (x) => n(x, 0, Date.UTC(2200, 0, 1)) && Number.isInteger(x);
export const pointRanges = /** @type {const} */ ({
  distanceM: [0, 10_000_000], heartRate: [0, 1000], altitudeM: [-12000, 30000],
  latitude: [-90, 90], longitude: [-180, 180], speedMps: [0, 300],
  watts: [0, 10000], cadence: [0, 1000], runCadence: [0, 1000],
  distanceDeltaM: [0, 10_000_000], stepCount: [0, 1_000_000],
  energyDeltaKcal: [0, 100000], strideLengthM: [0, 10],
  groundContactTimeMs: [0, 2000], verticalOscillationCm: [0, 100],
  swimStrokeCount: [0, 1_000_000], horizontalAccuracyM: [0, 100000],
  verticalAccuracyM: [0, 100000], gpsSpeedMps: [0, 300],
});
/** @param {unknown} value @returns {value is WorkoutTrack} */
export function validWorkoutTrack(value) {
  if (!obj(value) || value.version !== 1 || !["tcx", "fit", "healthkit"].includes(String(value.format)) ||
      !stamp(value.startMs) || !Array.isArray(value.points) || (!value.points.length && !(value.format==="healthkit"&&Array.isArray(value.events)&&value.events.length>0)) ||
      value.points.length > MAX_TRACK_POINTS || !Array.isArray(value.laps) || value.laps.length > 2000) return false;
  if (value.seriesSources !== undefined && (!obj(value.seriesSources) ||
      Object.entries(value.seriesSources).some(([k,v]) => (!Object.hasOwn(pointRanges,k) && k !== "gps") ||
        typeof v !== "string" || !v.length || v.length > 200))) return false;
  const start = value.startMs;
  if(value.workoutEndMs!==undefined&&(!stamp(value.workoutEndMs)||value.workoutEndMs<=start||value.workoutEndMs>start+MAX_TRACK_DURATION_MS))return false;
  const end=/** @type {number|undefined} */ (value.workoutEndMs);
  if(value.events!==undefined){
    if(value.format!=="healthkit"||!Array.isArray(value.events)||value.events.length>4000)return false;
    let previous=start;
    for(const e of value.events){
      if(!obj(e)||!workoutEventKinds.includes(/** @type {WorkoutEventKind} */ (e.kind))||
        !stamp(e.startMs)||!stamp(e.endMs)||e.startMs<previous||e.endMs<e.startMs||e.endMs>(end??start+MAX_TRACK_DURATION_MS)||
        Object.keys(e).some(k=>!["kind","startMs","endMs","distanceM","durationSec","avgHeartRate","avgPowerWatts"].includes(k))||
        !optional(e.distanceM,0,10_000_000)||!optional(e.durationSec,0.001,604800)||
        !optional(e.avgHeartRate,20,250)||!optional(e.avgPowerWatts,0,5000)||
        (e.durationSec!==undefined&&(e.kind!=="activity"||/** @type {number} */ (e.durationSec)>(e.endMs-e.startMs)/1000+1))||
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
/** @param {WorkoutTrack} track */
export const trackCoverage = (track) => ({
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
