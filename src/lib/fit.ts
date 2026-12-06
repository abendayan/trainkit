import type { Sport, Workout } from "../types";
import type { TrackLap, TrackPoint, WorkoutTrack } from "../coaching/tracks";
import { MAX_TRACK_DURATION_MS, MAX_TRACK_POINTS, pointRanges, validWorkoutTrack } from "../coaching/tracks";

export const MAX_FIT_BYTES = 25 * 1024 * 1024;
const FIT_EPOCH = 631065600000;
type Field = { number: number; size: number; base: number };
type Definition = { global: number; little: boolean; fields: Field[]; developerBytes: number };
type Message = Map<number, number>;
const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

/** FIT uses the CRC-16/ARC polynomial, initial value zero. */
export function fitCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xa001 : 0);
  }
  return crc;
}
const fail = (message: string): never => { throw new Error(message); };
function absoluteTime(n: number | undefined): number | undefined {
  return n !== undefined && n >= 0x10000000 ? FIT_EPOCH + n * 1000 : undefined;
}
/** Only standard scalar integer fields are decoded. Arrays, strings, floating
 * types, and custom developer data are skipped using their declared size. */
function scalar(view: DataView, offset: number, f: Field, little: boolean): number | undefined {
  switch (f.base & 31) {
    case 0: case 2: { if (f.size !== 1) return; const n = view.getUint8(offset); return n === 255 ? undefined : n; }
    case 1: { if (f.size !== 1) return; const n = view.getInt8(offset); return n === 127 ? undefined : n; }
    case 3: { if (f.size !== 2) return; const n = view.getInt16(offset, little); return n === 32767 ? undefined : n; }
    case 4: { if (f.size !== 2) return; const n = view.getUint16(offset, little); return n === 65535 ? undefined : n; }
    case 5: { if (f.size !== 4) return; const n = view.getInt32(offset, little); return n === 2147483647 ? undefined : n; }
    case 6: { if (f.size !== 4) return; const n = view.getUint32(offset, little); return n === 4294967295 ? undefined : n; }
    case 10: { if (f.size !== 1) return; return view.getUint8(offset) || undefined; }
    case 11: { if (f.size !== 2) return; return view.getUint16(offset, little) || undefined; }
    case 12: { if (f.size !== 4) return; return view.getUint32(offset, little) || undefined; }
    default: return undefined;
  }
}
const scaled = (m: Message, id: number, scale = 1, offset = 0): number | undefined => {
  const n = m.get(id);
  return n === undefined ? undefined : n / scale - offset;
};
const field = (m: Message, id: number, min: number, max: number, scale = 1): number | undefined => {
  const n = scaled(m, id, scale);
  return n !== undefined && inRange(n, min, max) ? n : undefined;
};
const stampField = (m: Message, id: number) => absoluteTime(m.get(id));

/** Bounded reader for single-session standard FIT activity files.
 * Protocol: https://developer.garmin.com/fit/protocol/
 * Profile: https://developer.garmin.com/fit/ (record/session/lap/event).
 * Unknown messages are skipped, never interpreted as a workout. */
