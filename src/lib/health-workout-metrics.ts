import type { Sport, Workout, WorkoutMetrics } from "../types";
import { validWorkoutMetrics } from "../../server/workout-metrics.js";

type MetricKey = keyof WorkoutMetrics;
type Attributes = Record<string, unknown>;
const text = (a: Attributes, key: string) => String(a[key] ?? "");
const numeric = (raw: string) => raw.trim() ? Number(raw) : NaN;
const typeName = (a: Attributes) => text(a, "type").replace(/^HKQuantityTypeIdentifier/, "");
const definitions: Record<string, { sports: Sport[]; fields: Partial<Record<"average" | "minimum" | "maximum" | "sum", MetricKey>>; units: Record<string, number> }> = {
  HeartRate: { sports: ["run", "bike", "swim"], fields: { average: "avgHeartRate", minimum: "minHeartRate", maximum: "maxHeartRate" }, units: { "count/min": 1, bpm: 1 } },
  RunningPower: { sports: ["run"], fields: { average: "avgPowerWatts", maximum: "maxPowerWatts" }, units: { W: 1, watt: 1, kW: 1000 } },
  CyclingPower: { sports: ["bike"], fields: { average: "avgPowerWatts", maximum: "maxPowerWatts" }, units: { W: 1, watt: 1, kW: 1000 } },
  ActiveEnergyBurned: { sports: ["run", "bike", "swim"], fields: { sum: "activeEnergyKcal" }, units: { kcal: 1, Cal: 1, cal: 0.001, kJ: 1 / 4.184, J: 1 / 4184 } },
  BasalEnergyBurned: { sports: ["run", "bike", "swim"], fields: { sum: "basalEnergyKcal" }, units: { kcal: 1, Cal: 1, cal: 0.001, kJ: 1 / 4.184, J: 1 / 4184 } },
  StepCount: { sports: ["run"], fields: { sum: "stepCount" }, units: { count: 1 } },
  CyclingCadence: { sports: ["bike"], fields: { average: "avgCadence" }, units: { "count/min": 1 } },
  RunningSpeed: { sports: ["run"], fields: { average: "avgSpeedKmh", maximum: "maxSpeedKmh" }, units: { "m/s": 3.6, "km/hr": 1, "km/h": 1, "mi/hr": 1.609344 } },
  CyclingSpeed: { sports: ["bike"], fields: { average: "avgSpeedKmh", maximum: "maxSpeedKmh" }, units: { "m/s": 3.6, "km/hr": 1, "km/h": 1, "mi/hr": 1.609344 } },
  RunningStrideLength: { sports: ["run"], fields: { average: "runningStrideLengthM" }, units: { m: 1, cm: 0.01, ft: 0.3048 } },
  RunningGroundContactTime: { sports: ["run"], fields: { average: "runningGroundContactTimeMs" }, units: { ms: 1, s: 1000 } },
  RunningVerticalOscillation: { sports: ["run"], fields: { average: "runningVerticalOscillationCm" }, units: { cm: 1, m: 100, mm: 0.1 } },
  SwimmingStrokeCount: { sports: ["swim"], fields: { sum: "swimStrokeCount" }, units: { count: 1 } },
};
const own = <T>(object: Record<string, T>, key: string) => Object.hasOwn(object, key) ? object[key] : undefined;
function assign(metrics: WorkoutMetrics, key: MetricKey, value: number, sport: Sport) {
  if (validWorkoutMetrics({ [key]: value }, sport)) metrics[key] = value;
}
export function workoutStatistics(a: Attributes, sport: Sport): WorkoutMetrics {
  const definition = own(definitions, typeName(a));
  if (!definition?.sports.includes(sport)) return {};
  const factor = own(definition.units, text(a, "unit"));
  const metrics: WorkoutMetrics = {};
  for (const [statistic, field] of Object.entries(definition.fields)) {
    assign(metrics, field, numeric(text(a, statistic)) * (factor ?? NaN), sport);
  }
  return metrics;
}
export function workoutMetadata(a: Attributes, sport: Sport): WorkoutMetrics {
  const key = text(a, "key").replace(/^HK(?=Elevation|LapLength)/, "HKMetadataKey");
  const field = own({ HKMetadataKeyElevationAscended: "elevationM", HKMetadataKeyElevationDescended: "elevationDescentM", HKMetadataKeyLapLength: "poolLengthM" } as const, key);
  if (!field) return {};
  const match = /^([\d.eE+-]+)\s*(m|cm|km|ft|yd)$/.exec(text(a, "value").trim());
  if (!match) return {};
  const factor = own({ m: 1, cm: 0.01, km: 1000, ft: 0.3048, yd: 0.9144 }, match[2]);
  const metrics: WorkoutMetrics = {};
  assign(metrics, field, Number(match[1]) * (factor ?? NaN), sport);
  return metrics;
}

