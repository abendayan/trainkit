import { useMemo, useState } from "react";
import type { Enrollment, PlanDefinition, ScheduledSession } from "../types";
import { addDays } from "../lib/demo";
import { getWeekStart, orderedWeekdays } from "../lib/week";
import { previewWeekdaySwap } from "../lib/reschedule";

const names = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const dayOf = (date: string) => new Date(`${date}T12:00:00`).getDay();
const displayDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

type Move = { id: string; title: string; from: string; to: string };

export default function WeeklyDaysEditor({
  schedule,
  enrollment,
  plan,
  today,
  weekStartsOn = 1,
  onSave,
}: {
  schedule: ScheduledSession[];
  enrollment: Enrollment;
  plan: PlanDefinition;
  today: string;
  weekStartsOn?: 0 | 1;
  onSave: (changes: Move[]) => void;
}) {
  const days = orderedWeekdays(weekStartsOn);
  const weekStart = (day: string) => getWeekStart(day, weekStartsOn);
  const firstEligible =
    today > enrollment.startDate ? today : enrollment.startDate;
  const upcoming = schedule
    .filter((s) =>
      s.enrollmentId === enrollment.id &&
      s.date >= firstEligible &&
      !(s.beforeContinuation && s.status === "planned"),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const nextWeek =
    weekStart(firstEligible) === firstEligible
      ? firstEligible
      : addDays(weekStart(firstEligible), 7);
  const sampleSession =
    upcoming.find((s) => s.date >= nextWeek) ?? upcoming[0];
  const sampleWeek = sampleSession
    ? weekStart(sampleSession.date)
    : weekStart(firstEligible);
  const sampleEnd = addDays(sampleWeek, 6);
  const sample = schedule.filter(
    (s) =>
      s.enrollmentId === enrollment.id &&
      s.date >= sampleWeek &&
      s.date <= sampleEnd,
  );
  const occupied = new Set(sample.map((s) => dayOf(s.date)));
  const freeDay = sample.length
    ? days.find((day) => !occupied.has(day))
    : undefined;
  const trainingDay = days.find((day) => occupied.has(day)) ?? 1;
  const [mode, setMode] = useState<"recovery" | "custom">("recovery");
  const [fromDay, setFromDay] = useState(trainingDay);
  const [toDay, setToDay] = useState(
    freeDay ?? days.find((day) => day !== trainingDay)!,
  );
  const [effectiveFrom, setEffectiveFrom] = useState(firstEligible);
  const [scope, setScope] = useState<"week" | "future">("future");
  const [keepRaces, setKeepRaces] = useState(true);
  const preview = useMemo(
    () =>
      previewWeekdaySwap(schedule, enrollment.id, {
        fromDay,
        toDay,
        effectiveFrom: effectiveFrom || today,
        today,
        scope,
        keepRaces,
        weekStartsOn,
      }),
    [
      schedule,
      enrollment.id,
      fromDay,
      toDay,
      effectiveFrom,
      today,
      scope,
      keepRaces,
      weekStartsOn,
    ],
  );
  const selectedWeek = weekStart(effectiveFrom || today);
  const weekChanges = preview.changes.filter(
    (change) =>
      change.from >= selectedWeek && change.from <= addDays(selectedWeek, 6),
  );
  const weekSessions = schedule.filter(
    (s) =>
      s.enrollmentId === enrollment.id &&
      s.date >= selectedWeek &&
      s.date <= addDays(selectedWeek, 6),
  );
  const summary = (day: number, after: boolean) => {
    const date = addDays(selectedWeek, (day - weekStartsOn + 7) % 7);
    const titles = weekSessions
      .filter(
        (s) =>
          (after
            ? (weekChanges.find((c) => c.id === s.id)?.to ?? s.date)
            : s.date) === date,
      )
      .map(
        (s) => `${s.title}${s.status !== "planned" ? ` (${s.status})` : ""}`,
      );
    return titles.length ? titles.join(", ") : "Recovery / no planned session";
  };
  const chooseMode = (next: "recovery" | "custom") => {
    setMode(next);
    if (next === "recovery") {
      setFromDay(trainingDay);
      setToDay(freeDay ?? days.find((day) => day !== trainingDay)!);
    }
  };

  return (
    <form
      className="form weekday-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (fromDay !== toDay && preview.changes.length)
          onSave(preview.changes);
      }}
    >
      <fieldset>
        <legend>What would you like to change?</legend>
        <div className="status-picker weekday-mode">
          <button
            type="button"
            className={mode === "recovery" ? "selected" : ""}
            aria-pressed={mode === "recovery"}
            onClick={() => chooseMode("recovery")}
          >
            Move a recovery day
          </button>
          <button
            type="button"
            className={mode === "custom" ? "selected" : ""}
            aria-pressed={mode === "custom"}
            onClick={() => chooseMode("custom")}
          >
            Swap training days
          </button>
        </div>
        {mode === "recovery" && (
          <p className="muted">
            {freeDay === undefined
              ? "No recovery day was found in an upcoming scheduled week. Choose any two days to swap."
              : `In the week of ${displayDate(sampleWeek)}, ${names[freeDay]} has no planned session in this plan.`}
          </p>
        )}
      </fieldset>
      <div className="form-grid">
        <label>
          {mode === "recovery" ? "Current recovery day" : "First day"}
          <select
            value={mode === "recovery" ? toDay : fromDay}
            onChange={(event) =>
              mode === "recovery"
                ? setToDay(Number(event.target.value))
                : setFromDay(Number(event.target.value))
            }
          >
            {days.map((day) => (
              <option key={day} value={day}>
                {names[day]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {mode === "recovery" ? "New recovery day" : "Swap with"}
          <select
            value={mode === "recovery" ? fromDay : toDay}
            onChange={(event) =>
              mode === "recovery"
                ? setFromDay(Number(event.target.value))
                : setToDay(Number(event.target.value))
            }
          >
            {days.map((day) => (
              <option key={day} value={day}>
                {names[day]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted">
        Sessions on the two selected days swap places. Other plans in your calendar are unchanged and may still have sessions on those days.
      </p>
      <label>
        Apply from
        <input
          type="date"
          min={today}
          required
          value={effectiveFrom}
          onChange={(event) => setEffectiveFrom(event.target.value)}
        />
      </label>
      <fieldset>
        <legend>Apply to</legend>
        <div className="status-picker weekday-mode">
          <button
            type="button"
            className={scope === "week" ? "selected" : ""}
            aria-pressed={scope === "week"}
            onClick={() => setScope("week")}
          >
            This week only
          </button>
          <button
            type="button"
            className={scope === "future" ? "selected" : ""}
            aria-pressed={scope === "future"}
            onClick={() => setScope("future")}
          >
            Remaining plan
          </button>
        </div>
      </fieldset>
      <label className="weekday-check">
        <input
          type="checkbox"
          checked={keepRaces}
          onChange={(event) => setKeepRaces(event.target.checked)}
        />{" "}
        Keep named race dates fixed
      </label>
      <section className="weekday-preview" aria-live="polite">
        <h3>
          Week of {displayDate(selectedWeek)} · {plan.title}
        </h3>
        <p className="muted">
          This plan’s sessions, including any completed or skipped entries
        </p>
        <div
          className="weekday-table"
          role="table"
          aria-label="Weekly day changes"
        >
          <div className="weekday-row weekday-heading" role="row">
            <span role="columnheader">Day</span>
            <span role="columnheader">Before</span>
            <span role="columnheader">After</span>
          </div>
          {days.map((day) => (
            <div className="weekday-row" key={day} role="row">
              <strong role="rowheader">{names[day].slice(0, 3)}</strong>
              <span role="cell">{summary(day, false)}</span>
              <span role="cell">{summary(day, true)}</span>
            </div>
          ))}
        </div>
        <p>
          <strong>
            {preview.changes.length}{" "}
            {preview.changes.length === 1 ? "session" : "sessions"} to move
          </strong>
        </p>
        {preview.changes.length > 0 && (
          <ul>
            {preview.changes.slice(0, 6).map((change) => (
              <li key={change.id}>
                {change.title}: {displayDate(change.from)} →{" "}
                {displayDate(change.to)}
              </li>
            ))}
          </ul>
        )}
        {preview.changes.length > 6 && (
          <p>And {preview.changes.length - 6} more.</p>
        )}
        {preview.skippedWeeks.length > 0 && (
          <p>
            {preview.skippedWeeks.length}{" "}
            {preview.skippedWeeks.length === 1 ? "week stays" : "weeks stay"}{" "}
            unchanged because a swap would affect an earlier date, a
            completed or skipped session, or a fixed race:{" "}
            {preview.skippedWeeks.slice(0, 4).map(displayDate).join(", ")}
            {preview.skippedWeeks.length > 4
              ? ` and ${preview.skippedWeeks.length - 4} more`
              : ""}
            .
          </p>
        )}
        {preview.warnings.length > 0 && (
          <ul>
            {preview.warnings.map((warning, index) => (
              <li key={`${warning}-${index}`}>{warning}</li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted">
        Only future planned sessions move. Original workout guidance and logged
        activities stay the same.
      </p>
      <div className="form-actions">
        <button
          className="button primary"
          type="submit"
          disabled={
            fromDay === toDay ||
            !effectiveFrom ||
            effectiveFrom < today ||
            preview.changes.length === 0
          }
        >
          Save changes
        </button>
      </div>
    </form>
  );
}
