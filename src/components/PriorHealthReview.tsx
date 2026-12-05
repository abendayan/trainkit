import { useMemo, useState } from "react";
import type { AppState, Enrollment, ScheduledSession, Workout } from "../types";
import { civilDay } from "../lib/planner";
import { confirmPriorHealthMatch, possiblePriorHealthMatches } from "../lib/planContinuation";
import { sportNames } from "./Primitives";
import "./continuation.css";

const PAGE_SIZE = 8;
const activityLabel = (workout: Workout) => `${workout.date} · ${sportNames[workout.sport]} · ${Number(workout.durationMin.toFixed(1))} min · ${workout.distanceKm === undefined ? "distance not recorded" : `${Number(workout.distanceKm.toFixed(2))} km`} · ${workout.sourceName}`;

function ActivityRecord({ workout }: { workout: Workout }) {
  return <div className="prior-health-activity">
    <p><strong>Recorded activity: {workout.date} · {sportNames[workout.sport]}</strong></p>
    <p>{Number(workout.durationMin.toFixed(1))} min · {workout.distanceKm === undefined ? "Distance not recorded" : `${Number(workout.distanceKm.toFixed(2))} km`}</p>
    <p>{workout.avgHeartRate === undefined ? "Heart rate not recorded" : `Average heart rate: ${Math.round(workout.avgHeartRate)} bpm`}</p>
    <p className="tiny muted">{workout.source === "apple-health" ? "Apple Health" : workout.source === "manual" ? "Manual log" : "Demo activity"} · {workout.sourceName}{workout.startDate ? ` · Recorded start: ${workout.startDate}` : " · Start time not recorded"}</p>
  </div>;
}

