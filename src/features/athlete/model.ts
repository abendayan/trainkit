import {validFuelDetail,validFuelDetailUniqueness} from "../../coaching/fueling";
import type {FuelDetail} from "../../coaching/fueling";
import { validateStrengthRoutine,validateStrengthRoutines,validateStrengthLog,validateStrengthProgression } from "../../coaching/strengthTraining";
import type {StrengthRoutine,StrengthSessionLog,StrengthProgressionRecord} from "../../coaching/strengthTraining";
import type { AppState, Sport, Workout } from "../../types";
import { civilDay } from "../../lib/planner";

export interface RaceEvent {
  id: string;
  name: string;
  date: string;
  priority: "A" | "B" | "C";
  sport: Sport | "triathlon";
  distanceKm?: number;
  elevationM?: number;
  notes: string;
  taperNotes: string;
  checklist: string[];
  checked: string[];
  aidStations: string;
}
export interface Equipment {
  id: string;
  name: string;
  kind: "shoes" | "bike" | "trainer" | "other";
  baselineKm: number;
  workoutIds: string[];
  serviceEveryKm?: number;
  lastServiceKm: number;
  calibrationDate?: string;
  calibrationEveryDays?: number;
}
export interface StrengthBooking {
  id: string;
  date: string;
  durationMin: number;
  status: "planned" | "done" | "skipped";
  routineId: "nhs-foundations" | "custom-strength";
  /** Frozen user-authored prescription; editing a routine never rewrites a booking. */
  routine?: StrengthRoutine;
  log?: StrengthSessionLog;
  progression?: StrengthProgressionRecord[];
}
export interface FuelEntry {
  /** Optional structured record; legacy unscoped notes remain unchanged. */
  detail?: FuelDetail;
  id: string;
  date: string;
  sessionId?: string;
  workoutId?: string;
  kind: "plan" | "actual";
  foods: string;
  carbsG?: number;
  fluidMl?: number;
  durationMin?: number;
  tolerance?: number;
  notes: string;
}
export interface ContextEntry {
  id: string;
  date: string;
  kind: "illness" | "travel" | "cycle" | "return" | "other";
  notes: string;
}
export interface AthleteState {
  events: RaceEvent[];
  equipment: Equipment[];
  strength: StrengthBooking[];
  strengthRoutines?: StrengthRoutine[];
  fuel: FuelEntry[];
  context: ContextEntry[];
  weeklyGoalMin?: number;
  reviewNotes?: Record<string, string>;
  reminder?: "off" | "calendar";
}
export const emptyAthlete = (): AthleteState => ({
  events: [],
  equipment: [],
  strength: [],
  fuel: [],
  context: [],
});
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 10000): v is string =>
  typeof v === "string" && v.length <= max;
const number = (v: unknown, max: number, min = 0): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const date = (v: unknown): v is string =>
  typeof v === "string" && civilDay(v) !== null;
const optional = (v: unknown, check: (v: unknown) => boolean) =>
  v === undefined || check(v);
const choice = (v: unknown, values: readonly string[]) =>
  typeof v === "string" && values.includes(v);
function array(
  v: unknown,
  check: (v: Record<string, unknown>) => boolean,
): boolean {
  return (
    Array.isArray(v) &&
    v.length <= 10000 &&
    v.every((x) => object(x) && text(x.id, 200) && x.id && check(x)) &&
    new Set(v.map((x) => x.id)).size === v.length
  );
}
const strings = (v: unknown, max = 1000) =>
  Array.isArray(v) && v.length <= max && v.every((x) => text(x, 1000));
