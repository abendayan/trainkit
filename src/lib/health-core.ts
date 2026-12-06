import { createWorkoutSampleCollector, workoutMetadata, workoutStatistics } from "./health-workout-metrics";
import { SaxesParser } from "saxes";
import { Unzip, UnzipInflate } from "fflate";
import type {
  DailyMetric,
  HealthImport,
  RecoveryMetric,
  Sport,
  Workout,
  WorkoutMetrics,
} from "../types";

const MAX_INPUT = 250 * 1024 * 1024;
const MAX_XML = 500 * 1024 * 1024;
const MAX_RECORDS = 2_000_000;
const MAX_WORKOUTS = 100_000;
const MAX_SLEEP_RECORDS = 200_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SLEEP_GAP_MS = 90 * 60 * 1000;
const attr = (a: Record<string, unknown>, name: string) =>
  String(a[name] ?? "");
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const date = (s: string) => {
  const iso = s
    .trim()
    .replace(" ", "T")
    .replace(/ ([+-]\d{2})(\d{2})$/, "$1:$2");
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
};
const day = (s: string) => {
  const value = /^\d{4}-\d{2}-\d{2}/.exec(s)?.[0];
  if (!value) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
    ? value
    : undefined;
};
// Recovery needs an explicit recorded offset, never the browser's local timezone.
const recoveryTime = (raw: string) => {
  const s = raw.trim();
  const parts =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})? ?(Z|[+-]\d{2}:?\d{2})$/.exec(s);
  if (
    !parts ||
    !day(parts[1]) ||
    Number(parts[2]) > 23 ||
    Number(parts[3]) > 59 ||
    Number(parts[4]) > 59
  )
    return undefined;
  const iso = date(s);
  return iso ? { time: Date.parse(iso), date: parts[1] } : undefined;
};
// Apple HealthKit HKCategoryValues.h: asleep/unspecified=1, core=3, deep=4, REM=5.
const ASLEEP_VALUES = new Set([
  "1",
  "3",
  "4",
  "5",
  "HKCategoryValueSleepAnalysisAsleep",
  "HKCategoryValueSleepAnalysisAsleepUnspecified",
  "HKCategoryValueSleepAnalysisAsleepCore",
  "HKCategoryValueSleepAnalysisAsleepDeep",
  "HKCategoryValueSleepAnalysisAsleepREM",
]);
const NON_ASLEEP_VALUES = new Set([
  "0",
  "2",
  "HKCategoryValueSleepAnalysisInBed",
  "HKCategoryValueSleepAnalysisAwake",
]);
interface SleepInterval {
  start: number;
  end: number;
  endDate: string;
}

/**
 * Union each source across ALL dates before attributing time to a date. Nearby
 * asleep segments (<=90 minutes apart) form one session, so an evening stage
 * ending before midnight belongs to the same wake date as the overnight stages.
 * Gaps contribute no sleep. Separate naps retain their own recorded end date.
 * A connected session spanning >24h is implausible and omitted, rather than
 * splitting overlapping records into different date buckets and counting twice.
 */
function aggregateSleep(intervals: SleepInterval[]) {
  const ordered = intervals.slice().sort(
    (a, b) =>
      a.start - b.start ||
      a.end - b.end ||
      a.endDate.localeCompare(b.endDate),
  );
  const totals = new Map<string, number>();
  let session: (SleepInterval & { asleep: number }) | undefined;
  let invalid = 0;
  const finish = () => {
    if (!session) return;
    if (session.end - session.start > DAY_MS) invalid++;
    else
      totals.set(
        session.endDate,
        (totals.get(session.endDate) ?? 0) + session.asleep,
      );
  };
  for (const interval of ordered) {
    if (!session || interval.start - session.end > SLEEP_GAP_MS) {
      finish();
      session = { ...interval, asleep: interval.end - interval.start };
    } else if (interval.end > session.end) {
      session.asleep += interval.end - Math.max(session.end, interval.start);
      session.end = interval.end;
      session.endDate = interval.endDate;
    }
  }
  finish();
  for (const [d, total] of totals) {
    if (total > DAY_MS) {
      totals.delete(d);
      invalid++;
    }
  }
  return { totals, invalid };
}
const distance = (value: string, unit: string) => {
  const n = num(value);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const factor = new Map<string, number>([
    ["km", 1],
    ["m", 0.001],
    ["mi", 1.609344],
    ["yd", 0.0009144],
    ["ft", 0.0003048],
  ]).get(unit);
  const result = factor === undefined ? NaN : n * factor;
  return Number.isFinite(result) && result > 0 ? result : undefined;
};
const sportType = (s: string): Sport | undefined =>
  (
    ({
      HKWorkoutActivityTypeRunning: "run",
      HKWorkoutActivityTypeCycling: "bike",
      HKWorkoutActivityTypeSwimming: "swim",
    }) as Record<string, Sport>
  )[s];