export async function parseFit(bytes: Uint8Array): Promise<Workout> {
  if (bytes.length < 14 || bytes.length > MAX_FIT_BYTES) fail("Choose a valid FIT activity file smaller than 25 MB.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint8(0);
  if ((headerSize !== 12 && headerSize !== 14) || bytes.length < headerSize + 2 ||
      String.fromCharCode(...bytes.subarray(8, 12)) !== ".FIT") fail("Invalid or unsupported FIT file header.");
  const dataEnd = headerSize + view.getUint32(4, true);
  if (dataEnd + 2 !== bytes.length) fail("FIT file length does not match its header. Chained files are not supported.");
  if (headerSize === 14 && view.getUint16(12, true) !== 0 && fitCrc(bytes.subarray(0, 12)) !== view.getUint16(12, true)) fail("FIT header checksum failed.");
  if (fitCrc(bytes.subarray(0, dataEnd)) !== view.getUint16(dataEnd, true)) fail("FIT file checksum failed.");

  const definitions = new Map<number, Definition>();
  const points: TrackPoint[] = [], laps: TrackLap[] = [];
  let cursor = headerSize, lastTimestamp: number | undefined, session: Message | undefined;
  let fileType: number | undefined, segment = 0, timerRunning: boolean | undefined;
  let activityOffset: number | undefined;
  const need = (size: number) => { if (cursor + size > dataEnd) fail("Truncated FIT message."); };
  const byte = () => { need(1); return view.getUint8(cursor++); };

  const consume = (global: number, m: Message) => {
    if (global === 0) {
      const type = m.get(0);
      if (type !== undefined && type !== 4) fail("This FIT file is not a recorded activity.");
      fileType = type ?? fileType;
    } else if (global === 18) {
      if (session) fail("Multisport or multi-session FIT files must be exported as individual activities.");
      session = m;
    } else if (global === 19) {
      const startMs = stampField(m, 2);
      if (startMs === undefined) return;
      if (laps.length >= 2000) fail("This FIT activity contains too many laps.");
      const durationSec = field(m, 8, .001, 604800, 1000);
      const distanceM = field(m, 9, 0, 10_000_000, 100);
      laps.push({startMs, ...(durationSec === undefined ? {} : {durationSec}), ...(distanceM === undefined ? {} : {distanceM})});
    } else if (global === 21 && m.get(0) === 0) {
      // Timer events: keep recorded stop/start boundaries; gaps by themselves
      // are not pauses (FIT smart recording may be sparse).
      const eventType = m.get(1);
      if (eventType === 0) {
        if (timerRunning === false && points.length) segment++;
        timerRunning = true;
      } else if (eventType === 1 || eventType === 4 || eventType === 8 || eventType === 9) {
        timerRunning = false;
      }
    } else if (global === 34) {
      if ((m.get(1) ?? 1) > 1) fail("Multisport FIT activities are not yet supported.");
      // Activity local_timestamp (field 5) is paired with the message timestamp.
      // It represents a clock offset, not a time-zone name.
      const local = m.get(5), utc = m.get(253);
      if (local !== undefined && utc !== undefined && Math.abs(local - utc) <= 14 * 3600)
        activityOffset = (local - utc) * 1000;
    } else if (global === 20) {
      const timeMs = stampField(m, 253);
      if (timeMs === undefined) fail("A FIT record has no absolute timestamp.");
      if (points.length >= MAX_TRACK_POINTS) fail("This FIT activity exceeds the raw sample limit.");
      const p: TrackPoint = {timeMs: timeMs!, segment};
      const put = (key: keyof typeof pointRanges, value: number | undefined) => {
        if (value !== undefined && inRange(value, pointRanges[key][0], pointRanges[key][1])) p[key] = value;
      };
      const lat = scaled(m, 0, 2147483648 / 180), lon = scaled(m, 1, 2147483648 / 180);
      if (lat !== undefined && lon !== undefined && inRange(lat, -90, 90) && inRange(lon, -180, 180)) {
        put("latitude", lat); put("longitude", lon);
      }
      put("altitudeM", scaled(m, 78, 5, 500) ?? scaled(m, 2, 5, 500));
      put("heartRate", m.get(3)); put("cadence", m.get(4));
      put("distanceM", scaled(m, 5, 100));
      put("speedMps", scaled(m, 73, 1000) ?? scaled(m, 6, 1000));
      put("watts", m.get(7));
      points.push(p);
    }
  };

  while (cursor < dataEnd) {
    const header = byte();
    const compressed = (header & 0x80) !== 0;
    const local = compressed ? (header >>> 5) & 3 : header & 15;
    if (!compressed && (header & 0x40)) {
      byte(); // reserved
      const architecture = byte();
      if (architecture !== 0 && architecture !== 1) fail("Unsupported FIT byte order.");
      const little = architecture === 0;
      need(2); const global = view.getUint16(cursor, little); cursor += 2;
      const count = byte(), fields: Field[] = [];
      const seen = new Set<number>();
      for (let i = 0; i < count; i++) {
        const number = byte(), size = byte(), base = byte();
        if (!size || seen.has(number)) fail("Invalid FIT message definition.");
        seen.add(number); fields.push({number, size, base});
      }
      let developerBytes = 0;
      if (header & 0x20) {
        const count = byte();
        for (let i = 0; i < count; i++) { byte(); developerBytes += byte(); byte(); }
      }
      definitions.set(local, {global, little, fields, developerBytes});
      continue;
    }
    if (!compressed && (header & 0x30)) fail("Unsupported FIT record header.");
    const definition = definitions.get(local);
    if (!definition) fail("FIT message uses an undefined local message type.");
    const def = definition!;
    const message: Message = new Map();
    if (compressed) {
      const first = def.fields[0];
      if (lastTimestamp === undefined || first?.number !== 253 || first.size !== 4 || (first.base & 31) !== 6) fail("Unsupported compressed FIT timestamp definition.");
      const offset = header & 31, previous = lastTimestamp!;
      let next = previous - (previous % 32) + offset;
      if (next < previous) next += 32;
      message.set(253, next);
    }
    for (const f of compressed ? def.fields.slice(1) : def.fields) {
      need(f.size);
      const value = scalar(view, cursor, f, def.little);
      cursor += f.size;
      if (value !== undefined) message.set(f.number, value);
    }
    need(def.developerBytes); cursor += def.developerBytes;
    const time = message.get(253);
    if (time !== undefined && time >= 0x10000000) lastTimestamp = time;
    consume(def.global, message);
  }

  if (fileType !== undefined && fileType !== 4) fail("This FIT file is not a recorded activity.");
  if (!session || !points.length) fail("No complete single-session recorded FIT activity was found.");
  const m = session!;
  const sportId = m.get(5);
  const sport: Sport | undefined = sportId === 1 ? "run" : sportId === 2 ? "bike" : sportId === 5 ? "swim" : undefined;
  if (!sport) fail("This FIT activity is not a supported running, cycling or swimming session.");
  const startMs = stampField(m, 2);
  const durationSec = field(m, 8, .06, MAX_TRACK_DURATION_MS / 1000, 1000);
  if (startMs === undefined || durationSec === undefined) fail("FIT session is missing its start or active timer duration.");
  const elapsed = field(m, 7, .06, MAX_TRACK_DURATION_MS / 1000, 1000);
  if (elapsed !== undefined && (durationSec! > elapsed + 1 || points.some(p => p.timeMs > startMs! + elapsed * 1000 + 2000))) fail("FIT record times conflict with the session summary.");
  const track: WorkoutTrack = {version: 1, format: "fit", startMs: startMs!, points, laps};
  if (!validWorkoutTrack(track)) fail("FIT record times, samples or laps are invalid or out of order.");
  const distanceM = field(m, 9, .001, 10_000_000, 100);
  const avgHeartRate = field(m, 16, 20, 250), maxHeartRate = field(m, 17, 20, 250);
  const avgPowerWatts = sport === "swim" ? undefined : field(m, 20, .001, 3000);
  const maxPowerWatts = sport === "swim" ? undefined : field(m, 21, .001, 5000);
  const elevationM = sport === "swim" ? undefined : field(m, 22, 0, 100000);
  const elevationDescentM = sport === "swim" ? undefined : field(m, 23, 0, 100000);
  const avgCadence = sport === "bike" ? field(m, 18, .001, 400) : undefined;
  // FIT cadence is raw cycles/min, not an assumed running step rate.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sport + "|" + startMs));
  const id = "fit-" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return {id, sport: sport!, date: new Date(startMs! + (activityOffset ?? 0)).toISOString().slice(0,10), startDate: new Date(startMs!).toISOString(),
    durationMin: durationSec! / 60, ...(distanceM === undefined ? {} : {distanceKm: distanceM / 1000}),
    ...(avgHeartRate === undefined ? {} : {avgHeartRate}), ...(maxHeartRate === undefined ? {} : {maxHeartRate}),
    ...(avgPowerWatts === undefined ? {} : {avgPowerWatts}), ...(maxPowerWatts === undefined ? {} : {maxPowerWatts}),
    ...(elevationM === undefined ? {} : {elevationM}), ...(elevationDescentM === undefined ? {} : {elevationDescentM}),
    ...(avgCadence === undefined ? {} : {avgCadence}),
    intent: "unspecified", source: "file", sourceName: "FIT file", track};
}

export async function importFitFile(file: File): Promise<Workout> {
  if (!file.size || file.size > MAX_FIT_BYTES) fail("Choose a nonempty FIT file smaller than 25 MB.");
  return parseFit(new Uint8Array(await file.arrayBuffer()));
}
