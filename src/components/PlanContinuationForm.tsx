import { useMemo, useState } from "react";
import type { AppState, Enrollment, PlanDefinition } from "../types";
import { addDays, dateKey } from "../lib/demo";
import { buildSchedule } from "../lib/planner";
import {
  continueExistingPlan,
  createContinuationEnrollment,
} from "../lib/planContinuation";
import { orderedWeekdays } from "../lib/week";
import { applyAlternatives } from "../features/planning/model";
import { SourceLink, SportBadge } from "./Primitives";
import "./continuation.css";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
  weekday: "short", month: "short", day: "numeric", year: "numeric",
});

export default function PlanContinuationForm({
  plan, state, enrollment, onSave, onCancel,
}: {
  plan: PlanDefinition;
  state: AppState;
  enrollment?: Enrollment;
  onSave: (next: AppState) => void;
  onCancel?: () => void;
}) {
  const existingSchedule = enrollment ? buildSchedule([enrollment], state.overrides, state.personalPlans) : [];
  const existingStatuses = new Map(existingSchedule.map((session) => [session.templateId, session.status]));
  const existingNext = existingSchedule.find((session) => session.templateId === enrollment?.continueFrom?.templateId && session.status === "planned")
    ?? existingSchedule.find((session) => session.status === "planned" && !session.beforeContinuation && session.date >= dateKey(new Date()))
    ?? existingSchedule.find((session) => session.status === "planned" && !session.beforeContinuation)
    ?? existingSchedule.find((session) => session.status === "planned");
  const initialSession = plan.sessions.find((session) => session.id === existingNext?.templateId) ?? plan.sessions[0];
  const [templateId, setTemplateId] = useState(initialSession?.id ?? "");
  const [week, setWeek] = useState(initialSession?.week ?? 1);
  const [trainingDays, setTrainingDays] = useState<number[]>(enrollment?.trainingDays ?? (
    plan.calendarMode === "fixed" ? [] : plan.id === "nhs-c25k" ? [1, 3, 5]
      : plan.id === "bc-sofa50" ? [2, 4, 6, 0]
        : plan.sessionsPerWeek === 2 ? [2, 5]
          : plan.sessionsPerWeek === 3 ? [2, 4, 0]
            : [1, 2, 3, 4, 5, 6, 0].slice(0, plan.sessionsPerWeek)
  ));
  const [date, setDate] = useState(() => {
    if (existingNext) return existingNext.date;
    const firstDate = dateKey(new Date());
    for (let offset = 0; offset < 7; offset++) {
      const candidate = addDays(firstDate, offset);
      try {
        createContinuationEnrollment(plan.id, initialSession?.id ?? "", candidate, trainingDays, state.personalPlans);
        return candidate;
      } catch { /* Try the next day using the real scheduler's placement rules. */ }
    }
    return firstDate;
  });
  const [error, setError] = useState("");
  const selected = plan.sessions.find((session) => session.id === templateId);
  const weekSessions = plan.sessions.filter((session) => session.week === week);
  const supported = plan.mode === "embedded" && plan.progression !== "skills";
  const buildNext = () => {
    if (!supported) throw new Error("This plan does not support continuing from a later workout.");
    if (enrollment) return continueExistingPlan(state, enrollment.id, templateId, date, trainingDays);
    const created = createContinuationEnrollment(plan.id, templateId, date, trainingDays, state.personalPlans);
    return { ...state, enrollments: [...state.enrollments, created] };
  };
  const preview = useMemo(() => {
    try {
      const next = buildNext();
      const nextEnrollment = enrollment ? next.enrollments.find((item) => item.id === enrollment.id) : next.enrollments.at(-1);
      if (!nextEnrollment) throw new Error("Could not preview this plan.");
      const sessions = applyAlternatives(buildSchedule([nextEnrollment], next.overrides, next.personalPlans), next.planning, next.personalPlans);
      const selectedSession = sessions.find((session) => session.templateId === templateId);
      return { sessions, selectedSession, error: "" };
    } catch (cause) {
      return { sessions: [], selectedSession: undefined, error: cause instanceof Error ? cause.message : "Choose a valid workout and date." };
    }
  }, [state, enrollment, plan, templateId, date, trainingDays]);
  const priorCount = preview.sessions.filter((session) => session.beforeContinuation).length;
  const upcoming = preview.sessions.filter((session) => !session.beforeContinuation)
    .sort((a, b) => a.week - b.week || a.sequence - b.sequence);
  const selectWeek = (next: number) => {
    if (!Number.isInteger(next) || next < 1 || next > plan.weeks) return;
    setWeek(next);
    setTemplateId(plan.sessions.find((session) => session.week === next && (!enrollment || existingStatuses.get(session.id) === "planned"))?.id ?? plan.sessions.find((session) => session.week === next)?.id ?? "");
    setError("");
  };

  if (!supported) return <p role="status">{plan.progression === "skills"
    ? "Swimming skills advance after instructor-reviewed completion. Use your current lesson and instructor review to continue."
    : "This guide has no embedded workouts to continue from."}</p>;

  return <form className="form continuation-form" onSubmit={(event) => {
    event.preventDefault();
    try { onSave(buildNext()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this continuation."); }
  }}>
    {plan.multiSport ? <span className="sport-badge">Swim · Bike · Run</span> : <SportBadge sport={plan.sport} />}
    <p>Choose the next workout you intend to do and its exact date. Earlier workouts without a recorded completion stay unverified until you review them.</p>
    {enrollment && <p className="muted">This adjusts your existing plan. Completed and skipped history, activity matches, and workout edits are preserved. Review the resulting dates before saving.</p>}
    <div className="continuation-week-navigation">
      <button type="button" className="button" aria-label="Previous source week" disabled={week <= 1} onClick={() => selectWeek(week - 1)}>Previous</button>
      <label>Source week <input type="number" min={1} max={plan.weeks} step={1} value={week} onChange={(event) => selectWeek(Number(event.target.value))} /></label>
      <button type="button" className="button" aria-label="Next source week" disabled={week >= plan.weeks} onClick={() => selectWeek(week + 1)}>Next</button>
    </div>
    <p className="tiny muted">{plan.weeks} source weeks. Source week numbers stay the same when calendar dates change.</p>
    <label>Next workout
      <select value={templateId} required onChange={(event) => { setTemplateId(event.target.value); setError(""); }}>
        {!weekSessions.length && <option value="">No workouts in this source week</option>}
        {weekSessions.map((session) => <option key={session.id} value={session.id} disabled={!!enrollment && existingStatuses.get(session.id) !== "planned"}>Workout {session.sequence} · {session.title}{enrollment && existingStatuses.get(session.id) !== "planned" ? ` (${existingStatuses.get(session.id) ?? "unavailable"})` : ""}</option>)}
      </select>
    </label>
    {selected && <article className="continuation-prescription">
      <h3>Week {selected.week} · Workout {selected.sequence}: {selected.title}</h3>
      <p className="muted">{selected.durationMin !== undefined ? `${selected.durationMin} min` : "Duration not specified"}{selected.distanceKm !== undefined ? ` · ${selected.distanceKm} km` : ""}</p>
      <p className="workout-prescription">{selected.detail}</p>
      <SourceLink href={selected.sourceUrl} />
    </article>}
    <label>Exact date of this next workout
      <input type="date" value={date} required onChange={(event) => { setDate(event.target.value); setError(""); }} />
    </label>
    {plan.calendarMode !== "fixed" ? <fieldset>
      <legend>Training weekdays</legend>
      <div className="day-picker">{orderedWeekdays(state.profile.weekStartsOn).map((day) => <button key={day} type="button" aria-label={dayNames[day]} aria-pressed={trainingDays.includes(day)} className={trainingDays.includes(day) ? "selected" : ""} onClick={() => {
        setTrainingDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day]); setError("");
      }}>{dayNames[day].slice(0, 3)}</button>)}</div>
      <p className="tiny muted">{plan.id === "nhs-c25k" ? "Choose three separated days, with a rest day between runs."
        : plan.id === "bc-sofa50" ? "Choose four available days; the final week has four rides."
          : state.personalPlans?.some((item) => item.id === plan.id) ? `Choose at least ${plan.sessionsPerWeek} available days.`
            : `Choose ${plan.sessionsPerWeek} training days.`} The selected workout must fall on one of these weekdays.</p>
    </fieldset> : <p className="muted">Original workout spacing and recovery days stay in place around your chosen date.</p>}
    <section className="continuation-preview" aria-label="Continuation calendar preview" aria-live="polite">
      <h3>Calendar preview</h3>
      {preview.error ? <p className="alert error">{preview.error}</p> : <>
        <p><strong>{priorCount} earlier {priorCount === 1 ? "workout" : "workouts"}</strong> before this continuation point. No earlier workout is automatically marked complete.</p>
        <ol className="continuation-calendar">{upcoming.slice(0, 7).map((session) => <li key={session.id}>
          <span>{dateLabel(session.date)}</span><strong>Week {session.week} · {session.title}</strong>
          <span className="tiny muted">{session.templateId === templateId ? "Selected next workout" : "Upcoming workout"}{session.status !== "planned" ? ` · ${session.status}` : ""}{session.modified ? " · edited" : ""}</span>
        </li>)}</ol>
        {upcoming.length > 7 && <p className="tiny muted">Showing the selected workout and next six entries; {upcoming.length - 7} more follow in your calendar.</p>}
        {preview.selectedSession?.date !== date && <p className="alert">A preserved workout edit places the selected workout on {preview.selectedSession ? dateLabel(preview.selectedSession.date) : "another date"}.</p>}
      </>}
    </section>
    {error && <p className="alert error" role="alert">{error}</p>}
    <p className="tiny muted">After saving, review possible Apple Health matches for earlier workouts. Missing recordings do not prove a workout was missed or completed.</p>
    <div className="form-actions">
      {onCancel && <button type="button" className="button" onClick={onCancel}>Cancel</button>}
      <button className="button primary" type="submit" disabled={!!preview.error || !selected}>{enrollment ? "Save continuation" : "Continue this plan"}</button>
    </div>
  </form>;
}
