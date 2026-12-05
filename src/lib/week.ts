import { civilDay, dateString } from "./planner";

/** Calendar grouping only; source-plan week numbers and dates stay unchanged. */
export function getWeekStart(day: string, weekStartsOn: 0 | 1 = 1): string {
  const stamp = civilDay(day);
  if (stamp === null) return "";
  const offset = (new Date(stamp).getUTCDay() - weekStartsOn + 7) % 7;
  return dateString(stamp - offset * 86_400_000);
}

/** JavaScript weekday identities in the user's display order. */
export function orderedWeekdays(weekStartsOn: 0 | 1 = 1): number[] {
  return Array.from({ length: 7 }, (_, offset) => (weekStartsOn + offset) % 7);
}