export function validateAthlete(v: unknown): v is AthleteState {
  return (
    object(v) &&
    array(
      v.events,
      (e) =>
        text(e.name, 300) &&
        !!e.name &&
        date(e.date) &&
        choice(e.priority, ["A", "B", "C"]) &&
        choice(e.sport, ["run", "bike", "swim", "triathlon"]) &&
        optional(e.distanceKm, (x) => number(x, 10000)) &&
        optional(e.elevationM, (x) => number(x, 100000)) &&
        text(e.notes) &&
        text(e.taperNotes) &&
        strings(e.checklist, 100) &&
        strings(e.checked, 100) &&
        (e.checked as string[]).every((x) =>
          (e.checklist as string[]).includes(x),
        ) &&
        text(e.aidStations),
    ) &&
    array(
      v.equipment,
      (e) =>
        text(e.name, 300) &&
        !!e.name &&
        choice(e.kind, ["shoes", "bike", "trainer", "other"]) &&
        number(e.baselineKm, 1000000) &&
        number(e.lastServiceKm, 1000000) &&
        strings(e.workoutIds, 100000) &&
        new Set(e.workoutIds as string[]).size ===
          (e.workoutIds as string[]).length &&
        optional(e.serviceEveryKm, (x) => number(x, 100000, 1)) &&
        optional(e.calibrationDate, date) &&
        optional(e.calibrationEveryDays, (x) => number(x, 3650, 1)),
    ) &&
    array(
      v.strength,
      (s) =>
        date(s.date) &&
        number(s.durationMin, 1440, 1) &&
        choice(s.status, ["planned", "done", "skipped"]) &&
        (s.routineId === "nhs-foundations"?s.routine===undefined&&s.log===undefined&&s.progression===undefined:
          s.routineId==="custom-strength"&&validateStrengthRoutine(s.routine)&&
          (s.log===undefined||s.status==="done"&&validateStrengthLog(s.log,s.routine))&&
          (s.progression===undefined||validateStrengthProgression(s.progression,s.routine))),
    ) &&
    optional(v.strengthRoutines,validateStrengthRoutines) &&
    array(
      v.fuel,
      (f) =>
        date(f.date) &&
        choice(f.kind, ["plan", "actual"]) &&
        text(f.foods, 3000) &&
        text(f.notes) &&
        optional(f.sessionId, (x) => text(x, 500)) &&
        optional(f.workoutId, (x) => text(x, 200)) &&
        optional(f.carbsG, (x) => number(x, 3000)) &&
        optional(f.fluidMl, (x) => number(x, 30000)) &&
        optional(f.durationMin, (x) => number(x, 10080, 1)) &&
        optional(f.tolerance, (x) => number(x, 5, 1) && Number.isInteger(x)) &&
        (f.detail===undefined||validFuelDetail(f)),
    ) &&
    validFuelDetailUniqueness(v.fuel) &&
    array(
      v.context,
      (c) =>
        date(c.date) &&
        choice(c.kind, ["illness", "travel", "cycle", "return", "other"]) &&
        text(c.notes),
    ) &&
    optional(v.weeklyGoalMin, (x) => number(x, 10080)) &&
    optional(v.reminder, (x) => x === "off" || x === "calendar") &&
    optional(
      v.reviewNotes,
      (x) =>
        object(x) &&
        Object.keys(x).length <= 10000 &&
        Object.entries(x).every(([key, value]) => date(key) && text(value)),
    )
  );
}
export function equipmentDistance(
  item: Equipment,
  workouts: Workout[],
): { km: number; unknown: number } {
  const selected = workouts.filter((w) => item.workoutIds.includes(w.id));
  return {
    km: item.baselineKm + selected.reduce((n, w) => n + (w.distanceKm ?? 0), 0),
    unknown: selected.filter((w) => w.distanceKm === undefined).length,
  };
}
export const raceChecklist = [
  "Confirm start time, route and cut-offs",
  "Travel, parking and accommodation",
  "Collect bib and timing chip",
  "Rehearse shoes, clothing and equipment",
  "Pack practiced food and drink",
  "Check weather and mandatory kit",
  "Write pacing and effort notes",
  "Arrange emergency contact",
];
export function weeklyReview(state: AppState, week: string) {
  const start = civilDay(week);
  const end =
    start === null
      ? ""
      : new Date(start + 6 * 86400000).toISOString().slice(0, 10);
  const excluded = new Set(state.insights?.excludedWorkoutIds ?? []);
  const workouts = state.workouts.filter(
    (w) => w.date >= week && w.date <= end && !excluded.has(w.id),
  );
  return {
    sessions: workouts.length,
    minutes: workouts.reduce((n, w) => n + w.durationMin, 0),
    activeDays: new Set(workouts.map((w) => w.date)).size,
    strength: (state.athlete?.strength ?? [])
      .filter((s) => s.date >= week && s.date <= end && s.status === "done")
      .reduce((n, s) => n + s.durationMin, 0),
    checkins: state.checkIns.filter((c) => c.date >= week && c.date <= end)
      .length,
  };
}
