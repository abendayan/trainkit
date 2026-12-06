import HistoryComparisonPanel from "./HistoryComparisonPanel";
import TerrainPanel from "./TerrainPanel";
import SegmentPanel from "./SegmentPanel";
import TrackQualityPanel from "./TrackQualityPanel";
import { useState } from "react";
import type { FormEvent } from "react";
import type { AppState, ScheduledSession, Sport, Workout } from "../../types";
import { formatPace } from "../../lib/analytics";
import {
  comparableRuns,
  detailError,
  measuredPowerRecords,
  workoutSplitConsistency,
  sportSummary,
} from "./analysis";
import {
  duplicateCandidates,
  emptyInsights,
  includedWorkouts,
  matchSuggestions,
  matchWorkout,
  sourcePrescription,
  effectivePrescription,
  validateWorkoutDetail,
} from "./model";
import type { InsightsState, SessionMatch, WorkoutDetail } from "./model";
import "./insights.css";
import SportMeasurements from "./SportMeasurements";
export { includedWorkouts, validateInsights, emptyInsights } from "./model";
export type { InsightsState } from "./model";

const sportName = { run: "Running", bike: "Cycling", swim: "Swimming" };
const activityLabel = (w: Workout) =>
  `${w.date} · ${sportName[w.sport]} · ${w.durationMin.toFixed(1)} min · ${w.sourceName}`;
const measurement = (n: number | undefined, unit: string) =>
  n == null ? "Not recorded" : `${Number(n.toFixed(2))} ${unit}`;
const inputNumber = (data: FormData, key: string) => {
  const v = String(data.get(key) ?? "").trim();
  return v === "" ? undefined : Number(v);
};
const fieldLabels: [keyof WorkoutDetail, string][] = [
  ["environment", "Environment (indoor, outdoor, pool, open water)"],
  ["route", "Route / course"],
  ["equipment", "Equipment"],
  ["conditions", "Conditions (surface, weather, water)"],
];

