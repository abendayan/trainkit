import {METRES_PER_MILE,milesToKm} from "../lib/distanceUnits";

/** Source-preserving, versioned workout prescriptions. No target is inferred
 * from an athlete's observed pace or an unspecified publisher instruction. */
export const purposes = ["recovery", "easy", "aerobic", "medium-long", "long", "threshold", "marathon-pace", "vo2max", "strides", "run-walk", "intervals", "race", "technique", "other"] as const;
export type WorkoutPurpose = typeof purposes[number];
export type WorkoutTarget =
  | { kind: "effort"; effort: "comfortable" | "recovery" | "easy" | "aerobic" | "strides" }
  | { kind: "race-pace"; distancesM: number[] }
  | { kind: "pace" | "heart-rate" | "power" | "rpe"; min: number; max: number };
export interface WorkoutBlock {
  role: "warmup" | "main" | "quality" | "recovery" | "cooldown";
  movement: "run" | "walk" | "bike" | "swim";
  distanceM?: number;
  durationSec?: number;
  target?: WorkoutTarget;
  repetitions?: number;
  between?: { movement: "run" | "walk" | "bike" | "swim"; durationSec?: number; distanceM?: number; workTimeFraction?: { min: number; max: number } };
}
export interface WorkoutPrescription {
  version: 1;
  purpose: WorkoutPurpose;
  /** Within-session blocks have known volume but unknown positions. */
  layout: "ordered" | "within-session";
  coverage: "complete" | "partial";
  provenance: "published" | "athlete";
  blocks: WorkoutBlock[];
}
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const oneOf = (v: unknown, options: readonly string[]) => typeof v === "string" && options.includes(v);
const bounded = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);
const movement = (v: unknown) => oneOf(v, ["run", "walk", "bike", "swim"]);
const measure = (v: Record<string, unknown>) => optional(v.distanceM, x => bounded(x, 0.001, 10_000_000)) && optional(v.durationSec, x => bounded(x, 0.001, 604800));
const hasMeasure = (v: Record<string, unknown>) => v.distanceM !== undefined || v.durationSec !== undefined;
function target(v: unknown): boolean {
  if (!obj(v)) return false;
  if (v.kind === "effort") return oneOf(v.effort, ["comfortable", "recovery", "easy", "aerobic", "strides"]);
  if (v.kind === "race-pace") return Array.isArray(v.distancesM) && v.distancesM.length >= 1 && v.distancesM.length <= 2 && v.distancesM.every(d => bounded(d, 100, 1_000_000)) && (v.distancesM.length === 1 || v.distancesM[0] < v.distancesM[1]);
  const range = v.kind === "pace" ? [1, 100000] : v.kind === "heart-rate" ? [20, 250] : v.kind === "power" ? [0, 5000] : v.kind === "rpe" ? [0, 10] : undefined;
  return !!range && bounded(v.min, range[0], range[1]) && bounded(v.max, range[0], range[1]) && v.min <= v.max;
}
function block(v: unknown): boolean {
  if (!obj(v) || !oneOf(v.role, ["warmup", "main", "quality", "recovery", "cooldown"]) || !movement(v.movement) || !measure(v) || !hasMeasure(v) || !optional(v.target, target) || !optional(v.repetitions, x => bounded(x, 2, 500) && Number.isInteger(x))) return false;
  if (v.between === undefined) return true;
  const b = v.between;
  if (v.repetitions === undefined || !obj(b) || !movement(b.movement) || !measure(b)) return false;
  if (b.workTimeFraction === undefined) return hasMeasure(b);
  const f = b.workTimeFraction;
  return !hasMeasure(b) && obj(f) && bounded(f.min, 0.01, 10) && bounded(f.max, 0.01, 10) && f.min <= f.max;
}
/** Returns only known totals; never counts a recovery after the final repetition. */
export function knownPrescriptionTotals(p: WorkoutPrescription) {
  let distanceM = 0, durationSec = 0, distanceComplete = p.coverage === "complete", durationComplete = distanceComplete;
  for (const b of p.blocks) {
    const reps = b.repetitions ?? 1;
    distanceM += (b.distanceM ?? 0) * reps;
    durationSec += (b.durationSec ?? 0) * reps;
    distanceComplete &&= b.distanceM !== undefined;
    durationComplete &&= b.durationSec !== undefined;
    if (b.between) {
      distanceM += (b.between.distanceM ?? 0) * (reps - 1);
      durationSec += (b.between.durationSec ?? 0) * (reps - 1);
      distanceComplete &&= b.between.distanceM !== undefined;
      durationComplete &&= b.between.durationSec !== undefined;
    } else if (reps > 1) {
      // Repeated blocks may omit the rest prescription; don't claim a full total.
      distanceComplete = durationComplete = false;
    }
  }
  return { distanceM, durationSec, distanceComplete, durationComplete };
}
export function validatePrescription(v: unknown, expected?: { distanceKm?: number; durationMin?: number }): v is WorkoutPrescription {
  if (!obj(v) || v.version !== 1 || !oneOf(v.purpose, purposes) || !oneOf(v.layout, ["ordered", "within-session"]) || !oneOf(v.coverage, ["complete", "partial"]) || !oneOf(v.provenance, ["published", "athlete"]) || (v.coverage === "complete" && v.layout !== "ordered") || !Array.isArray(v.blocks) || !v.blocks.length || v.blocks.length > 500 || !v.blocks.every(block)) return false;
  const totals = knownPrescriptionTotals(v as unknown as WorkoutPrescription);
  const fits = (known: number, complete: boolean, total: number | undefined) => total === undefined || (known <= total + 0.01 && (!complete || Math.abs(known - total) <= 0.01));
  return fits(totals.distanceM, totals.distanceComplete, expected?.distanceKm === undefined ? undefined : expected.distanceKm * 1000) && fits(totals.durationSec, totals.durationComplete, expected?.durationMin === undefined ? undefined : expected.durationMin * 60);
}

