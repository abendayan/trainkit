import type { PlanDefinition } from "../types";
/** A deterministic content identifier, not a publisher edition or security hash. */
export function planContentId(plan: PlanDefinition): string {
  const content = JSON.stringify([
    plan.id,
    plan.prerequisite,
    plan.sourceUrl,
    plan.sourceNote,
    plan.calendarMode,
    plan.totalDays,
    plan.goalDayOffset,
    plan.progression,
    plan.sessions,
  ]);
  let hash = 2166136261;
  for (let i = 0; i < content.length; i++)
    hash = Math.imul(hash ^ content.charCodeAt(i), 16777619);
  return `TK-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