export default function InsightsHub({
  state,
  schedule,
  onChange,
  sportFilter = "all",
}: {
  sportFilter?: Sport | "all";
  state: AppState;
  schedule: ScheduledSession[];
  onChange: (next: AppState) => void;
}) {
  const insights = state.insights ?? emptyInsights();
  const [selectedId, setSelectedId] = useState("");
  const [selectedSport, setAnalysisSport] = useState<Sport>("run");
  const analysisSport = sportFilter === "all" ? selectedSport : sportFilter;
  const [trainer, setTrainer] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const workouts = state.workouts.filter(workout => sportFilter === "all" || workout.sport === sportFilter).sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  );
  const selected = workouts.find((w) => w.id === selectedId);
  const included = includedWorkouts(workouts, insights);
  const save = (next: InsightsState, notice: string) => {
    const nextState = { ...state, insights: next };
    onChange(nextState);
    setError("");
    setMessage(notice);
  };
  const toggleExclude = (id: string) => {
    const excluded = insights.excludedWorkoutIds.includes(id);
    save(
      {
        ...insights,
        excludedWorkoutIds: excluded
          ? insights.excludedWorkoutIds.filter((x) => x !== id)
          : [...insights.excludedWorkoutIds, id],
      },
      excluded
        ? "Activity included in analysis."
        : "Activity excluded from analysis. Your saved activity and plan link are kept.",
    );
  };
  const summaries = (["run", "bike", "swim"] as const).filter(sport => sportFilter === "all" || sport === sportFilter).map((sport) => ({
    sport,
    ...sportSummary(workouts, insights, sport),
  }));
  const duplicates = duplicateCandidates(workouts);
  const analysisWorkouts = included.filter((w) => w.sport === analysisSport);
  const trainers = [
    ...new Set(
      [
        ...included
          .filter((w) => w.sport === "bike")
          .map((w) => insights.perWorkout[w.id]?.trainer?.trim()),
        ...insights.ftpHistory.map((f) => f.trainer.trim()),
      ].filter((v): v is string => !!v),
    ),
  ].sort();
  const power = measuredPowerRecords(workouts, insights, trainer);
  const ftp = insights.ftpHistory
    .filter(
      (f) => f.trainer.trim().toLowerCase() === trainer.trim().toLowerCase(),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const runGroups = comparableRuns(workouts, insights);
  return (
    <section className="tk-insights" aria-label="Recorded training insights">
      <div className="tk-insights-heading">
        <span className="eyebrow">PLANNED & RECORDED</span>
        <h2>Workout details & plan matches</h2>
        <p>
          Link activities to your plan, review duplicate recordings, and compare measurements for each sport.
        </p>
      </div>
      {message && (
        <p role="status" className="tk-notice">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="tk-error">
          {error}
        </p>
      )}
      <div className="tk-stat-grid">
        {summaries.map((s) => (
          <article key={s.sport}>
            <h3>{sportName[s.sport]}</h3>
            <strong>
              {s.sessions} {s.sessions === 1 ? "activity" : "activities"} · {measurement(s.minutes, "min")}
            </strong>
            <p>
              {measurement(s.distanceKm, "km")} · distance recorded for{" "}
              {s.distanceSamples}/{s.sessions}
            </p>
            <p>
              Climbing: {measurement(s.elevationM, "m")} ({s.elevationSamples}/
              {s.sessions} recorded)
            </p>
          </article>
        ))}
      </div>

      <section className="tk-card">
        <h3>Match a recorded activity</h3>
        <p>
          Suggestions use the same sport within two calendar days. Review every
          choice. A match does not change a planned session’s status; skills
          lessons still require their own completion check.
        </p>
        <label>
          Recorded activity
          <select
            value={selected?.id ?? ""}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setMessage("");
              setError("");
            }}
          >
            <option value="">Choose an activity</option>
            {workouts.map((w) => (
              <option key={w.id} value={w.id}>
                {activityLabel(w)}
                {insights.excludedWorkoutIds.includes(w.id)
                  ? " · excluded"
                  : ""}
              </option>
            ))}
          </select>
        </label>
        {!workouts.length && <p>Log or import an activity to get started.</p>}
        {selected && (
          <div key={selected.id} className="tk-activity-editor">
            <HistoryComparisonPanel key={selected.id} state={state} workout={selected} />
            {selected.track && <TrackQualityPanel track={selected.track} sport={selected.sport} />}
            {selected.track && <TerrainPanel workout={selected} />}
            {selected.track && <SegmentPanel state={state} schedule={schedule} workout={selected} onSave={segmentReview=>onChange({...state,workouts:state.workouts.map(w=>w.id===selected.id?{...w,segmentReview}:w)})} />}
            {detailError(insights.perWorkout[selected.id] ?? {}, selected) && (
              <p className="tk-error" role="status">
                Saved measurements need review after this activity’s totals
                changed.{" "}
                {detailError(insights.perWorkout[selected.id] ?? {}, selected)}{" "}
                Open the measurements editor to correct them; the original
                entries are retained.
              </p>
            )}
            <div className="tk-inline">
              <strong>{activityLabel(selected)}</strong>
              <button type="button" onClick={() => toggleExclude(selected.id)}>
                {insights.excludedWorkoutIds.includes(selected.id)
                  ? "Include in analysis"
                  : "Exclude from analysis"}
              </button>
            </div>
            <MatchingEditor
              state={state}
              workout={selected}
              schedule={schedule}
              insights={insights}
              onSave={save}
              onError={setError}
            />
            <form
              className="tk-quick-rpe"
              onSubmit={(e) => {
                e.preventDefault();
                const rpe = inputNumber(new FormData(e.currentTarget), "rpe");
                if (
                  rpe != null &&
                  (!Number.isFinite(rpe) || rpe < 0 || rpe > 10)
                ) {
                  setError("RPE must be between 0 and 10.");
                  return;
                }
                onChange({
                  ...state,
                  workouts: state.workouts.map((w) =>
                    w.id === selected.id ? { ...w, rpe } : w,
                  ),
                });
                setError("");
                setMessage("Perceived effort updated.");
              }}
            >
              <label>
                How hard did it feel? (RPE, 0–10)
                <input
                  name="rpe"
                  type="number"
                  min="0"
                  max="10"
                  step="0.5"
                  defaultValue={selected.rpe ?? ""}
                />
              </label>
              <button type="submit">Save effort rating</button>
            </form>
            <details>
              <summary>Record sport measurements and context</summary>
              <DetailEditor
                workout={selected}
                detail={insights.perWorkout[selected.id] ?? {}}
                onSave={(detail) =>
                  save(
                    {
                      ...insights,
                      perWorkout: {
                        ...insights.perWorkout,
                        [selected.id]: detail,
                      },
                    },
                    "Activity measurements saved.",
                  )
                }
                onError={setError}
              />
            </details>
          </div>
        )}
        <h4>Accepted matches ({insights.matches.length})</h4>
        {!insights.matches.length ? (
          <p>
            No accepted matches. Unmatched activities still count in analysis
            unless excluded.
          </p>
        ) : (
          <div
            className="tk-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Accepted activity matches"
          >
            <table>
              <thead>
                <tr>
                  <th>Planned session</th>
                  <th>Recorded activity</th>
                  <th>Selected target → actual</th>
                  <th>Outcome</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {insights.matches.map((m) => {
                  const s = schedule.find((s) => s.id === m.sessionId);
                  const w = workouts.find((w) => w.id === m.workoutId);
                  return (
                    <tr key={m.sessionId}>
                      <td>
                        {s
                          ? `${s.date} · ${s.title}`
                          : "Session no longer scheduled"}
                        {s?.progression === "skills" && (
                          <small>Skills completion remains separate</small>
                        )}
                      </td>
                      <td>
                        {w ? activityLabel(w) : "Activity no longer present"}
                        {insights.excludedWorkoutIds.includes(m.workoutId) && (
                          <small>Excluded from analysis</small>
                        )}
                      </td>
                      <td>
                        {measurement(
                          s
                            ? effectivePrescription(state, s)?.durationMin
                            : undefined,
                          "min",
                        )}{" "}
                        → {measurement(w?.durationMin, "min")}
                        <br />
                        {measurement(
                          s
                            ? effectivePrescription(state, s)?.distanceKm
                            : undefined,
                          "km",
                        )}{" "}
                        → {measurement(w?.distanceKm, "km")}
                        <small>
                          Calendar block: {measurement(s?.durationMin, "min")}
                        </small>
                        {s?.substitutionSource && (
                          <small>
                            Original plan target:{" "}
                            {measurement(
                              sourcePrescription(state, s)?.durationMin,
                              "min",
                            )}{" "}
                            /{" "}
                            {measurement(
                              sourcePrescription(state, s)?.distanceKm,
                              "km",
                            )}
                          </small>
                        )}
                      </td>
                      <td>{m.outcome === "full" ? "Completed in full" : m.outcome === "partial" ? "Partially completed" : "Replacement workout"}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            save(
                              {
                                ...insights,
                                matches: insights.matches.filter(
                                  (x) => x.sessionId !== m.sessionId,
                                ),
                              },
                              "Link removed. Your activity and planned session are kept.",
                            )
                          }
                        >
                          Unlink
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <details className="tk-card">
        <summary>
          Review possible duplicate recordings ({duplicates.length})
        </summary>
        <p>
          These recordings have the same sport and date, similar duration and distance, and nearby start times when available. Check each pair before excluding one from your totals. Separate sessions can look similar, and excluded recordings remain saved.
        </p>
        {!duplicates.length && <p>No possible duplicates found.</p>}
        {duplicates.map(([a, b]) => (
          <div className="tk-duplicate" key={`${a.id}:${b.id}`}>
            {[a, b].map((w) => (
              <div key={w.id}>
                <span>
                  {activityLabel(w)} · {measurement(w.distanceKm, "km")}
                  {w.startDate ? ` · ${w.startDate}` : " · start time missing"}
                </span>
                <button type="button" onClick={() => toggleExclude(w.id)}>
                  {insights.excludedWorkoutIds.includes(w.id)
                    ? "Restore to analysis"
                    : "Exclude recording"}
                </button>
              </div>
            ))}
          </div>
        ))}
      </details>

      <section className="tk-card">
        <h3>Sport measurements</h3>
        {sportFilter === "all" && <label>
          Sport
          <select
            value={analysisSport}
            onChange={(e) => setAnalysisSport(e.target.value as Sport)}
          >
            {(["run", "bike", "swim"] as const).map((s) => (
              <option key={s} value={s}>
                {sportName[s]}
              </option>
            ))}
          </select>
        </label>}
        <p>
          All dates · {analysisWorkouts.length} {analysisWorkouts.length === 1 ? "activity" : "activities"} included. Tables show
          recorded values; differences do not establish a change in fitness.
        </p>
        <SportMeasurements key={analysisSport} workouts={analysisWorkouts} sport={analysisSport} details={insights.perWorkout} />
        {analysisSport === "run" && (
          <>
            <h4>Heart rate in comparable runs</h4>
            <p>
              Grouped by matching recording source, recorded distance, intent, route, environment,
              conditions, equipment and elevation (when supplied), with pace
              rounded to 0.1 min/km. Heart rate is a whole-activity average.
            </p>
            {!runGroups.length && (
              <p>
                No repeated runs with sufficient matching context and recorded
                heart rate yet.
              </p>
            )}
            {runGroups.map((g, i) => (
              <div key={i}>
                <p className="tk-context">{g.context}</p>
                <div
                  className="tk-table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={`Comparable runs ${i + 1}`}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Time</th>
                        <th>Pace</th>
                        <th>Average heart rate</th>
                        <th>RPE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.workouts.map((w) => (
                        <tr key={w.id}>
                          <td>{w.date}</td>
                          <td>{measurement(w.durationMin, "min")}</td>
                          <td>
                            {formatPace(w.durationMin, w.distanceKm!, "run")}
                          </td>
                          <td>{measurement(w.avgHeartRate, "bpm")}</td>
                          <td>{w.rpe ?? "Not recorded"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </>
        )}
        {analysisSport === "bike" && (
          <>
            <h4>Power records & FTP tests</h4>
            <label>
              Same trainer / power source
              <select
                value={trainer}
                onChange={(e) => setTrainer(e.target.value)}
              >
                <option value="">
                  Choose a recorded trainer or power source
                </option>
                {trainers.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <p>
              Power records show measurements you entered for specific durations. Functional threshold power (FTP) entries come from tests you record separately; Trainkit does not estimate FTP from these power records.
            </p>
            <div
              className="tk-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Measured cycling power records"
            >
              <table>
                <thead>
                  <tr>
                    <th>Duration</th>
                    <th>Best recorded power</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {power.map((p) => (
                    <tr key={p.durationSec}>
                      <td>{p.durationSec} sec</td>
                      <td>{p.watts} W</td>
                      <td>{p.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!power.length && <p>No measured power entries for this source.</p>}
            <h4>Recorded FTP tests</h4>
            <div
              className="tk-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="FTP test history"
            >
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>FTP</th>
                    <th>Test / method</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {ftp.map((f) => (
                    <tr key={f.id}>
                      <td>{f.date}</td>
                      <td>{f.watts} W</td>
                      <td>{f.method}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            save(
                              {
                                ...insights,
                                ftpHistory: insights.ftpHistory.filter(
                                  (x) => x.id !== f.id,
                                ),
                              },
                              "FTP entry removed.",
                            )
                          }
                        >
                          Remove entry
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!ftp.length && <p>No recorded FTP tests for this source.</p>}
            <FtpForm
              onAdd={(entry) =>
                save(
                  { ...insights, ftpHistory: [...insights.ftpHistory, entry] },
                  "Recorded FTP test saved.",
                )
              }
              onError={setError}
            />
          </>
        )}
        {analysisSport === "swim" && (
          <>
            <h4>Recorded swim pace & continuous distance</h4>
            <p>
              Pace uses the total activity time and distance, including any
              rests within that time. Compare rows with the same stroke, pool
              length and context.
            </p>
            <div
              className="tk-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Swimming measurements"
            >
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Distance</th>
                    <th>Pace /100m</th>
                    <th>Continuous distance</th>
                    <th>Stroke / pool / context</th>
                  </tr>
                </thead>
                <tbody>
                  {analysisWorkouts.map((w) => {
                    const d = insights.perWorkout[w.id];
                    return (
                      <tr key={w.id}>
                        <td>{w.date}</td>
                        <td>
                          {measurement(
                            w.distanceKm == null
                              ? undefined
                              : w.distanceKm * 1000,
                            "m",
                          )}
                        </td>
                        <td>
                          {w.distanceKm
                            ? formatPace(w.durationMin, w.distanceKm, "swim")
                            : "Not recorded"}
                        </td>
                        <td>
                          {d?.continuousSwimDistanceM != null &&
                          w.distanceKm != null &&
                          d.continuousSwimDistanceM > w.distanceKm * 1000
                            ? "Needs review: exceeds total distance"
                            : measurement(d?.continuousSwimDistanceM, "m")}
                        </td>
                        <td>
                          {d?.stroke || "Stroke missing"} ·{" "}
                          {measurement(d?.poolLengthM, "m pool")}
                          <br />
                          {[
                            d?.environment,
                            d?.route,
                            d?.conditions,
                            d?.equipment,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Context missing"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <h4>
          {analysisSport === "swim"
            ? "Repeat consistency"
            : "Interval consistency"}
        </h4>
        <p>
          This compares split times for repeats of the same distance within one activity. A lower variation means more even times. Variation is calculated as the standard deviation divided by the average split time.
        </p>
        <div
          className="tk-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Interval consistency"
        >
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Repeats</th>
                <th>Average time</th>
                <th>Time variation</th>
              </tr>
            </thead>
            <tbody>
              {analysisWorkouts.flatMap((w) =>
                workoutSplitConsistency(w, insights.perWorkout[w.id]).map(
                  (s) => (
                    <tr key={`${w.id}:${s.distanceM}`}>
                      <td>{w.date}</td>
                      <td>
                        {s.count} × {s.distanceM} m
                      </td>
                      <td>{s.meanSec.toFixed(1)} sec</td>
                      <td>{s.variationPct.toFixed(1)}%</td>
                    </tr>
                  ),
                ),
              )}
            </tbody>
          </table>
        </div>
        {!analysisWorkouts.some(
          (w) => workoutSplitConsistency(w, insights.perWorkout[w.id]).length,
        ) && (
          <p>
            Enter at least two actual splits at the same distance in an activity
            to compare them.
          </p>
        )}
        <h4>Recorded elevation over time</h4>
        <div
          className="tk-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Recorded elevation"
        >
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Climbing</th>
                <th>Route / source context</th>
              </tr>
            </thead>
            <tbody>
              {analysisWorkouts
                .filter((w) => (insights.perWorkout[w.id]?.elevationM ?? w.elevationM) != null)
                .map((w) => (
                  <tr key={w.id}>
                    <td>{w.date}</td>
                    <td>
                      {measurement(insights.perWorkout[w.id]?.elevationM ?? w.elevationM, "m")}
                    </td>
                    <td>
                      {insights.perWorkout[w.id]?.route || "Route missing"} ·{" "}
                      {w.sourceName}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!analysisWorkouts.some(
          (w) => (insights.perWorkout[w.id]?.elevationM ?? w.elevationM) != null,
        ) && <p>No elevation measurements recorded.</p>}
      </section>
    </section>
  );
}

function MatchingEditor({
  state,
  workout,
  schedule,
  insights,
  onSave,
  onError,
}: {
  state: AppState;
  workout: Workout;
  schedule: ScheduledSession[];
  insights: InsightsState;
  onSave: (next: InsightsState, message: string) => void;
  onError: (error: string) => void;
}) {
  const [sessionId, setSessionId] = useState("");
  const [outcome, setOutcome] = useState<SessionMatch["outcome"]>("full");
  const match = insights.matches.find((m) => m.workoutId === workout.id);
  const suggestions = matchSuggestions(workout, schedule, insights);
  const available = schedule.filter(
    (s) => !insights.matches.some((m) => m.sessionId === s.id),
  );
  const candidate = available.find((s) => s.id === sessionId);
  if (match)
    return (
      <p>
        This activity has an accepted {match.outcome} match. Use Unlink in the
        accepted matches table to change it.
      </p>
    );
  if (insights.excludedWorkoutIds.includes(workout.id))
    return <p>Include this activity in analysis before accepting a match.</p>;
  return (
    <form
      className="tk-form-grid"
      onSubmit={(e) => {
        e.preventDefault();
        if (!candidate) {
          onError("Choose a planned session.");
          return;
        }
        try {
          onSave(
            matchWorkout(insights, candidate, workout, outcome),
            "Match accepted. Planned session status is unchanged.",
          );
        } catch (error) {
          onError(
            error instanceof Error
              ? error.message
              : "Unable to match activity.",
          );
        }
      }}
    >
      <p className="tk-full">
        {suggestions.length > 1
          ? `${suggestions.length} possible nearby sessions. Choose explicitly; no match is automatic.`
          : suggestions.length === 1
            ? "One nearby session suggested. Review the targets before accepting."
            : "No nearby same-sport suggestion. Leave unmatched or choose a session manually."}
      </p>
      <label>
        Planned session
        <select
          required
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
        >
          <option value="">Choose a session</option>
          {suggestions.length > 0 && (
            <optgroup label="Same sport · within two days">
              {suggestions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.date} · {s.title}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Other available sessions">
            {available
              .filter((s) => !suggestions.some((x) => x.id === s.id))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.date} · {sportName[s.sport]} · {s.title}
                  {s.status === "skipped" ? " · skipped" : ""}
                </option>
              ))}
          </optgroup>
        </select>
      </label>
      <label>
        Recorded outcome
        <select
          value={outcome}
          onChange={(e) =>
            setOutcome(e.target.value as SessionMatch["outcome"])
          }
        >
          <option value="full">Full session</option>
          <option value="partial">Partial session</option>
          <option value="substitution">Substitution</option>
        </select>
      </label>
      {candidate && (
        <p className="tk-full">
          Planned workout target:{" "}
          {measurement(
            effectivePrescription(state, candidate)?.durationMin,
            "min",
          )}{" "}
          /{" "}
          {measurement(
            effectivePrescription(state, candidate)?.distanceKm,
            "km",
          )}
          .
          {candidate.substitutionSource && (
            <>
              {" "}
              Original plan target:{" "}
              {measurement(
                sourcePrescription(state, candidate)?.durationMin,
                "min",
              )}{" "}
              /{" "}
              {measurement(
                sourcePrescription(state, candidate)?.distanceKm,
                "km",
              )}
              .
            </>
          )}
          Calendar block: {measurement(candidate.durationMin, "min")}. Actual:{" "}
          {measurement(workout.durationMin, "min")} /{" "}
          {measurement(workout.distanceKm, "km")}.
          {candidate.progression === "skills"
            ? " This skills lesson requires its separate completion check."
            : ""}
        </p>
      )}
      <button type="submit">Accept match</button>
    </form>
  );
}

function DetailEditor({
  workout,
  detail,
  onSave,
  onError,
}: {
  workout: Workout;
  detail: WorkoutDetail;
  onSave: (detail: WorkoutDetail) => void;
  onError: (message: string) => void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: WorkoutDetail = { ...detail };
    for (const key of [
      "environment",
      "route",
      "equipment",
      "conditions",
      ...(workout.sport === "bike" ? ["trainer"] : []),
      ...(workout.sport === "swim" ? ["stroke"] : []),
    ] as const) {
      const value = String(data.get(key) ?? "").trim();
      if (value) Object.assign(next, { [key]: value });
      else delete next[key as keyof WorkoutDetail];
    }
    const numericKeys =
      workout.sport === "swim"
        ? (["elevationM", "poolLengthM", "continuousSwimDistanceM"] as const)
        : (["elevationM"] as const);
    for (const key of numericKeys) {
      const value = inputNumber(data, key);
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    try {
      const parseRows = (key: string) =>
        String(data.get(key) ?? "")
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => {
            const cells = line.split(",").map((s) => s.trim());
            if (
              cells.length > 2 ||
              !cells[0] ||
              (cells.length === 2 && !cells[1])
            )
              throw new Error(
                "Use one row per recording with seconds, metres (or seconds, watts for power).",
              );
            return cells.map(Number);
          });
      next.splits = parseRows("splits").map(([durationSec, distanceM]) => ({
        durationSec,
        ...(distanceM === undefined ? {} : { distanceM }),
      }));
      if (workout.sport === "bike")
        next.power = parseRows("power").map(([durationSec, watts]) => ({
          durationSec,
          watts,
        }));
      if (!validateWorkoutDetail(next))
        throw new Error(
          "Check measurements: use positive seconds, metres and watts; climbing can be zero. Text fields allow up to 300 characters.",
        );
      const error = detailError(next, workout);
      if (error) throw new Error(error);
      onSave(next);
    } catch (error) {
      onError(
        error instanceof Error ? error.message : "Check your measurements.",
      );
    }
  };
  return (
    <form className="tk-form-grid" onSubmit={submit}>
      {fieldLabels.map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            name={key}
            maxLength={300}
            defaultValue={(detail[key] as string) ?? ""}
          />
        </label>
      ))}
      <label>
        Climbing / elevation gain (metres)
        <input
          name="elevationM"
          type="number"
          min="0"
          max="30000"
          step="any"
          defaultValue={detail.elevationM ?? ""}
        />
      </label>
      {workout.sport === "bike" && (
        <label>
          Trainer / power measurement source
          <input
            name="trainer"
            maxLength={300}
            defaultValue={detail.trainer ?? ""}
            placeholder="e.g. trainer model or power meter"
          />
        </label>
      )}
      {workout.sport === "swim" && (
        <>
          <label>
            Stroke
            <input
              name="stroke"
              maxLength={300}
              defaultValue={detail.stroke ?? ""}
            />
          </label>
          <label>
            Pool length (metres)
            <input
              name="poolLengthM"
              type="number"
              min="1"
              max="1000"
              step="any"
              defaultValue={detail.poolLengthM ?? ""}
            />
          </label>
          <label>
            Longest continuous swim (metres)
            <input
              name="continuousSwimDistanceM"
              type="number"
              min="1"
              max="100000"
              step="any"
              defaultValue={detail.continuousSwimDistanceM ?? ""}
            />
          </label>
        </>
      )}
      <label className="tk-full">
        Interval splits (seconds, metres) — one per line
        <textarea
          name="splits"
          rows={4}
          defaultValue={
            detail.splits
              ?.map(
                (s) =>
                  `${s.durationSec}${s.distanceM == null ? "" : `, ${s.distanceM}`}`,
              )
              .join("\n") ?? ""
          }
          placeholder="60, 200&#10;62, 200"
        />
        <small>
          For example, 60, 200 means 200 metres in 60 seconds. Distance is optional, but is needed to compare repeats of the same distance.
        </small>
      </label>
      {workout.sport === "bike" && (
        <label className="tk-full">
          Power records (seconds, average watts) — one per line
          <textarea
            name="power"
            rows={3}
            defaultValue={
              detail.power
                ?.map((p) => `${p.durationSec}, ${p.watts}`)
                .join("\n") ?? ""
            }
            placeholder="60, 300&#10;300, 240"
          />
          <small>
            Enter readings from your device or test. Do not enter target or
            estimated power.
          </small>
        </label>
      )}
      <button type="submit">Save measurements</button>
      <small className="tk-full">
        Leave unavailable fields blank. Clear a saved value and save to remove
        it.
      </small>
    </form>
  );
}

function FtpForm({
  onAdd,
  onError,
}: {
  onAdd: (entry: InsightsState["ftpHistory"][number]) => void;
  onError: (message: string) => void;
}) {
  return (
    <details>
      <summary>Add a recorded FTP test</summary>
      <form
        className="tk-form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const watts = inputNumber(data, "watts");
          const date = String(data.get("date"));
          const trainer = String(data.get("trainer")).trim();
          const method = String(data.get("method")).trim();
          if (
            !watts ||
            !Number.isFinite(watts) ||
            watts < 1 ||
            watts > 2000 ||
            !date ||
            !trainer ||
            !method
          ) {
            onError(
              "Enter a test date, FTP between 1 and 2000 W, trainer/source and test method.",
            );
            return;
          }
          onAdd({ id: crypto.randomUUID(), date, watts, trainer, method });
          form.reset();
        }}
      >
        <label>
          Test date
          <input
            type="date"
            name="date"
            required
            min="1900-01-01"
            max="2200-12-31"
          />
        </label>
        <label>
          Recorded FTP (watts)
          <input
            type="number"
            name="watts"
            min="1"
            max="2000"
            step="any"
            required
          />
        </label>
        <label>
          Trainer / power source
          <input name="trainer" maxLength={300} required />
        </label>
        <label>
          Test method / protocol
          <input name="method" maxLength={300} required />
        </label>
        <button type="submit">Save FTP test</button>
      </form>
    </details>
  );
}