function id(value: string) {
  let a = 2166136261,
    b = 2246822519;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b ^ value.charCodeAt(i), 3266489917);
  }
  return `health-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/** Incremental parser; workout samples are reduced to summaries before returning. */
export function createHealthParser() {
  const parser = new SaxesParser();
  const workouts: Workout[] = [];
  const workoutEnds = new Map<string, number>();
  const workoutSamples = createWorkoutSampleCollector(date);
  const seen = new Set<string>();
  const seenMetrics = new Set<string>();
  const metrics = new Map<
    string,
    { sum: number; count: number; date: string; source: string }
  >();
  const seenHrv = new Set<string>();
  const hrvMetrics = new Map<
    string,
    { sum: number; count: number; date: string; source: string }
  >();
  const sleepIntervals = new Map<string, SleepInterval[]>();
  let sleepCount = 0;
  let recordCount = 0,
    skipped = 0,
    rootSeen = false;
  let current:
    | { attributes: Record<string, unknown>; statistic?: number; measurements: WorkoutMetrics }
    | undefined;
  parser.on("opentag", (tag) => {
    const a = tag.attributes as Record<string, unknown>;
    if (!rootSeen) {
      rootSeen = true;
      if (tag.name !== "HealthData")
        throw new Error("This XML is not an Apple Health export.");
    }
    if (tag.name === "Record") {
      if (++recordCount > MAX_RECORDS)
        throw new Error("This export contains too many records.");
      workoutSamples.add(a);
      const type = attr(a, "type");
      if (type === "HKCategoryTypeIdentifierSleepAnalysis") {
        if (++sleepCount > MAX_SLEEP_RECORDS)
          throw new Error("This export contains too many sleep records.");
        const category = attr(a, "value");
        if (NON_ASLEEP_VALUES.has(category)) return;
        const start = recoveryTime(attr(a, "startDate"));
        const end = recoveryTime(attr(a, "endDate"));
        if (
          !ASLEEP_VALUES.has(category) ||
          !start ||
          !end ||
          end.time <= start.time ||
          end.time - start.time > DAY_MS
        ) {
          skipped++;
          return;
        }
        const source = attr(a, "sourceName").trim() || "Unknown source";
        if (source.length > 300) {
          skipped++;
          return;
        }
        const intervals = sleepIntervals.get(source) ?? [];
        intervals.push({ start: start.time, end: end.time, endDate: end.date });
        sleepIntervals.set(source, intervals);
        return;
      }
      if (type === "HKQuantityTypeIdentifierHeartRateVariabilitySDNN") {
        const start = recoveryTime(attr(a, "startDate"));
        const end = recoveryTime(attr(a, "endDate"));
        const unit = attr(a, "unit");
        const ms =
          num(attr(a, "value")) *
          (unit === "ms" ? 1 : unit === "s" ? 1000 : NaN);
        if (
          !start ||
          !end ||
          end.time < start.time ||
          !Number.isFinite(ms) ||
          ms <= 0 ||
          ms > 1000
        ) {
          skipped++;
          return;
        }
        const source = attr(a, "sourceName").trim() || "Unknown source";
        if (source.length > 300) {
          skipped++;
          return;
        }
        const sampleKey = JSON.stringify([source, start.time, end.time, ms]);
        if (seenHrv.has(sampleKey)) return;
        seenHrv.add(sampleKey);
        const key = `${start.date}\0${source}`;
        const aggregate = hrvMetrics.get(key) ?? {
          sum: 0,
          count: 0,
          date: start.date,
          source,
        };
        aggregate.sum += ms;
        aggregate.count++;
        hrvMetrics.set(key, aggregate);
        return;
      }
      if (type !== "HKQuantityTypeIdentifierRestingHeartRate") return;
      const raw = attr(a, "startDate"),
        d = day(raw),
        bpm = num(attr(a, "value")),
        unit = attr(a, "unit");
      if (
        !date(raw) ||
        !d ||
        !Number.isFinite(bpm) ||
        bpm <= 0 ||
        bpm > 300 ||
        !["count/min", "bpm"].includes(unit)
      ) {
        skipped++;
        return;
      }
      const source = attr(a, "sourceName").trim() || "Unknown source";
      if (source.length > 300) {
        skipped++;
        return;
      }
      const sampleKey = JSON.stringify([
        source,
        raw,
        attr(a, "endDate"),
        bpm,
        unit,
      ]);
      if (seenMetrics.has(sampleKey)) return;
      seenMetrics.add(sampleKey);
      const key = `${d}\0${source}`,
        aggregate = metrics.get(key) || { sum: 0, count: 0, date: d, source };
      aggregate.sum += bpm;
      aggregate.count++;
      metrics.set(key, aggregate);
    } else if (tag.name === "Workout") {
      if (++recordCount > MAX_RECORDS)
        throw new Error("This export contains too many records.");
      current = { attributes: a, measurements: {} };
    } else if (current && ["WorkoutStatistics", "MetadataEntry"].includes(tag.name)) {
      const sport = sportType(attr(current.attributes, "workoutActivityType"));
      if (!sport) return;
      Object.assign(current.measurements, tag.name === "WorkoutStatistics" ? workoutStatistics(a, sport) : workoutMetadata(a, sport));
      const expected = {
        run: "HKQuantityTypeIdentifierDistanceWalkingRunning",
        bike: "HKQuantityTypeIdentifierDistanceCycling",
        swim: "HKQuantityTypeIdentifierDistanceSwimming",
      };
      if (tag.name === "WorkoutStatistics" && attr(a, "type") === expected[sport]) {
        const km = distance(attr(a, "sum"), attr(a, "unit"));
        if (km == null) skipped++;
        else current.statistic = km;
      }
    }
  });
  parser.on("closetag", (tag) => {
    if (tag.name !== "Workout" || !current) return;
    const a = current.attributes,
      sport = sportType(attr(a, "workoutActivityType"));
    if (sport) {
      const start = attr(a, "startDate"),
        startDate = date(start),
        d = day(start),
        n = num(attr(a, "duration")),
        sourceName = attr(a, "sourceName").trim() || "Apple Health";
      const durationFactor = new Map<string, number>([
        ["min", 1],
        ["s", 1 / 60],
        ["hr", 60],
        ["h", 60],
      ]).get(attr(a, "durationUnit"));
      const durationMin = n * (durationFactor ?? NaN);
      const legacyDistance = attr(a, "totalDistance");
      const km =
        current.statistic ??
        distance(legacyDistance, attr(a, "totalDistanceUnit"));
      if (legacyDistance && km == null) skipped++;
      if (
        !startDate ||
        !d ||
        !Number.isFinite(durationMin) ||
        durationMin <= 0 ||
        durationMin > 10080 ||
        sourceName.length > 300 ||
        (km != null && km > 10000)
      )
        skipped++;
      else {
        const key = id(
          [
            sport,
            startDate,
            durationMin.toFixed(4),
            km?.toFixed(5) ?? "",
            sourceName,
          ].join("|"),
        );
        if (!seen.has(key)) {
          if (workouts.length >= MAX_WORKOUTS)
            throw new Error("This export contains too many workouts.");
          seen.add(key);
          const end = date(attr(a, "endDate"));
          if (end && Date.parse(end) > Date.parse(startDate)) workoutEnds.set(key, Date.parse(end));
          workouts.push({
            id: key,
            sport,
            date: d,
            startDate,
            durationMin,
            ...(km == null ? {} : { distanceKm: km }),
            ...workoutStatistics({ type: "ActiveEnergyBurned", sum: attr(a, "totalEnergyBurned"), unit: attr(a, "totalEnergyBurnedUnit") }, sport),
            ...current.measurements,
            intent: "unspecified",
            source: "apple-health",
            sourceName,
          });
        }
      }
    }
    current = undefined;
  });
  let bytes = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return {
    push(chunk: Uint8Array, final = false) {
      bytes += chunk.length;
      if (bytes > MAX_XML)
        throw new Error("The uncompressed export is too large.");
      parser.write(decoder.decode(chunk, { stream: !final }));
      if (final) parser.close();
    },
    result(): HealthImport {
      workoutSamples.enrich(workouts, workoutEnds);
      const dailyMetrics: DailyMetric[] = [...metrics.values()]
        .map((m) => ({
          date: m.date,
          source: m.source,
          restingHeartRate: m.sum / m.count,
        }))
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.source.localeCompare(b.source),
        );
      const recovery = new Map<string, RecoveryMetric>();
      for (const [key, metric] of hrvMetrics)
        recovery.set(key, {
          date: metric.date,
          source: metric.source,
          hrvMs: metric.sum / metric.count,
        });
      let invalidSleep = 0;
      for (const [source, intervals] of sleepIntervals) {
        const { totals, invalid } = aggregateSleep(intervals);
        invalidSleep += invalid;
        for (const [d, total] of totals) {
          const key = `${d}\0${source}`;
          const metric = recovery.get(key) ?? { date: d, source };
          metric.sleepMinutes = total / 60000;
          recovery.set(key, metric);
        }
      }
      const recoveryMetrics = [...recovery.values()].sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.source.localeCompare(b.source),
      );
      const invalidCount = skipped + invalidSleep;
      const warnings = invalidCount
        ? [`Ignored ${invalidCount} invalid or unsupported records or values.`]
        : [];
      // Keep cross-source overlaps, but disclose that totals may double count.
      const lastBySport = new Map<
        Sport,
        { first?: [string, number]; second?: [string, number] }
      >();
      const sorted = workouts
        .slice()
        .sort((a, b) => a.startDate!.localeCompare(b.startDate!));
      let overlap = false;
      for (const workout of sorted) {
        const start = Date.parse(workout.startDate!);
        let leaders = lastBySport.get(workout.sport);
        if (!leaders) {
          leaders = {};
          lastBySport.set(workout.sport, leaders);
        }
        const other =
          leaders.first?.[0] === workout.sourceName
            ? leaders.second
            : leaders.first;
        if (other && other[1] > start) overlap = true;
        const end = start + workout.durationMin * 60000;
        if (leaders.first?.[0] === workout.sourceName)
          leaders.first[1] = Math.max(leaders.first[1], end);
        else if (leaders.second?.[0] === workout.sourceName)
          leaders.second[1] = Math.max(leaders.second[1], end);
        else if (!leaders.second || end > leaders.second[1])
          leaders.second = [workout.sourceName, end];
        if (
          !leaders.first ||
          (leaders.second && leaders.second[1] > leaders.first[1])
        )
          [leaders.first, leaders.second] = [leaders.second, leaders.first];
      }
      if (overlap)
        warnings.push(
          "Some workouts from different sources overlap; totals may include duplicates.",
        );
      return { workouts, dailyMetrics, recoveryMetrics, recordCount, warnings };
    },
  };
}

/** Read XML or ZIP in bounded chunks; ZIP inflation and XML parsing stay incremental. */
export async function parseHealthFile(
  file: Blob & { name?: string },
  onProgress?: (percent: number) => void,
  cancelled?: () => boolean,
): Promise<HealthImport> {
  if (!file.size || file.size > MAX_INPUT)
    throw new Error("Choose a nonempty export smaller than 250 MB.");
  const reader = file.stream().getReader();
  const parser = createHealthParser();
  let read = 0,
    zip: Unzip | undefined,
    kind: "zip" | "xml" | undefined,
    candidates = 0,
    xmlComplete = false;
  try {
    while (true) {
      if (cancelled?.())
        throw new DOMException("Import cancelled", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      read += value.byteLength;
      if (!kind) {
        kind = value[0] === 0x50 && value[1] === 0x4b ? "zip" : "xml";
        if (kind === "zip") {
          zip = new Unzip((entry) => {
            if (!/(^|\/)export\.xml$/i.test(entry.name)) return;
            if (++candidates > 1)
              throw new Error("The ZIP contains more than one export.xml.");
            entry.ondata = (error, data, final) => {
              if (error) throw error;
              parser.push(data, final);
              if (final) xmlComplete = true;
            };
            entry.start();
          });
          zip.register(UnzipInflate);
        }
      }
      if (zip) zip.push(value, false);
      else parser.push(value);
      onProgress?.(Math.min(99, Math.round((read / file.size) * 100)));
    }
    if (zip) {
      zip.push(new Uint8Array(), true);
      if (!candidates || !xmlComplete)
        throw new Error("The ZIP does not contain a complete export.xml.");
    } else parser.push(new Uint8Array(), true);
    onProgress?.(100);
    return parser.result();
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new Error(
      `Could not read Health export: ${error instanceof Error ? error.message : "invalid file"}`,
    );
  } finally {
    reader.releaseLock();
  }
}
