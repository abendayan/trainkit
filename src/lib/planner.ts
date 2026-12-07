import {normalizeExplPlanDistances} from "./explDistance";
import { plans } from "../data/plans";
import type {
  Enrollment,
  PlanDefinition,
  ScheduledSession,
  SessionOverride,
} from "../types";

// Civil dates are represented as UTC days for arithmetic only. We never parse a
// local calendar day as an instant, so DST and the browser timezone cannot shift it.
const DAY = 86_400_000;
export function civilDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2200) return null;
  const stamp = Date.UTC(year, month - 1, day);
  return new Date(stamp).toISOString().slice(0, 10) === value ? stamp : null;
}
export function dateString(stamp: number): string {
  return new Date(stamp).toISOString().slice(0, 10);
}
export type PlanDateAnchor = "start" | "race" | "final";
export function planStartDate(
  plan: PlanDefinition,
  selectedDate: string,
  anchor: PlanDateAnchor,
): string {
  const target = civilDay(selectedDate);
  if (target === null)
    throw new Error("Choose a valid date between 1900 and 2200.");
  if (anchor === "start") return selectedDate;
  if (plan.calendarMode !== "fixed" || !plan.totalDays)
    throw new Error("This plan uses a start date and your chosen weekdays.");
  const offset =
    anchor === "race"
      ? (plan.goalDayOffset ?? plan.totalDays - 1)
      : plan.totalDays - 1;
  if (!Number.isInteger(offset) || offset < 0 || offset >= plan.totalDays)
    throw new Error("This plan has an invalid date anchor.");
  const start = dateString(target - offset * DAY);
  if (civilDay(start) === null)
    throw new Error(
      "The full plan would begin outside the supported date range.",
    );
  return start;
}

function planFor(
  id: string,
  customPlans: PlanDefinition[] = [],
): PlanDefinition | undefined {
  const plan=[...plans,...customPlans].find(p=>p.id===id);
  return plan?normalizeExplPlanDistances(plan):undefined;
}

export function validateEnrollment(
  planId: string,
  startDate: string,
  trainingDays: number[],
  customPlans: PlanDefinition[] = [],
): string | null {
  const plan = planFor(planId, customPlans);
  if (!plan) return "Choose a published plan.";
  if (civilDay(startDate) === null)
    return "Choose a valid start date between 1900 and 2200.";
  if (
    !Array.isArray(trainingDays) ||
    trainingDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    return "Training days must be weekdays from Sunday (0) to Saturday (6).";
  }
  if (new Set(trainingDays).size !== trainingDays.length)
    return "Choose each weekday only once.";
  if (plan.calendarMode === "fixed") return null;
  if (plan.id === "bc-sofa50") {
    if (trainingDays.length < 4)
      return "Choose at least four available days: the final cycling week has four rides.";
  } else if (customPlans.some((item) => item.id === planId)) {
    if (trainingDays.length < plan.sessionsPerWeek)
      return `Choose at least ${plan.sessionsPerWeek} available days for this personal plan.`;
  } else if (trainingDays.length !== plan.sessionsPerWeek) {
    return `Choose exactly ${plan.sessionsPerWeek} training days for this plan.`;
  }
  if (plan.id === "nhs-c25k") {
    const days = [...trainingDays].sort((a, b) => a - b);
    if (
      days.some((day, i) => (days[(i + 1) % days.length] - day + 7) % 7 < 2)
    ) {
      return "Keep at least one rest day between runs, including across the end of the week.";
    }
  }
  return null;
}

export function createEnrollment(
  planId: string,
  startDate: string,
  trainingDays: number[],
  customPlans: PlanDefinition[] = [],
): Enrollment {
  const error = validateEnrollment(
    planId,
    startDate,
    trainingDays,
    customPlans,
  );
  if (error) throw new Error(error);
  return {
    id: globalThis.crypto.randomUUID(),
    planId,
    startDate,
    trainingDays: [...trainingDays].sort((a, b) => a - b),
    createdAt: new Date().toISOString(),
  };
}

function weekDates(
  start: number,
  week: number,
  trainingDays: number[],
): number[] {
  const first = start + (week - 1) * 7 * DAY;
  return Array.from({ length: 7 }, (_, i) => first + i * DAY).filter((stamp) =>
    trainingDays.includes(new Date(stamp).getUTCDay()),
  );
}

