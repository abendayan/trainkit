import type { Enrollment, PlanDefinition, PlanTemplate } from "../types";
import { explPrescription } from "../coaching/prescriptions";
import {milesToKm} from "./distanceUnits";
import {normalizeExplPlanDistances} from "./explDistance";

const SOURCE = "https://www.expl.space/plan";
const filename = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,150}\.json$/.test(value);
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const safeDay = (value: string): number | undefined => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2200) return;
  const stamp = Date.UTC(year, month - 1, day);
  if (new Date(stamp).toISOString().slice(0, 10) === value) return stamp;
};
async function getJson(file: string, signal?: AbortSignal): Promise<unknown> {
  if (!filename(file)) throw new Error("Invalid EXPL file name.");
  const response = await fetch(`/api/expl?file=${encodeURIComponent(file)}`, {
    signal,
  });
  if (!response.ok)
    throw new Error(`EXPL could not be loaded (${response.status}).`);
  const text = await response.text();
  if (text.length > 5_000_000)
    throw new Error("The EXPL response is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("EXPL returned invalid JSON.");
  }
}
export async function fetchExplCatalog(
  signal?: AbortSignal,
): Promise<{ name: string; file: string }[]> {
  const data = await getJson("plans.json", signal);
  if (
    !object(data) ||
    !Array.isArray(data.plans) ||
    data.plans.length > 1000 ||
    data.plans.some(
      (entry: unknown) =>
        !object(entry) ||
        typeof entry.name !== "string" ||
        !entry.name.trim() ||
        entry.name.length > 300 ||
        !filename(entry.file) ||
        entry.file === "plans.json",
    )
  )
    throw new Error("The EXPL catalog has an unsupported format.");
  return data.plans.map((entry: { name: string; file: string }) => ({
    name: entry.name,
    file: entry.file,
  }));
}

/** Whitelist EXPL's numeric unit conversions; unknown expressions stay visible. */
function renderDescription(description: string): {
  text: string;
  unknown: boolean;
} {
  let unknown = false;
  const text = description.replace(
    /\[\[([\s\S]*?)\]\]/g,
    (full, expression: string) => {
      const inner = expression.trim();
      if (inner === "units") return "km";
      const match =
        /^(\d+(?:\.\d+)?)\s*\*\s*multiplier\s*\|\s*number\s*:\s*([0-3])$/.exec(
          inner,
        );
      if (match)
        return milesToKm(Number(match[1])).toFixed(Math.max(1, Number(match[2])));
      unknown = true;
      return full;
    },
  );
  return { text, unknown };
}

