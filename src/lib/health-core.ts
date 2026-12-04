import { SaxesParser } from "saxes";
import { Unzip, UnzipInflate } from "fflate";
import type { DailyMetric, HealthImport, Sport, Workout } from "../types";

const MAX_INPUT = 250 * 1024 * 1024;
const MAX_XML = 500 * 1024 * 1024;
const MAX_RECORDS = 2_000_000;
const MAX_WORKOUTS = 100_000;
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

/** Incremental parser; only normalized workouts and daily aggregates are kept. */
export function createHealthParser() {
  const parser = new SaxesParser();
  const workouts: Workout[] = [];
  const seen = new Set<string>();
  const seenMetrics = new Set<string>();
  const metrics = new Map<
    string,
    { sum: number; count: number; date: string; source: string }
  >();
  let recordCount = 0,
    skipped = 0,
    rootSeen = false;
  let current:
    | { attributes: Record<string, unknown>; statistic?: number }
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
      if (attr(a, "type") !== "HKQuantityTypeIdentifierRestingHeartRate")
        return;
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
      current = { attributes: a };
    } else if (
      tag.name === "WorkoutStatistics" &&
      current &&
      /^(HKQuantityTypeIdentifierDistanceWalkingRunning|HKQuantityTypeIdentifierDistanceCycling|HKQuantityTypeIdentifierDistanceSwimming)$/.test(
        attr(a, "type"),
      )
    ) {
      const expected = {
        run: "HKQuantityTypeIdentifierDistanceWalkingRunning",
        bike: "HKQuantityTypeIdentifierDistanceCycling",
        swim: "HKQuantityTypeIdentifierDistanceSwimming",
      } as const;
      const sport = sportType(attr(current.attributes, "workoutActivityType"));
      if (sport && attr(a, "type") === expected[sport]) {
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
        n = num(attr(a, "duration"));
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
        (km != null && km > 10000)
      )
        skipped++;
      else {
        const sourceName = attr(a, "sourceName").trim() || "Apple Health";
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
          workouts.push({
            id: key,
            sport,
            date: d,
            startDate,
            durationMin,
            ...(km == null ? {} : { distanceKm: km }),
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
      const warnings = skipped
        ? [`Ignored ${skipped} invalid or unsupported records or values.`]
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
      return { workouts, dailyMetrics, recordCount, warnings };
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