// EXPL's reviewed Pfitzinger/Hansons-style grammar uses original miles. Parse
// exact source expressions before display rounding, never arbitrary expressions.
const miles = String.raw`\[\[\s*(\d+(?:\.\d+)?)\s*\*\s*multiplier\s*\|\s*number\s*:\s*[0-3]\s*\]\]\s*\[\[\s*units\s*\]\]`;
const exact = (pattern: string) => new RegExp("^" + pattern + "$", "i");
const metres = (n: string) => Number(n) * METRES_PER_MILE;
const effort = (value: "recovery" | "easy" | "aerobic" | "strides"): WorkoutTarget => ({ kind: "effort", effort: value });
export function explPrescription(description: string, totalMiles: number): WorkoutPrescription | undefined {
  if (!bounded(totalMiles, 0.001, 1000) || description.length > 9000) return;
  const text = description.trim();
  let result: WorkoutPrescription | undefined;
  const make = (purpose: WorkoutPurpose, blocks: WorkoutBlock[], coverage: "complete" | "partial" = "partial"): WorkoutPrescription => ({ version: 1, purpose, blocks, coverage, provenance: "published", layout: coverage === "complete" ? "ordered" : "within-session" });
  const totalMatches = (n: string) => Math.abs(Number(n) - totalMiles) < 1e-6;
  let m = exact(String.raw`(Lactate threshold|Marathon pace run)\s+${miles}\s+w/\s+${miles}\s+@\s+(15K to half marathon(?: race)? pace|marathon race pace)`).exec(text);
  if (m && totalMatches(m[2])) {
    const threshold = m[1].toLowerCase() === "lactate threshold";
    if (threshold !== /^15k/i.test(m[4])) return;
    result = make(threshold ? "threshold" : "marathon-pace", [{ role: "quality", movement: "run", distanceM: metres(m[3]), target: { kind: "race-pace", distancesM: threshold ? [15000, 21097.5] : [42195] } }]);
  } else if ((m = exact(String.raw`(General aerobic|Recovery)\s*\+\s*speed\s+${miles}\s+w/\s+(\d+)\s*x\s*(\d+)\s*m\s+strides`).exec(text)) && totalMatches(m[2])) {
    result = make("strides", [{ role: "quality", movement: "run", repetitions: Number(m[3]), distanceM: Number(m[4]), target: effort("strides") }]);
  } else if ((m = exact(String.raw`VO2Max\s+${miles}\s+w/\s+(\d+)\s*x\s*([\d,]+)\s*m\s*@\s*5K race pace;\s*jog\s+(\d+)\s+to\s+(\d+)% interval time between`).exec(text)) && totalMatches(m[1])) {
    result = make("vo2max", [{ role: "quality", movement: "run", repetitions: Number(m[2]), distanceM: Number(m[3].replace(/,/g, "")), target: { kind: "race-pace", distancesM: [5000] }, between: { movement: "run", workTimeFraction: { min: Number(m[4]) / 100, max: Number(m[5]) / 100 } } }]);
  } else if ((m = exact(String.raw`(Recovery|General aerobic|Easy|Medium-long run|Long run)(?:\s+${miles})?`).exec(text)) && (!m[2] || totalMatches(m[2]))) {
    const name = m[1].toLowerCase();
    const purpose = name === "recovery" ? "recovery" : name === "easy" ? "easy" : name === "medium-long run" ? "medium-long" : name === "long run" ? "long" : "aerobic";
    result = make(purpose, [{ role: "main", movement: "run", distanceM: totalMiles * METRES_PER_MILE, ...(purpose === "recovery" || purpose === "easy" || purpose === "aerobic" ? { target: effort(purpose) } : {}) }], "complete");
  }
  return result && validatePrescription(result, { distanceKm: milesToKm(totalMiles) }) ? result : undefined;
}