/** Convert source workout facts to a fixed schedule without generating IDs or dates. */
export function buildExplPlan(
  data: unknown,
  title: string,
  sourceFile: string,
  id: string,
  dateAnchor: "race" | "final" = "race",
): PlanDefinition {
  if (!filename(sourceFile) || sourceFile === "plans.json")
    throw new Error("Choose a valid EXPL plan.");
  if (typeof title !== "string" || !title.trim() || title.trim().length > 300)
    throw new Error("Give the plan a valid title.");
  if (!object(data) || !Array.isArray(data.workouts) || data.workouts.length < 1 || data.workouts.length > 728)
    throw new Error("The EXPL plan has an unsupported number of days.");
  if (dateAnchor !== "race" && dateAnchor !== "final")
    throw new Error("Choose a valid date anchor.");
  // EXPL sometimes puts recovery after the goal event. Use the last explicit
  // goal marker; plans without one anchor their last day instead.
  const goalIndex = data.workouts.reduce(
    (found: number, item: unknown, index: number) =>
      object(item) &&
      typeof item.description === "string" &&
      /\bgoal\s+(?:race|marathon|half)|\bgoal\s+.*\brace/i.test(
        item.description,
      )
        ? index
        : found,
    -1,
  );
  const goalMatched = dateAnchor === "race" && goalIndex >= 0;
  let hasUnknown = false;
  const counts = new Map<number, number>();
  const sessions: (PlanTemplate & { dayOffset: number })[] = [];
  data.workouts.forEach((item: unknown, index: number) => {
    if (
      !object(item) ||
      typeof item.description !== "string" ||
      !item.description.trim() ||
      item.description.length > 9000 ||
      typeof item.totalDistance !== "number" ||
      !Number.isFinite(item.totalDistance) ||
      item.totalDistance < 0 ||
      item.totalDistance > 1000
    )
      throw new Error(`EXPL day ${index + 1} has invalid details or distance.`);
    const description = item.description.trim();
    if (
      item.totalDistance === 0 &&
      /^(?:rest(?:\s+or\s+cross[- ]train(?:ing)?)?|off:\s*crosstrain\s*\/\s*strength\s+ok)[.! ]*$/i.test(description)
    )
      return;
    const rendered = renderDescription(description);
    hasUnknown ||= rendered.unknown;
    const week = Math.floor(index / 7) + 1,
      sequence = (counts.get(week) ?? 0) + 1;
    counts.set(week, sequence);
    const combined = /\bam\b/i.test(description) && /\bpm\b/i.test(description);
    const detail = `${rendered.text}${combined ? " (Day total; see full details.)" : ""}`;
    const prescription = combined || rendered.unknown ? undefined : explPrescription(description, item.totalDistance);
    sessions.push({
      id: `day-${index + 1}`,
      week,
      sequence,
      dayOffset: index % 7,
      title: combined
        ? "Day total; see full details"
        : rendered.text.slice(0, 120),
      detail,
      sourceUrl: SOURCE,
      ...(prescription ? { prescription } : {}),
      ...(item.totalDistance > 0
        ? { distanceKm: milesToKm(item.totalDistance) }
        : {}),
    });
  });
  if (!sessions.length)
    throw new Error("This EXPL plan contains no training sessions.");
  const plan: PlanDefinition & { calendarMode: "fixed"; totalDays: number } = {
    id,
    sport: "run",
    title: title.trim(),
    provider: "EXPL.SPACE",
    weeks: Math.ceil(data.workouts.length / 7),
    sessionsPerWeek: Math.max(...counts.values()),
    summary: goalMatched
      ? "Imported EXPL.SPACE daily schedule anchored to the goal event."
      : "Imported EXPL.SPACE daily schedule anchored to its final day.",
    prerequisite:
      "Consult the original training book or source for experience requirements, instructions and context.",
    sourceUrl: SOURCE,
    sourceNote: `Imported from EXPL.SPACE (${sourceFile}); ${goalMatched ? "the selected date is the goal event" : "the selected date is the final source day"}. Daily timing follows the original sequence. Distances converted from miles to kilometres.${hasUnknown ? " Some source expressions could not be converted and are shown as written; consult EXPL for details." : ""}`,
    attribution: "EXPL.SPACE; consult the original author and publication.",
    mode: "embedded",
    calendarMode: "fixed",
    totalDays: data.workouts.length,
    ...(goalIndex >= 0 ? { goalDayOffset: goalIndex } : {}),
    sessions,
  };
  return normalizeExplPlanDistances(plan);
}

/** Build a personal fixed schedule and anchor its date. */
export function parseExplPlan(
  data: unknown,
  title: string,
  sourceFile: string,
  raceDate: string,
  dateAnchor: "race" | "final" = "race",
): { plan: PlanDefinition; enrollment: Enrollment } {
  const race = safeDay(raceDate);
  if (race === undefined)
    throw new Error("Choose a valid race date between 1900 and 2200.");
  const id = `personal-expl-${crypto.randomUUID()}`;
  const plan = buildExplPlan(data, title, sourceFile, id, dateAnchor);
  const anchorIndex = dateAnchor === "race" && plan.goalDayOffset !== undefined
    ? plan.goalDayOffset : plan.totalDays! - 1;
  const startDate = new Date(race - anchorIndex * 86_400_000).toISOString().slice(0, 10);
  if (safeDay(startDate) === undefined)
    throw new Error("The plan start date is outside the supported range.");
  return { plan, enrollment: { id: crypto.randomUUID(), planId: id, startDate, trainingDays: [], createdAt: new Date().toISOString() } };
}
export async function importExplPlan(
  file: string,
  title: string,
  raceDate: string,
  signal?: AbortSignal,
  dateAnchor: "race" | "final" = "race",
): Promise<{ plan: PlanDefinition; enrollment: Enrollment }> {
  if (!filename(file) || file === "plans.json")
    throw new Error("Choose a valid EXPL plan.");
  return parseExplPlan(
    await getJson(file, signal),
    title,
    file,
    raceDate,
    dateAnchor,
  );
}