export function buildSchedule(
  enrollments: Enrollment[],
  overrides: Record<string, SessionOverride>,
  customPlans: PlanDefinition[] = [],
): ScheduledSession[] {
  const schedule: ScheduledSession[] = [];
  const enrollmentIds = new Set<string>();
  for (const enrollment of enrollments) {
    // Imported/backed-up state can contain stale plan IDs or invalid enrolments.
    // Do not produce partial, duplicated, or misleading schedules from those.
    if (
      enrollmentIds.has(enrollment.id) ||
      validateEnrollment(
        enrollment.planId,
        enrollment.startDate,
        enrollment.trainingDays,
        customPlans,
      )
    )
      continue;
    enrollmentIds.add(enrollment.id);
    const plan = planFor(enrollment.planId, customPlans)!;
    if (!Array.isArray(plan.sessions)) continue;
    const continuation = enrollment.continueFrom;
    if (
      continuation !== undefined &&
      (!continuation ||
        typeof continuation.templateId !== "string" ||
        civilDay(continuation.date) === null ||
        plan.mode !== "embedded" ||
        plan.progression === "skills")
    )
      continue;
    const enrollmentSchedule: ScheduledSession[] = [];
    let continuationIndex = -1;
    const start = civilDay(enrollment.startDate)!;
    const usedTemplates = new Set<string>();
    const usedSlots = new Set<string>();
    let nextSkillDate = weekDates(start, 1, enrollment.trainingDays)[0];
    let activeSkillShown = false;
    for (const template of plan.sessions) {
      if (!template || typeof template.id !== "string" || !template.id.trim()) continue;
      const slot = `${template.week}:${plan.calendarMode === "fixed" ? template.dayOffset : template.sequence}${plan.multiSport ? `:${template.sequence}` : ""}`;
      if (
        !Number.isInteger(template.week) ||
        template.week < 1 ||
        template.week > plan.weeks ||
        !Number.isInteger(template.sequence) ||
        template.sequence < 1 ||
        usedTemplates.has(template.id) ||
        usedSlots.has(slot)
      )
        continue;
      let selectedDate: number | undefined;
      if (plan.progression === "skills") {
        selectedDate = nextSkillDate;
      } else if (plan.calendarMode === "fixed") {
        if (
          !Number.isInteger(template.dayOffset) ||
          template.dayOffset! < 0 ||
          template.dayOffset! > 6
        )
          continue;
        const offset = (template.week - 1) * 7 + template.dayOffset!;
        if (plan.totalDays !== undefined && offset >= plan.totalDays) continue;
        selectedDate = start + offset * DAY;
      } else {
        let dates = weekDates(start, template.week, enrollment.trainingDays);
        if (plan.id === "bc-sofa50") {
          dates =
            template.week === 8
              ? [
                  dates[0],
                  dates[1],
                  dates[dates.length - 2],
                  dates[dates.length - 1],
                ]
              : [dates[0], dates[1], dates[dates.length - 1]];
        }
        selectedDate = dates[template.sequence - 1];
      }
      if (selectedDate === undefined) continue;
      usedTemplates.add(template.id);
      usedSlots.add(slot);
      const id = `${enrollment.id}:${template.id}`;
      const originalDate = dateString(selectedDate);
      if (civilDay(originalDate) === null) continue;
      if (continuation?.templateId === template.id && continuation.date === originalDate)
        continuationIndex = enrollmentSchedule.length;
      const override = overrides[id];
      const validDate =
        override?.date && civilDay(override.date) !== null
          ? override.date
          : undefined;
      const validMinutes =
        typeof override?.durationMin === "number" &&
        Number.isFinite(override.durationMin) &&
        override.durationMin > 0
          ? override.durationMin
          : undefined;
      const status =
        override?.status === "done" || override?.status === "skipped"
          ? override.status
          : "planned";
      // A lesson booking never advances the learner. Keep the first unfinished
      // skill active until instructor-reviewed completion. Preserve any later
      // completed history if the learner reopens an earlier skill.
      if (
        plan.progression === "skills" &&
        activeSkillShown &&
        status !== "done"
      )
        continue;
      const modified =
        (validDate !== undefined && validDate !== originalDate) ||
        (validMinutes !== undefined && validMinutes !== template.durationMin);
      enrollmentSchedule.push({
        ...template,
        id,
        enrollmentId: enrollment.id,
        templateId: template.id,
        sport: template.sport ?? plan.sport,
        ...(plan.progression ? { progression: plan.progression } : {}),
        date: validDate ?? originalDate,
        status,
        ...(validMinutes === undefined ? {} : { durationMin: validMinutes }),
        ...(modified ? { modified: true } : {}),
      });
      if (plan.progression === "skills") {
        if (status !== "done") activeSkillShown = true;
        // One provisional booking on the same weekday after the last lesson;
        // the learner can move or repeat it. This is not a teaching deadline.
        nextSkillDate = Math.max(
          nextSkillDate,
          civilDay(validDate ?? originalDate)! + 7 * DAY,
        );
      }
    }
    // The boundary follows accepted source order, including linked sessions on
    // one day. Moving a calendar booking cannot change which source work is prior.
    if (continuation) {
      if (continuationIndex < 0) continue;
      for (let i = 0; i < continuationIndex; i++)
        enrollmentSchedule[i].beforeContinuation = true;
    }
    schedule.push(...enrollmentSchedule);
  }
  return schedule.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
}
