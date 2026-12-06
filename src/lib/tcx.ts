import { SaxesParser } from "saxes";
import type { Sport, Workout } from "../types";
import { MAX_TRACK_DURATION_MS, MAX_TRACK_POINTS, pointRanges, validWorkoutTrack } from "../coaching/tracks";
import type { TrackLap, TrackPoint } from "../coaching/tracks";

export const MAX_TCX_BYTES = 25 * 1024 * 1024;
type Lap = TrackLap & { avgHR?: number; maxHR?: number; calories?: number };
type Point = Partial<TrackPoint>;
const numeric = (s: string) => s.trim() === "" ? NaN : Number(s);
function timestamp(s: string): number {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(s)) return NaN;
  return Date.parse(s);
}
const valid = (x: number, lo: number, hi: number) => Number.isFinite(x) && x >= lo && x <= hi;
const localName = (name: string) => name.split(":").at(-1)!;
const attr = (a: Record<string, unknown>, name: string) => String(a[name] ?? "");
function dayOf(s: string): string {
  return s.slice(0, 10);
}
const hashId = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, "0")).join("");
};

/** Parse one recorded TCX Activity. Courses, workouts/templates and ambiguous
 * Other sport records are not silently converted to completed activities. */
export async function parseTcx(text: string): Promise<Workout> {
  if (!text.length || new TextEncoder().encode(text).length > MAX_TCX_BYTES) throw new Error("Choose a nonempty TCX file smaller than 25 MB.");
  const parser = new SaxesParser();
  const stack: string[] = [];
  let content = "", root = false, activityCount = 0, segment = -1;
  let sport: Sport | undefined, started = "", source = "";
  let lap: Lap | undefined, point: Point | undefined;
  const points: TrackPoint[] = [], laps: Lap[] = [];
  const pathIs = (...names: string[]) => names.every((name, i) => stack[stack.length - names.length + i] === name);
  parser.on("doctype", () => { throw new Error("TCX files must not contain a document type declaration."); });
  parser.on("opentag", tag => {
    const name = localName(tag.name);
    stack.push(name);
    if (stack.length > 48) throw new Error("The TCX document is nested too deeply.");
    content = "";
    if (stack.length === 1) {
      if (name !== "TrainingCenterDatabase") throw new Error("This is not a TCX training file.");
      root = true;
    }
    if (pathIs("TrainingCenterDatabase", "Activities", "Activity")) {
      if (++activityCount > 1) throw new Error("Export one activity per TCX file.");
      const type = attr(tag.attributes, "Sport").toLowerCase();
      sport = type === "running" ? "run" : type === "biking" || type === "cycling" ? "bike" : type === "swimming" ? "swim" : undefined;
      if (!sport) throw new Error("This TCX file does not specify a supported running, cycling or swimming activity.");
    }
    if (pathIs("Activity", "Lap")) {
      if (laps.length >= 2000) throw new Error("The TCX file contains too many laps.");
      const startMs = timestamp(attr(tag.attributes, "StartTime"));
      if (!Number.isFinite(startMs)) throw new Error("A TCX lap has an invalid start time.");
      lap = { startMs };
    }
    if (lap && pathIs("Lap", "Track")) segment++;
    if (lap && pathIs("Track", "Trackpoint")) point = { segment };
  });
  parser.on("text", value => { if (content.length + value.length <= 10000) content += value; });
  parser.on("closetag", tag => {
    const name = localName(tag.name), value = content.trim(), number = numeric(value);
    if (pathIs("Activity", "Id")) started = value;
    if (pathIs("Activity", "Creator", "Name")) source = value.slice(0, 100);
    if (point) {
      if (pathIs("Trackpoint", "Time")) point.timeMs = timestamp(value);
      const field: keyof typeof pointRanges | undefined =
        pathIs("Trackpoint", "DistanceMeters") ? "distanceM" :
        pathIs("Trackpoint", "AltitudeMeters") ? "altitudeM" :
        pathIs("Trackpoint", "HeartRateBpm", "Value") ? "heartRate" :
        pathIs("Position", "LatitudeDegrees") ? "latitude" :
        pathIs("Position", "LongitudeDegrees") ? "longitude" :
        pathIs("Trackpoint", "Cadence") ? "cadence" :
        pathIs("TPX", "Speed") ? "speedMps" :
        pathIs("TPX", "Watts") ? "watts" :
        pathIs("TPX", "RunCadence") ? "runCadence" : undefined;
      if (field && valid(number, pointRanges[field][0], pointRanges[field][1])) point[field] = number;
      if (name === "Trackpoint") {
        if (points.length >= MAX_TRACK_POINTS) throw new Error("This workout exceeds the supported raw track sample limit.");
        if (point.timeMs === undefined || !Number.isFinite(point.timeMs)) throw new Error("A TCX track point is missing a valid timestamp.");
        if ((point.latitude === undefined) !== (point.longitude === undefined)) {
          delete point.latitude; delete point.longitude;
        }
        points.push(point as TrackPoint);
        point = undefined;
      }
    } else if (lap) {
      if (pathIs("Lap", "TotalTimeSeconds") && valid(number, .001, 604800)) lap.durationSec = number;
      if (pathIs("Lap", "DistanceMeters") && valid(number, 0, 10_000_000)) lap.distanceM = number;
      if (pathIs("Lap", "AverageHeartRateBpm", "Value") && valid(number, 20, 250)) lap.avgHR = number;
      if (pathIs("Lap", "MaximumHeartRateBpm", "Value") && valid(number, 20, 250)) lap.maxHR = number;
      if (pathIs("Lap", "Calories") && valid(number, 0, 100000)) lap.calories = number;
      if (name === "Lap") { laps.push(lap); lap = undefined; }
    }
    stack.pop();
    content = "";
  });
  parser.write(text).close();
  if (!root || activityCount !== 1 || !sport || !points.length || !laps.length) throw new Error("No supported recorded track was found in this TCX file.");
  const startMs = timestamp(started);
  if (!Number.isFinite(startMs)) throw new Error("The TCX activity has no valid start time.");
  const track = { version: 1 as const, format: "tcx" as const, startMs, points, laps: laps.map(({startMs, durationSec, distanceM}) => ({startMs, ...(durationSec === undefined ? {} : {durationSec}), ...(distanceM === undefined ? {} : {distanceM})})) };
  if (!validWorkoutTrack(track)) throw new Error("The TCX track contains invalid or out-of-order times, laps or readings.");
  // Active duration and totals come from the recorded lap summaries, not elapsed
  // wall-clock time (which may include pauses). Missing durations are not guessed.
  if (laps.some(l => l.durationSec === undefined)) throw new Error("This TCX file has missing lap duration totals.");
  const durationSec = laps.reduce((sum, l) => sum + l.durationSec!, 0);
  if (!(durationSec > 0 && durationSec * 1000 <= MAX_TRACK_DURATION_MS)) throw new Error("Invalid TCX activity duration.");
  const total = (key: "distanceM" | "calories") => laps.every(l => l[key] !== undefined) ? laps.reduce((sum, l) => sum + l[key]!, 0) : undefined;
  const distance = total("distanceM"), energy = total("calories");
  if (distance !== undefined && distance > 10_000_000) throw new Error("Invalid TCX activity distance.");
  const avgHR = laps.every(l => l.avgHR !== undefined) ? laps.reduce((sum, l) => sum + l.avgHR! * l.durationSec!, 0) / durationSec : undefined;
  const maxHR = laps.every(l => l.maxHR !== undefined) ? Math.max(...laps.map(l => l.maxHR!)) : undefined;
  // Stable identity based on the recorded activity clock/sport, not file name,
  // so a re-export with richer measurements can refresh the same local record.
  const id = "tcx-" + await hashId(sport + "|" + startMs);
  return {
    id, sport, date: dayOf(started), startDate: new Date(startMs).toISOString(),
    durationMin: durationSec / 60, ...(distance !== undefined && distance > 0 ? { distanceKm: distance / 1000 } : {}),
    ...(avgHR === undefined ? {} : {avgHeartRate: avgHR}), ...(maxHR === undefined ? {} : {maxHeartRate: maxHR}),
    ...(energy === undefined || energy > 100000 ? {} : {activeEnergyKcal: energy}),
    intent: "unspecified", source: "file", sourceName: source ? "TCX · " + source : "TCX file",
    track,
  };
}
export async function importTcxFile(file: File): Promise<Workout> {
  if (!file.size || file.size > MAX_TCX_BYTES) throw new Error("Choose a nonempty TCX file smaller than 25 MB.");
  return parseTcx(await file.text());
}
