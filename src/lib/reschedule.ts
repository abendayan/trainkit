import type { ScheduledSession } from "../types";
import { civilDay, dateString } from "./planner";
import { getWeekStart } from "./week";

const DAY = 86_400_000;
const weekday = (stamp: number) => new Date(stamp).getUTCDay();

export interface DaySwapChange {
  id: string;
  title: string;
  from: string;
  to: string;
}
export interface DaySwapOptions {
  fromDay: number;
  toDay: number;
  effectiveFrom: string;
  today: string;
  scope: "week" | "future";
  keepRaces: boolean;
  weekStartsOn?: 0 | 1;
}
export interface DaySwapPreview {
  changes: DaySwapChange[];
  warnings: string[];
  skippedWeeks: string[];
}

// Use explicit event titles, not mentions of race nutrition or goal pace in
// workout guidance. Source instructions themselves never change.
function isRace(session: ScheduledSession) {
  return /\bgoal\s+(?:race|marathon|half)|\brace\s+day\b|\btune[- ]?up\s+race\b|^(?:\d+(?:\.\d+)?\s*(?:k|km|mi|miles?)?\s*[-:]?\s*)?(?:(?:half[- ]?)?marathon\s+)?race(?:[!:.]|$)/i.test(
    session.title,
  );
}
function adjacentRunPairs(sessions: ScheduledSession[]) {
  const runs = sessions
    .filter((s) =>
      s.sport === "run" &&
      s.status !== "skipped" &&
      !(s.beforeContinuation && s.status === "planned"),
    )
    .map((s) => ({ id: s.id, stamp: civilDay(s.date) }))
    .filter((s): s is { id: string; stamp: number } => s.stamp !== null)
    .sort((a, b) => a.stamp - b.stamp);
  const pairs = new Set<string>();
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].stamp - runs[i - 1].stamp === DAY)
      pairs.add([runs[i - 1].id, runs[i].id].sort().join("\0"));
  }
  return pairs;
}

/** Swap the two calendar weekdays atomically within each selected calendar week.
 * Existing date overrides are the starting point. Applying the returned dates
 * to the same IDs preserves durations, statuses, source guidance and backups.
 */
export function previewWeekdaySwap(
  schedule: ScheduledSession[],
  enrollmentId: string,
  options: DaySwapOptions,
): DaySwapPreview {
  const result: DaySwapPreview = {
    changes: [],
    warnings: [],
    skippedWeeks: [],
  };
  const { fromDay, toDay, effectiveFrom, today, scope, keepRaces } = options;
  if (
    ![fromDay, toDay].every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    fromDay === toDay
  ) {
    result.warnings.push("Choose two different weekdays.");
    return result;
  }
  const from = civilDay(effectiveFrom),
    now = civilDay(today);
  if (from === null || now === null) {
    result.warnings.push("Choose a valid apply-from date.");
    return result;
  }
  const weekStartsOn = options.weekStartsOn ?? 1;
  const weekStamp = (stamp: number) =>
    Date.parse(`${getWeekStart(dateString(stamp), weekStartsOn)}T00:00:00Z`);
  const cutoff = Math.max(from, now),
    firstWeek = weekStamp(cutoff);
  const own = schedule.filter((s) => s.enrollmentId === enrollmentId);
  const weeks = new Map<number, ScheduledSession[]>();
  for (const session of own) {
    const stamp = civilDay(session.date);
    if (stamp === null || ![fromDay, toDay].includes(weekday(stamp))) continue;
    const week = weekStamp(stamp);
    if (week < firstWeek || (scope === "week" && week !== firstWeek)) continue;
    const group = weeks.get(week) ?? [];
    group.push(session);
    weeks.set(week, group);
  }
  for (const [week, group] of weeks) {
    const eligible = group.filter(
      (s) =>
        s.status === "planned" &&
        !s.beforeContinuation &&
        civilDay(s.date)! >= cutoff,
    );
    if (!eligible.length) continue;
    const changes = eligible.map((s) => {
      const targetDay =
        weekday(civilDay(s.date)!) === fromDay ? toDay : fromDay;
      return {
        id: s.id,
        title: s.title,
        from: s.date,
        to: dateString(week + ((targetDay - weekStartsOn + 7) % 7) * DAY),
      };
    });
    // Keep both sides unchanged if a swap would move into history, a completed
    // session or a race date. Do not silently stack the other side on that day.
    if (
      group.some(
        (s) =>
          s.beforeContinuation ||
          s.status !== "planned" ||
          (keepRaces && isRace(s)),
      ) ||
      changes.some((c) => civilDay(c.to) === null || civilDay(c.to)! < cutoff)
    ) {
      result.skippedWeeks.push(dateString(week));
      continue;
    }
    result.changes.push(...changes);
  }
  result.changes.sort(
    (a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id),
  );
  result.skippedWeeks.sort();
  const moved = new Map(result.changes.map((c) => [c.id, c.to]));
  const projected = own.map((s) =>
    moved.has(s.id) ? { ...s, date: moved.get(s.id)! } : s,
  );
  const oldPairs = adjacentRunPairs(own);
  if ([...adjacentRunPairs(projected)].some((pair) => !oldPairs.has(pair))) {
    result.warnings.push(
      "This introduces back-to-back running days. Review the source plan’s recovery spacing before applying.",
    );
  }
  const otherDates = new Set(
    schedule
      .filter((s) =>
        s.enrollmentId !== enrollmentId &&
        s.status !== "skipped" &&
        !(s.beforeContinuation && s.status === "planned"),
      )
      .map((s) => s.date),
  );
  const overlap = new Set(
    result.changes.filter((c) => otherDates.has(c.to)).map((c) => c.to),
  );
  if (overlap.size)
    result.warnings.push(
      `${overlap.size} changed date${overlap.size === 1 ? " also has" : "s also have"} a session from another programme. Only this programme is being rearranged.`,
    );
  return result;
}
