import AdaptivePlanPanel from "./AdaptivePlanPanel";
import type {AdaptiveIntent,AdaptiveOption} from "./adaptivePlanning";
import { useState } from "react";
import type { AppState, ScheduledSession, Sport } from "../../types";
import { civilDay } from "../../lib/planner";
import { dateKey } from "../../lib/demo";
import { orderedWeekdays } from "../../lib/week";
import {
  SportBadge,
  sportNames,
  SourceLink,
} from "../../components/Primitives";
import {
  addCivilDays,
  alternativeOptions,
  makeAlternativeProposal,
  conflicts,
  decideProposal,
  makeProposal,
  planningFor,
  sessionMinutes,
  sports,
  undoAdaptation,
  weekdays,
  weekStart,
  withPlanning,
} from "./model";
import type { AdaptationAction, PlanningState, Proposal } from "./model";
import { exportCalendar, importBusyCalendar } from "./calendar";
import "./planning.css";
export type { PlanningState } from "./model";
export { validatePlanning, applyAlternatives } from "./model";
export interface PlanningHubProps {
  state: AppState;
  schedule: ScheduledSession[];
  onChange: (next: AppState) => void;
  onOpenSession?: (session: ScheduledSession) => void;
  selectedWeek?: string;
  onWeekChange?: (week: string) => void;
  initialView?: string;
  onViewChange?: (view: string) => void;
  adaptiveSessionId?:string;
  adaptiveIntent?:AdaptiveIntent;
  onAdaptiveDecision?:(option:AdaptiveOption,decision:"accepted"|"declined",today:string)=>void;
}
const label = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const display = (v: number) => Number(v.toFixed(1));
function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function PlanningHub({
  state,
  schedule,
  onChange,
  onOpenSession,
  selectedWeek: requestedWeek,
  onWeekChange,
  initialView = "week",
  onViewChange,
  adaptiveSessionId,adaptiveIntent,onAdaptiveDecision,
}: PlanningHubProps) {
  const today = dateKey(new Date()),
    p = planningFor(state);
  const weekStartsOn = state.profile.weekStartsOn ?? 1;
  const [view, setView] = useState(initialView);
  const [localWeek, setLocalWeek] = useState(today);
  const selectedWeek = requestedWeek ?? localWeek;
  const setWeek = (next: string) => { setLocalWeek(next); onWeekChange?.(next); };
  const [action, setAction] = useState<AdaptationAction>("cap"),
    [cap, setCap] = useState(state.profile.weeklyBudgetMin),
    [selected, setSelected] = useState("");
  const [windowMinutes, setWindowMinutes] = useState(30),
    [alternativeSession, setAlternativeSession] = useState(""),
    [alternativeKey, setAlternativeKey] = useState("");
  const [preview, setPreview] = useState<Proposal | null>(null),
    [message, setMessage] = useState(""),
    [rangeStart, setRangeStart] = useState(today),
    [rangeEnd, setRangeEnd] = useState(today),
    [rangeReason, setRangeReason] = useState("Travel"),
    [reminders, setReminders] = useState(false);
  const week = weekStart(selectedWeek, weekStartsOn);
  const athlete = (
    state as AppState & {
      athlete?: {
        strength?: { date: string; durationMin: number; status: string }[];
      };
    }
  ).athlete;
  const days = conflicts(schedule, p, week, athlete?.strength),
    sessions = schedule.filter(
      (s) =>
        s.date >= week &&
        s.date <= addCivilDays(week, 6) &&
        !(s.beforeContinuation && s.status === "planned"),
    );
  const recentCheck = state.checkIns
    .filter((c) => c.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const recentMetric = (state.recoveryMetrics ?? [])
    .filter((c) => c.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const recentHeart = state.dailyMetrics
    .filter((c) => c.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const windowSession = sessions.find((s) => s.id === alternativeSession),
    alternatives = windowSession
      ? alternativeOptions(windowSession, p, windowMinutes, state.personalPlans)
      : [],
    chosenAlternative = alternatives.find(
      (a) =>
        `${a.reference.planId}:${a.reference.templateId}` === alternativeKey,
    );
  const navigateWeek = (day: string) => {
    const start = weekStart(day, weekStartsOn);
    if (civilDay(start) !== null && civilDay(addCivilDays(start, 6)) !== null) {
      setWeek(start);
      setPreview(null);
    }
  };
  const change = (next: PlanningState) => {
    onChange(withPlanning(state, next));
    setPreview(null);
  };
  const flip = (values: number[], day: number) =>
    values.includes(day)
      ? values.filter((v) => v !== day)
      : [...values, day].sort();
  const build = () => {
    setPreview(
      makeProposal(state, schedule, p, week, action, cap, selected, today),
    );
    setMessage("");
  };
  const decide = (decision: "accepted" | "declined") => {
    if (!preview) return;
    try {
      if (
        decision === "accepted" &&
        [...preview.patches, ...(preview.alternativePatches ?? [])].some(
          (patch) =>
            !schedule.some(
              (s) =>
                s.id === patch.sessionId &&
                s.status === "planned" &&
                (!patch.date || s.date === patch.date),
            ),
        )
      )
        throw new Error(
          "A session changed since this preview. Preview the changes again.",
        );
      if (
        decision === "accepted" &&
        preview.alternativePatches?.some(
          (patch) =>
            !alternatives.some(
              (a) =>
                a.reference.planId === patch.after.planId &&
                a.reference.templateId === patch.after.templateId,
            ),
        )
      )
        throw new Error(
          "This replacement workout is no longer available. Preview the changes again.",
        );
      onChange(decideProposal(state, preview, decision));
      setPreview(null);
      setMessage(
        decision === "accepted"
          ? "Changes saved. You can still view the original workouts."
          : "Changes dismissed. Your schedule is unchanged.",
      );
    } catch (e) {
      setMessage((e as Error).message);
      setPreview(null);
    }
  };
  return (
    <div className="planning-hub">
      <div className="planning-heading">
        <div>
          <p className="eyebrow">Plan around your life</p>
          <h1>Fit my week</h1>
          <p>
            Combine your sports, protect your time, and review each proposed
            change.
          </p>
        </div>
      </div>
      <div className="section-switcher" role="group" aria-label="Weekly planning sections">
        {[["week", "This week"], ["availability", "Availability"], ["adjust", "Adjust week"], ["calendar", "Calendar"]].map(([id, label]) => <button key={id} aria-pressed={view === id} onClick={() => { setView(id); onViewChange?.(id); }}>{label}</button>)}
      </div>
      {(view === "week" || view === "adjust") && <section className="panel planning-section planning-week-controls" aria-label="Planning week">
        <p><strong>{label(week)} – {label(addCivilDays(week, 6))}</strong></p>
          <label>
            Week containing
            <input
              type="date"
              min="1900-01-08"
              max="2200-12-24"
              value={week}
              onChange={(e) => {
                if (e.target.value) navigateWeek(e.target.value);
              }}
            />
          </label>
        <div className="planning-actions">
          <button
            className="button secondary"
            disabled={civilDay(addCivilDays(week, -7)) === null}
            onClick={() => navigateWeek(addCivilDays(week, -7))}
          >
            Previous week
          </button>
          <button
            className="button secondary"
            onClick={() => navigateWeek(today)}
          >
            This week
          </button>
          <button
            className="button secondary"
            disabled={civilDay(addCivilDays(week, 13)) === null}
            onClick={() => navigateWeek(addCivilDays(week, 7))}
          >
            Next week
          </button>
        </div>
      </section>}
      {view === "availability" && <><p className="muted">Changes save automatically. Daily time includes training, setup and travel; your weekly budget remains the overall limit.</p>
      <section className="panel planning-section">
        <h2>Goal & supporting sports</h2>
        <div className="planning-fields">
          <label>
            Primary goal
            <input
              maxLength={500}
              value={p.primaryGoal}
              placeholder="What matters most this season?"
              onChange={(e) => change({ ...p, primaryGoal: e.target.value })}
            />
          </label>
          <label>
            Primary sport
            <select
              value={p.primarySport}
              onChange={(e) => {
                const sport = e.target.value as Sport;
                change({
                  ...p,
                  primarySport: sport,
                  supportSports: p.supportSports.filter((s) => s !== sport),
                });
              }}
            >
              {sports.map((s) => (
                <option key={s} value={s}>
                  {sportNames[s]}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Supporting sports</legend>
            {sports
              .filter((s) => s !== p.primarySport)
              .map((s) => (
                <label className="planning-check" key={s}>
                  <input
                    type="checkbox"
                    checked={p.supportSports.includes(s)}
                    onChange={() =>
                      change({
                        ...p,
                        supportSports: p.supportSports.includes(s)
                          ? p.supportSports.filter((v) => v !== s)
                          : [...p.supportSports, s],
                      })
                    }
                  />
                  {sportNames[s]}
                </label>
              ))}
          </fieldset>
        </div>
        <p className="muted">
          When you set a weekly time limit, Trainkit suggests skipping sessions from supporting sports first. Your original workout instructions and goal dates stay the same.
        </p>
      </section>
      <section className="panel planning-section">
        <h2>Weekly availability</h2>
        <p>
          Minutes are your total daily budget. Preferred times are a guide;
          confirm each session time below. Travel is the total round trip.
        </p>
        <div className="planning-days">
          {orderedWeekdays(weekStartsOn).map((day) => (
            <fieldset key={day}>
              <legend>{weekdays[day]}</legend>
              <label>
                Available minutes
                <input
                  type="number"
                  min="0"
                  max="1440"
                  value={p.days[day].minutes}
                  onChange={(e) =>
                    change({
                      ...p,
                      days: p.days.map((d, i) =>
                        i === day
                          ? {
                              ...d,
                              minutes: Math.max(
                                0,
                                Math.min(1440, Number(e.target.value)),
                              ),
                            }
                          : d,
                      ),
                    })
                  }
                />
              </label>
              <label>
                Preferred start
                <input
                  type="time"
                  value={p.days[day].preferredStart}
                  onChange={(e) =>
                    change({
                      ...p,
                      days: p.days.map((d, i) =>
                        i === day
                          ? { ...d, preferredStart: e.target.value }
                          : d,
                      ),
                    })
                  }
                />
              </label>
              <label className="planning-check">
                <input
                  type="checkbox"
                  checked={p.restDays.includes(day)}
                  onChange={() =>
                    change({ ...p, restDays: flip(p.restDays, day) })
                  }
                />
                Protected rest
              </label>
              <label className="planning-check">
                <input
                  type="checkbox"
                  checked={p.poolDays.includes(day)}
                  onChange={() =>
                    change({ ...p, poolDays: flip(p.poolDays, day) })
                  }
                />
                Pool access
              </label>
            </fieldset>
          ))}
        </div>
        <div className="planning-overhead">
          {sports.map((s) => (
            <fieldset key={s}>
              <legend>{sportNames[s]}</legend>
              {(["setup", "travel"] as const).map((k) => (
                <label key={k}>
                  {k === "setup"
                    ? "Setup / changing (min)"
                    : "Total travel (min)"}
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    value={p.overhead[s][k]}
                    onChange={(e) =>
                      change({
                        ...p,
                        overhead: {
                          ...p.overhead,
                          [s]: {
                            ...p.overhead[s],
                            [k]: Math.max(
                              0,
                              Math.min(1440, Number(e.target.value)),
                            ),
                          },
                        },
                      })
                    }
                  />
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        <h3>Unavailable dates</h3>
        <div className="planning-fields">
          <label>
            From
            <input
              type="date"
              min="1900-01-01"
              max="2200-12-31"
              value={rangeStart}
              onChange={(e) => setRangeStart(e.target.value)}
            />
          </label>
          <label>
            Through (inclusive)
            <input
              type="date"
              min={rangeStart}
              max="2200-12-31"
              value={rangeEnd}
              onChange={(e) => setRangeEnd(e.target.value)}
            />
          </label>
          <label>
            Reason
            <input
              value={rangeReason}
              maxLength={300}
              onChange={(e) => setRangeReason(e.target.value)}
            />
          </label>
          <button
            className="button secondary"
            disabled={
              !rangeStart ||
              !rangeEnd ||
              rangeEnd < rangeStart ||
              p.unavailable.length >= 1000
            }
            onClick={() =>
              change({
                ...p,
                unavailable: [
                  ...p.unavailable,
                  {
                    id: crypto.randomUUID(),
                    start: rangeStart,
                    end: rangeEnd,
                    reason: rangeReason || "Unavailable",
                  },
                ],
              })
            }
          >
            Add date range
          </button>
        </div>
        <ul className="planning-list">
          {p.unavailable.map((r) => (
            <li key={r.id}>
              <span>
                {label(r.start)} – {label(r.end)} · {r.reason}
              </span>
              <button
                className="button ghost"
                onClick={() =>
                  change({
                    ...p,
                    unavailable: p.unavailable.filter((v) => v.id !== r.id),
                  })
                }
                aria-label={`Remove ${r.reason} ${r.start}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>
      </>}
      {view === "week" && <>
      <section className="panel planning-section" id="planning-weekly-review">
        <div className="planning-heading">
          <div>
            <h2>Your week at a glance</h2>
            <p>
              See how workout, setup and travel time fit your availability. Sessions without a duration are left out of the time totals.
            </p>
          </div>
        </div>
        <p>
          <strong>
            {display(days.reduce((n, d) => n + d.knownMinutes, 0))} min scheduled
          </strong>{" "}
          · {days.reduce((n, d) => n + d.unknown, 0)} sessions without a duration ·{" "}
          {sessions.filter((s) => s.status === "planned").length} planned
          endurance sessions
        </p>
        <div className="planning-week">
          {days.map((d) => (
            <article
              key={d.date}
              className={
                d.messages.length ? "planning-day flagged" : "planning-day"
              }
            >
              <h3>{label(d.date)}</h3>
              <p>
                {display(d.knownMinutes)} min scheduled /{" "}
                {p.days[new Date(`${d.date}T12:00:00Z`).getUTCDay()].minutes}{" "}
                available
              </p>
              {d.sessions.map((s) => (
                <div className="planning-session" key={s.id}>
                  <SportBadge sport={s.sport} />
                  <strong>{s.title}</strong>
                  <span>
                    {s.durationMin === undefined
                      ? "Duration unknown"
                      : `${s.durationMin} min workout · ${display(sessionMinutes(s, p)!)} min total`}
                    {s.distanceKm !== undefined ? ` · ${s.distanceKm} km` : ""}
                  </span>
                  <label>
                    Start time
                    <input
                      type="time"
                      value={p.sessionTimes[s.id] ?? ""}
                      onChange={(e) => {
                        const times = { ...p.sessionTimes };
                        if (e.target.value) times[s.id] = e.target.value;
                        else delete times[s.id];
                        change({ ...p, sessionTimes: times });
                      }}
                    />
                  </label>
                  {!p.sessionTimes[s.id] &&
                    p.days[new Date(`${d.date}T12:00:00Z`).getUTCDay()]
                      .preferredStart && (
                      <button
                        className="button ghost"
                        onClick={() =>
                          change({
                            ...p,
                            sessionTimes: {
                              ...p.sessionTimes,
                              [s.id]:
                                p.days[
                                  new Date(`${d.date}T12:00:00Z`).getUTCDay()
                                ].preferredStart,
                            },
                          })
                        }
                      >
                        Use preferred time
                      </button>
                    )}
                  <label>
                    Planned effort
                    <select
                      value={p.sessionEffort[s.id] ?? "unknown"}
                      onChange={(e) =>
                        change({
                          ...p,
                          sessionEffort: {
                            ...p.sessionEffort,
                            [s.id]: e.target.value as
                              | "easy"
                              | "moderate"
                              | "hard"
                              | "unknown",
                          },
                        })
                      }
                    >
                      <option value="unknown">Not set</option>
                      <option value="easy">Easy</option>
                      <option value="moderate">Moderate</option>
                      <option value="hard">Hard</option>
                    </select>
                  </label>
                  {onOpenSession && (
                    <button
                      className="button ghost"
                      onClick={() => onOpenSession(s)}
                    >
                      View original workout
                    </button>
                  )}
                </div>
              ))}
              {!d.sessions.length && (
                <p className="muted">No planned endurance sessions.</p>
              )}
              <ul className="planning-warnings">
                {d.messages.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
      </>}
      {view === "adjust" && <>
      <AdaptivePlanPanel key={week+":"+(adaptiveSessionId??"")+":"+(adaptiveIntent??"")} state={state} today={today} week={week} initialSessionId={adaptiveSessionId} initialIntent={adaptiveIntent} onChange={onChange} onDecide={onAdaptiveDecision} onOpenSession={onOpenSession}/>
      <section className="panel planning-section">
        <h2>Manual time-budget and source workout options</h2>
        <p>
          Choose sessions to skip, or look for a shorter workout below. Trainkit keeps completed sessions, skills lessons, linked bike-to-run sessions (bricks) and goal sessions out of these suggestions.
        </p>
        <div className="planning-fields">
          <label>
            Reason
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value as AdaptationAction);
                setPreview(null);
              }}
            >
              <option value="cap">Weekly time limit</option>
              <option value="travel">Travel / unavailable dates</option>
              <option value="missed">Record a missed session</option>
              <option value="return">Return after a break</option>
              <option value="recovery">Recovery context</option>
            </select>
          </label>
          {action === "cap" ? (
            <label>
              Weekly time limit (minutes)
              <input
                type="number"
                min="0"
                max="10080"
                value={cap}
                onChange={(e) => {
                  setCap(Math.max(0, Math.min(10080, Number(e.target.value))));
                  setPreview(null);
                }}
              />
            </label>
          ) : action !== "travel" ? (
            <label>
              Session to review
              <select
                value={selected}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="">Choose a session</option>
                {sessions
                  .filter((s) => s.status === "planned")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.date} · {s.title}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <p>Add travel dates in Availability, then return here to preview this week.</p>
          )}
          <button className="button primary" onClick={build}>
            Preview changes
          </button>
        </div>
        <div className="planning-substitute">
          <h3>I have a shorter window</h3>
          <p>
            Choose a shorter workout from another plan in the library. Read its requirements before swapping; it may have a different training purpose. Linked bike-to-run sessions, races and skills lessons cannot be swapped here.
          </p>
          <div className="planning-fields">
            <label>
              Session to replace
              <select
                value={alternativeSession}
                onChange={(e) => {
                  setAlternativeSession(e.target.value);
                  setAlternativeKey("");
                  setPreview(null);
                }}
              >
                <option value="">Choose a planned session</option>
                {sessions
                  .filter((s) => s.status === "planned" && s.date >= today)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.date} · {s.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Time available (minutes)
              <input
                type="number"
                min="1"
                max="1440"
                value={windowMinutes}
                onChange={(e) => {
                  setWindowMinutes(
                    Math.max(1, Math.min(1440, Number(e.target.value))),
                  );
                  setAlternativeKey("");
                  setPreview(null);
                }}
              />
            </label>
            <label>
              Replacement workout
              <select
                value={alternativeKey}
                onChange={(e) => {
                  setAlternativeKey(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="">Choose a replacement workout</option>
                {alternatives.map((a) => (
                  <option
                    key={`${a.reference.planId}:${a.reference.templateId}`}
                    value={`${a.reference.planId}:${a.reference.templateId}`}
                  >
                    {a.totalMinutes} total min · {a.plan.title} · week{" "}
                    {a.template.week}, session {a.template.sequence}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {windowSession && !alternatives.length && (
            <p>
              No workout in this sport fits the time available, including setup and travel. You can keep the original workout or preview skipping it above.
            </p>
          )}
          {chosenAlternative && (
            <div className="planning-source-alternative">
              <h4>
                {chosenAlternative.template.title} ·{" "}
                {chosenAlternative.plan.title}
              </h4>
              <p>
                {chosenAlternative.template.durationMin} min workout +{" "}
                {p.overhead[windowSession!.sport].setup +
                  p.overhead[windowSession!.sport].travel}{" "}
                min setup and travel = {chosenAlternative.totalMinutes} min total.
              </p>
              <p className="planning-prescription">
                {chosenAlternative.template.detail}
              </p>
              <p>
                <strong>Before you start:</strong>{" "}
                {chosenAlternative.plan.prerequisite}
              </p>
              <details>
                <summary>Original workout source</summary>
                <SourceLink href={chosenAlternative.template.sourceUrl} />
              </details>
              <button
                className="button primary"
                onClick={() => {
                  try {
                    setPreview(
                      makeAlternativeProposal(
                        state,
                        schedule,
                        p,
                        alternativeSession,
                        chosenAlternative.reference,
                        windowMinutes,
                      ),
                    );
                    setMessage("");
                  } catch (error) {
                    setMessage((error as Error).message);
                  }
                }}
              >
                Preview workout swap
              </button>
            </div>
          )}
        </div>
        {preview && (
          <div className="planning-proposal" aria-live="polite">
            <h3>
              {preview.reason} · {label(preview.week)} –{" "}
              {label(addCivilDays(preview.week, 6))}
            </h3>
            {preview.patches.length ? (
              <ul>
                {preview.patches.map((patch) => {
                  const s = schedule.find((s) => s.id === patch.sessionId);
                  if (!s)
                    return (
                      <li key={patch.sessionId}>
                        {patch.date ? label(patch.date) : "Session"} ·{" "}
                        {patch.title ?? patch.sessionId}: this session is no
                        longer in the current schedule. Generate a fresh
                        proposal before accepting.
                      </li>
                    );
                  return (
                    <li key={s.id}>
                      <strong>
                        {label(s.date)} · {s.title}
                      </strong>
                      <br />
                      Before: planned,{" "}
                      {s.durationMin === undefined
                        ? "duration unspecified"
                        : `${s.durationMin} min`}
                      . After: skipped on {label(s.date)}. You can still view the original workout.
                    </li>
                  );
                })}
              </ul>
            ) : !preview.alternativePatches?.length ? (
              <p>No schedule changes proposed.</p>
            ) : null}
            {preview.alternativePatches?.map((patch) => {
              const candidate = alternatives.find(
                  (a) =>
                    a.reference.planId === patch.after.planId &&
                    a.reference.templateId === patch.after.templateId,
                ),
                before = schedule.find((s) => s.id === patch.sessionId);
              return (
                <article key={patch.sessionId}>
                  <h4>{label(patch.date)} · workout swap</h4>
                  <p>
                    <strong>Before:</strong> {patch.title} ·{" "}
                    {before?.durationMin === undefined
                      ? "duration unspecified"
                      : `${before.durationMin} min workout`}
                  </p>
                  <p className="planning-prescription">{before?.detail}</p>
                  <p>
                    <strong>After:</strong> {candidate?.template.title} ·{" "}
                    {candidate?.template.durationMin} min workout on{" "}
                    {label(patch.date)} · {candidate?.totalMinutes} min total.
                  </p>
                  <p className="planning-prescription">
                    {candidate?.template.detail}
                  </p>
                  {candidate && (
                    <details>
                      <summary>Original workout source</summary>
                      <SourceLink href={candidate.template.sourceUrl} />
                    </details>
                  )}
                  <p>
                    The original source plan stays intact; the selected
                    substitute is recorded separately.
                  </p>
                </article>
              );
            })}
            <ul>
              {preview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <div className="planning-actions">
              <button
                className="button primary"
                disabled={
                  !preview.patches.length && !preview.alternativePatches?.length
                }
                onClick={() => decide("accepted")}
              >
                Save changes
              </button>
              <button
                className="button secondary"
                onClick={() => decide("declined")}
              >
                Dismiss changes
              </button>
            </div>
          </div>
        )}
      </section>
      <section className="panel planning-section">
        <h2>Your latest recovery records</h2>
        <p>
          Review how you have been feeling alongside your schedule. You choose whether to keep or skip a session.
        </p>
        <div className="planning-context">
          <div>
            <h3>Latest check-in</h3>
            {recentCheck ? (
              <p>
                {label(recentCheck.date)}
                <br />
                Fatigue {recentCheck.fatigue}/5 · stress {recentCheck.stress}/5
                · soreness {recentCheck.soreness}/5
                {recentCheck.sleepHours !== undefined
                  ? ` · sleep ${recentCheck.sleepHours} h`
                  : ""}
                {recentCheck.pain !== undefined
                  ? ` · pain ${recentCheck.pain}/10`
                  : ""}
                {recentCheck.illness ? " · illness reported" : ""}
                {recentCheck.notes ? ` · ${recentCheck.notes}` : ""}
              </p>
            ) : (
              <p>No check-in recorded.</p>
            )}
          </div>
          <div>
            <h3>Latest measurements</h3>
            {recentMetric ? (
              <p>
                {label(recentMetric.date)} · {recentMetric.source}
                <br />
                {recentMetric.sleepMinutes !== undefined
                  ? `Sleep ${display(recentMetric.sleepMinutes / 60)} h. `
                  : ""}
                {recentMetric.hrvMs !== undefined
                  ? `HRV ${recentMetric.hrvMs} ms.`
                  : ""}
              </p>
            ) : (
              <p>No sleep or HRV imported.</p>
            )}
            {recentHeart && (
              <p>
                {label(recentHeart.date)} · resting heart rate{" "}
                {recentHeart.restingHeartRate} bpm · {recentHeart.source}
              </p>
            )}
          </div>
        </div>
        <p>
          To review a session you may want to skip, choose “Recovery context” or “Return after a break” above, then preview the changes. These options help you adjust your schedule; they do not assess whether you are ready to train.
        </p>
        <button
          className="button secondary"
          onClick={() => {
            setAction("recovery");
            setPreview(null);
            document
              .getElementById("planning-weekly-review")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          Choose a session to review
        </button>
      </section>
      </>}
      {view === "calendar" && <>
      <section className="panel planning-section">
        <h2>Apple & Google calendar</h2>
        <p>
          Export an .ics file and import it in Apple Calendar or Google
          Calendar. Sessions with a start time use local time. Sessions without a start time appear as all-day events. Saved personal fueling plans are
          included for their linked sessions. Weekly review reminders follow
          your Weekly review preference ({weekStartsOn === 0 ? "Saturday" : "Sunday"}{" "}
          18:00 local, editable in your calendar). Importing again may duplicate
          events; this is a one-time
          file exchange, not live sync.
        </p>
        <label className="planning-check">
          <input
            type="checkbox"
            checked={reminders}
            onChange={(e) => setReminders(e.target.checked)}
          />
          Include a 30-minute calendar reminder (your calendar app controls
          delivery)
        </label>
        <div className="planning-actions">
          <button
            className="button secondary"
            onClick={() =>
              download(
                `trainkit-${week}.ics`,
                exportCalendar(sessions, p, reminders, {
                  fuel: state.athlete?.fuel,
                  weeklyReview: state.athlete?.reminder === "calendar",
                  weekStartsOn,
                  reviewWeek: week,
                  strength: state.athlete?.strength.filter(
                    (s) => s.date >= week && s.date <= addCivilDays(week, 6),
                  ),
                }),
              )
            }
          >
            Export this week
          </button>
          <button
            className="button secondary"
            onClick={() =>
              download(
                "trainkit-plan.ics",
                exportCalendar(schedule, p, reminders, {
                  fuel: state.athlete?.fuel,
                  weeklyReview: state.athlete?.reminder === "calendar",
                  weekStartsOn,
                  strength: state.athlete?.strength,
                }),
              )
            }
          >
            Export all planned sessions
          </button>
        </div>
        <label>
          Import busy calendar (.ics, local only)
          <input
            type="file"
            accept=".ics,text/calendar"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try {
                if (file.size > 2_000_000)
                  throw new Error("Calendar exceeds the 2 MB limit.");
                const result = importBusyCalendar(await file.text());
                const merged = [
                  ...new Map(
                    [...p.busy, ...result.blocks].map((b) => [b.id, b]),
                  ).values(),
                ];
                if (merged.length > 10000)
                  throw new Error(
                    "This import would exceed 10,000 busy blocks. Clear the current import or choose a smaller date range.",
                  );
                change({ ...p, busy: merged });
                setMessage(
                  `Imported ${result.blocks.length} busy blocks. ${result.warnings.join(" ")}`,
                );
              } catch (error) {
                setMessage((error as Error).message);
              }
            }}
          />
        </label>
        <p className="muted">
          Supported: non-recurring all-day, floating local, and UTC events with
          explicit end times. Recurrences, named TZID timezones, and
          DURATION-only events are skipped with warnings. UTC events are
          converted using this device’s timezone. Imported titles and dates
          remain in your local backup. Planned strength is exported as an
          all-day placeholder with its full routine.
        </p>
        <p>{p.busy.length} imported busy blocks.</p>
        {p.busy.length > 0 && (
          <button
            className="button ghost"
            onClick={() => change({ ...p, busy: [] })}
          >
            Clear imported busy calendar
          </button>
        )}
      </section>
      </>}
      {view === "adjust" && <>
      <section className="panel planning-section">
        <h2>Decision history</h2>
        {!p.history.length ? (
          <p>No decisions yet.</p>
        ) : (
          <ul className="planning-list">
            {p.history.map((h) => (
              <li key={h.id}>
                <span>
                  <strong>{h.reason}</strong>
                  <br />
                  {label(h.week)} · {h.decision} ·{" "}
                  {h.patches.length + (h.alternativePatches?.length ?? 0)}{" "}
                  session changes
                  {h.patches.map((patch) => (
                    <span
                      className="planning-history-session"
                      key={patch.sessionId}
                    >
                      {patch.date ? label(patch.date) : "Recorded session"} ·{" "}
                      {patch.title ?? patch.sessionId} ·{" "}
                      {patch.before?.date??patch.date??"Original date"} → {patch.after.date??patch.date??"Same date"} · {patch.before?.status??"planned"} → {patch.after.status??"planned"}{patch.after.durationMin!==patch.before?.durationMin&&patch.after.durationMin!==undefined?" · "+patch.after.durationMin+" min booking":""}
                    </span>
                  ))}
                  {h.alternativePatches?.map((patch) => (
                    <span
                      className="planning-history-session"
                      key={patch.sessionId}
                    >
                      {label(patch.date)} · {patch.title} → source substitution
                      ({patch.after.planId}, {patch.after.templateId})
                    </span>
                  ))}
                  <br />
                  <small>{new Date(h.createdAt).toLocaleString()}</small>
                </span>
                {h.decision === "accepted" && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      const result = undoAdaptation(state, h.id,today);
                      onChange(result.state);
                      setPreview(null);
                      setMessage(
                        h.adaptive&&result.restored===0&&result.preserved>0?"The adaptive decision cannot be safely undone as a whole. Later edits, linked/completed work or calendar conflicts were preserved.":`Undid ${result.restored} change${result.restored === 1 ? "" : "s"}; preserved ${result.preserved} subsequently changed entries. Later independent edits were preserved.`,
                      );
                    }}
                  >
                    Undo decision
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      </>}
      <p className="planning-status" role="status">
        {message}
      </p>
    </div>
  );
}