/** Apple exports often keep measurements in standalone Records rather than WorkoutStatistics. */
export function createWorkoutSampleCollector(parseDate: (s: string) => string | undefined) {
  const samples = new Map<string, { start: number; end: number; value: number }[]>();
  const seen = new Set<string>();
  let sorted = false;
  return {
    add(a: Attributes) {
      const type = typeName(a), definition = own(definitions, type);
      if (!definition) return;
      const factor = own(definition.units, text(a, "unit"));
      const value = numeric(text(a, "value")) * (factor ?? NaN);
      const start = Date.parse(parseDate(text(a, "startDate")) ?? "");
      const end = Date.parse(parseDate(text(a, "endDate")) ?? "");
      if (!Number.isFinite(value) || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
      // Validate each sample before aggregation; an invalid outlier cannot contaminate a run.
      if (!definition.sports.some(sport => Object.values(definition.fields).every(field => validWorkoutMetrics({ [field]: value }, sport)))) return;
      const source = text(a, "sourceName").trim() || "Unknown source";
      const key = `${source}\0${type}`, identity = JSON.stringify([key, start, end, value]);
      if (seen.has(identity)) return;
      seen.add(identity);
      const list = samples.get(key) ?? [];
      list.push({ start, end, value }); samples.set(key, list); sorted = false;
    },
    enrich(workouts: Workout[], ends: Map<string, number>) {
      if (!sorted) {
        for (const list of samples.values()) list.sort((a, b) => a.start - b.start || a.end - b.end);
        sorted = true;
      }
      for (const workout of workouts) {
        const start = Date.parse(workout.startDate ?? "");
        const end = ends.get(workout.id) ?? start + workout.durationMin * 60000;
        for (const [type, definition] of Object.entries(definitions)) {
          if (!definition.sports.includes(workout.sport)) continue;
          const list = samples.get(`${workout.sourceName}\0${type}`);
          if (!list) continue;
          let low = 0, high = list.length;
          while (low < high) { const middle = (low + high) >>> 1; if (list[middle].start < start) low = middle + 1; else high = middle; }
          let sum = 0, weighted = 0, weight = 0, min = Infinity, max = -Infinity;
          for (let i = low; i < list.length && list[i].start < end; i++) {
            const sample = list[i];
            // Keep sources and workout windows separate, including cumulative samples at boundaries.
            if (sample.end > end) continue;
            const duration = Math.max(1, sample.end - sample.start);
            sum += sample.value; weighted += sample.value * duration; weight += duration;
            min = Math.min(min, sample.value); max = Math.max(max, sample.value);
          }
          if (!weight) continue;
          for (const [statistic, field] of Object.entries(definition.fields)) {
            if (workout[field] !== undefined) continue; // Prefer explicit workout summaries.
            assign(workout, field, statistic === "sum" ? sum : statistic === "minimum" ? min : statistic === "maximum" ? max : weighted / weight, workout.sport);
          }
        }
        if (workout.sport === "run" && workout.avgCadence === undefined && workout.stepCount !== undefined) {
          assign(workout, "avgCadence", workout.stepCount / workout.durationMin, "run");
        }
      }
    },
  };
}