export default function PriorHealthReview({ state, schedule, enrollment, onChange }: {
  state: AppState;
  schedule: ScheduledSession[];
  enrollment: Enrollment;
  onChange: (next: AppState) => void;
}) {
  const [filter, setFilter] = useState<"all" | "unverified" | "confirmed">("all");
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const rows = useMemo(() => possiblePriorHealthMatches(state, enrollment, schedule), [state, enrollment, schedule]);
  const matchesBySession = new Map(state.insights?.matches.map((match) => [match.sessionId, match]) ?? []);
  const matchFor = (sessionId: string) => matchesBySession.get(sessionId);
  const confirmedCount = rows.filter((row) => !!matchFor(row.session.id)).length;
  const filtered = rows.filter((row) => filter === "all" || (filter === "confirmed" ? !!matchFor(row.session.id) : !matchFor(row.session.id)));
  const lastPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const confirm = (session: ScheduledSession, workout: Workout, outcome: "full" | "partial") => {
    try {
      onChange(confirmPriorHealthMatch(state, { session, workout }, outcome, true));
      setError("");
      setMessage(`${session.title}: ${outcome === "full" ? "full workout confirmed and marked complete" : "partial workout confirmed; the full workout remains uncompleted"}.`);
    } catch (cause) {
      setMessage("");
      setError(cause instanceof Error ? cause.message : "Could not confirm this activity. Review the latest data and try again.");
    }
  };

  return <section className="form prior-health-review" aria-label="Review earlier Apple Health activity matches">
    <p>Review earlier workouts against your recorded Apple Health activities. A similar date and sport only suggest a possible match; confirm whether you completed the full prescription or part of it.</p>
    <p className="muted">Earlier planned workouts without a confirmed match remain unverified. Missing activities can reflect a sync delay, incomplete export, recording gap, or Health permission gap. They do not establish completion or non-completion.</p>
    <p role="status">{rows.length} earlier {rows.length === 1 ? "workout" : "workouts"} · {confirmedCount} linked · {rows.length - confirmedCount} without an activity link</p>
    {error && <p className="alert error" role="alert">{error}</p>}
    {message && <p className="alert" role="status">{message}</p>}
    {!!rows.length && <label>Show earlier workouts
      <select value={filter} onChange={(event) => { setFilter(event.target.value as typeof filter); setPage(0); }}>
        <option value="unverified">Without an activity link ({rows.length - confirmedCount})</option>
        <option value="confirmed">Linked activities ({confirmedCount})</option>
        <option value="all">All ({rows.length})</option>
      </select>
    </label>}
    {!rows.length && <p className="alert">There are no earlier eligible workouts before this continuation point.</p>}
    {!!rows.length && !filtered.length && <p>No workouts in this view. Use the filter to review the other entries.</p>}
    <div className="prior-health-list">{visible.map(({ session, suggestions }) => {
      const match = matchFor(session.id);
      const linked = match ? state.workouts.find((workout) => workout.id === match.workoutId) : undefined;
      const selected = suggestions.find((workout) => workout.id === selectedIds[session.id]);
      const dayDifference = selected && civilDay(selected.date) !== null && civilDay(session.date) !== null
        ? Math.round((civilDay(selected.date)! - civilDay(session.date)!) / 86400000) : undefined;
      return <article key={session.id} className="prior-health-row">
        <h3>Week {session.week} · Workout {session.sequence}: {session.title}</h3>
        <p className="muted">Plan date: {session.date} · {sportNames[session.sport]} · {session.durationMin === undefined ? "Duration not specified" : `${session.durationMin} min`}{session.distanceKm === undefined ? "" : ` · ${session.distanceKm} km`}</p>
        <details><summary>Read workout prescription</summary><p className="workout-prescription">{session.detail}</p></details>
        {match ? <>
          <p><strong>{match.outcome === "full" ? "Confirmed full workout" : match.outcome === "partial" ? "Confirmed partial workout — full prescription uncompleted" : "Linked substitution"}</strong></p>
          {linked ? <ActivityRecord workout={linked} /> : <p className="muted">The linked activity is no longer available.</p>}
          <p className="tiny muted">Manage or unlink an existing match in Activity insights.</p>
        </> : <>
          <p><strong>{session.status === "done" ? "Previously marked complete · no activity link" : session.status === "skipped" ? "Previously skipped · no activity link" : "Unverified"}</strong></p>
          {suggestions.length ? <>
            <label>Possible Apple Health activity for week {session.week}, workout {session.sequence}
              <select value={selected?.id ?? ""} onChange={(event) => {
                setSelectedIds((current) => ({ ...current, [session.id]: event.target.value })); setError(""); setMessage("");
              }}>
                <option value="">Choose an activity to review</option>
                {suggestions.map((workout) => <option value={workout.id} key={workout.id}>{activityLabel(workout)}</option>)}
              </select>
            </label>
            {selected && <>
              <ActivityRecord workout={selected} />
              <p className="tiny muted">Possible match: same sport, {dayDifference === 0 ? "same calendar date" : `${Math.abs(dayDifference ?? 0)} ${Math.abs(dayDifference ?? 0) === 1 ? "day" : "days"} ${dayDifference! < 0 ? "before" : "after"} the plan date`}. Distance, duration, intervals, and effort need your review.</p>
              <div className="prior-health-actions">
                <button type="button" className="button primary" onClick={() => confirm(session, selected, "full")}>Confirm full workout</button>
                <button type="button" className="button" onClick={() => confirm(session, selected, "partial")}>Confirm partial workout</button>
              </div>
              <p className="tiny muted">Full marks this workout complete. Partial links the activity and leaves the full workout uncompleted.</p>
            </>}
          </> : <p className="muted">No available Apple Health activity of the same sport within two days. An activity may already be linked or excluded. Import or sync Health data and review this workout again; its current status is preserved.</p>}
        </>}
      </article>;
    })}</div>
    {filtered.length > PAGE_SIZE && <nav className="prior-health-pagination" aria-label="Earlier workouts pages">
      <button type="button" className="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <span>Page {currentPage + 1} of {lastPage + 1}</span>
      <button type="button" className="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
    </nav>}
  </section>;
}
