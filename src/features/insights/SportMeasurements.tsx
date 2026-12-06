import { useState } from "react";
import AnalysisMethods from "./AnalysisMethods";
import type { Sport, Workout } from "../../types";
import { formatPace } from "../../lib/analytics";
import { emptyInsights } from "./model";
import type { WorkoutDetail } from "./model";
import { workoutMeasurementAnalysis, workoutMetricValues, workoutMetricLabel } from "./analysis";
import { workoutMetricDefinitions, workoutMetricKeys } from "../../../server/workout-metrics.js";

const labels = { run: "Running", bike: "Cycling", swim: "Swimming" };
const value = (number: number | undefined, unit: string) => number === undefined
  ? "Not recorded" : `${Number(number.toFixed(1)).toLocaleString()} ${unit}`;
const measured = (number: number | undefined, allowZero = false) =>
  number !== undefined && Number.isFinite(number) && (allowZero ? number >= 0 : number > 0) ? number : undefined;

/** Recorded totals only; interval power and manual fitness tests stay separate. */
export function workoutMeasurements(workout: Workout, detail?: WorkoutDetail) {
  return {
    pace: measured(workout.distanceKm) !== undefined && measured(workout.durationMin) !== undefined
      ? formatPace(workout.durationMin, workout.distanceKm!, workout.sport) : undefined,
    heartRate: measured(workout.avgHeartRate),
    power: workout.sport !== "swim" ? measured(workout.avgPowerWatts) : undefined,
    elevation: workout.sport !== "swim" ? measured(detail?.elevationM ?? workout.elevationM, true) : undefined,
    strokes: workout.sport === "swim" ? measured(workout.swimStrokeCount) : undefined,
    pool: workout.sport === "swim" ? measured(detail?.poolLengthM ?? workout.poolLengthM) : undefined,
    manualElevation: detail?.elevationM !== undefined,
    manualPool: detail?.poolLengthM !== undefined,
  };
}

export default function SportMeasurements({ workouts, sport, details }: {
  workouts: Workout[]; sport: Sport; details: Record<string, WorkoutDetail>;
}) {
  const [requestedPage, setRequestedPage] = useState(0);
  const [requestedSource, setRequestedSource] = useState("");
  const sources = [...new Set(workouts.filter(workout => workout.sport === sport).map(workout => workout.sourceName))].sort();
  const source = sources.includes(requestedSource) ? requestedSource : "";
  const rows = workouts.filter(workout => workout.sport === sport && (!source || workout.sourceName === source)).map(workout => ({
    workout, values: workoutMetricValues(workout, details[workout.id]), ...workoutMeasurements(workout, details[workout.id]),
  }));
  const analysis = workoutMeasurementAnalysis(workouts, { ...emptyInsights(), perWorkout: details }, sport, source);
  const count = (field: "pace" | "heartRate" | "power" | "elevation" | "strokes" | "pool") => rows.filter(row => row[field] !== undefined).length;
  const pageCount = Math.max(1, Math.ceil(rows.length / 20));
  const page = Math.min(requestedPage, pageCount - 1);
  const shown = rows.slice(page * 20, (page + 1) * 20);
  return <section aria-label={`${labels[sport]} recorded measurements`}>
    <h4>Recorded workout measurements</h4>
    {sources.length > 1 && <label>Recording source<select value={source} onChange={event => { setRequestedSource(event.target.value); setRequestedPage(0); }}>
      <option value="">All recording sources</option>{sources.map(name => <option key={name} value={name}>{name || "Source not supplied"}</option>)}
    </select></label>}
    {sources.length > 1 && !source && <p className="tiny muted">These summaries combine recording sources. Select one source for more consistent comparisons; exclude duplicate activities above to avoid counting the same session twice.</p>}
    <AnalysisMethods />
    <p>
      {rows.length} {labels[sport].toLowerCase()} {rows.length === 1 ? "activity" : "activities"} included · {sport === "bike" ? "speed" : "pace"} {count("pace")}/{rows.length} · average heart rate {count("heartRate")}/{rows.length}
      {sport === "swim" ? ` · strokes ${count("strokes")}/${rows.length} · pool length ${count("pool")}/${rows.length}`
        : ` · average power ${count("power")}/${rows.length} · climbing ${count("elevation")}/${rows.length}`} recorded.
    </p>
    <p className="tiny muted">Pace or speed uses each recording’s total duration and distance. A blank reading means it was not recorded, was not shared by the source, or Health read access is limited. Workout averages describe that activity. Values you enter yourself are labeled separately.</p>
    {rows.some(row => row.workout.source === "apple-health" && row.heartRate === undefined) && <p className="tiny muted">To add measurements to older Health activities, use Your data → Apple Health → Update Health access on your iPhone, or reimport your Health export.</p>}
    {rows.length > 0 && <>
      <h4>Measurement summary</h4>
      <p className="tiny muted">Totals use recorded activities only. Averages are weighted by each activity’s duration. The Activities recorded column shows how many activities include each measurement. Ranges show the lowest and highest workout values; these differences alone do not show a change in fitness. Running step rate is estimated from recorded steps divided by active workout minutes; it is not a measured cadence trace.</p>
      <div className="tk-table-scroll" tabIndex={0} role="region" aria-label={`${labels[sport]} measurement analysis`}>
        <table>
          <thead><tr><th scope="col">Measurement</th><th scope="col">Activities recorded</th><th scope="col">Summary</th><th scope="col">Workout range</th></tr></thead>
          <tbody>{analysis.map(metric => <tr key={metric.key}>
            <th scope="row">{metric.label}</th><td>{metric.count}/{metric.total}</td>
            <td>{metric.aggregate === "range" && metric.count ? "See range" : value(metric.value, metric.unit)}{metric.value !== undefined && <small>{metric.aggregate === "sum" ? "Total" : metric.aggregate === "min" ? "Lowest recorded" : metric.aggregate === "max" ? "Highest recorded" : "Duration-weighted average"}</small>}</td>
            <td>{metric.count ? `${value(metric.min, metric.unit)} – ${value(metric.max, metric.unit)}` : "Not recorded"}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    {!rows.length ? <p>No recorded {labels[sport].toLowerCase()} workouts yet. Connect Apple Health, log an activity or import a file to see available measurements.</p> : <>
      <div className="tk-table-scroll" tabIndex={0} role="region" aria-label={`${labels[sport]} workout measurements table`}>
        <table>
          <thead><tr><th scope="col">Date & source</th><th scope="col">Duration / distance</th><th scope="col">{sport === "bike" ? "Speed" : "Pace"}</th><th scope="col">Average heart rate</th>
            {sport === "swim" ? <><th scope="col">Swim strokes</th><th scope="col">Pool length</th></> : <><th scope="col">Average power</th><th scope="col">Climbing</th></>}<th scope="col">All measurements</th>
          </tr></thead>
          <tbody>{shown.map(row => <tr key={row.workout.id}>
            <td>{row.workout.date}<small>{row.workout.sourceName || "Source not supplied"}{row.workout.source === "manual" && row.workout.sourceName.toLowerCase() !== "manual log" ? " · manual log" : ""}</small></td>
            <td>{value(row.workout.durationMin, "min")}<small>{value(row.workout.distanceKm, "km")}</small></td>
            <td>{row.pace ?? "Not recorded"}</td><td>{value(row.heartRate, "bpm")}</td>
            {sport === "swim" ? <><td>{value(row.strokes, "strokes")}</td><td>{value(row.pool, "m")}{row.manualPool && <small>Entered by you</small>}</td></>
              : <><td>{value(row.power, "W")}</td><td>{value(row.elevation, "m")}{row.manualElevation && <small>Entered by you</small>}</td></>}
            <td><details><summary>View measurements</summary><dl>{workoutMetricKeys.filter(key => workoutMetricDefinitions[key].sports.includes(sport) && row.values[key] !== undefined).map(key => <div key={key}>
              <dt>{workoutMetricLabel(key, sport)}{((key === "elevationM" && row.manualElevation) || (key === "poolLengthM" && row.manualPool)) && " · entered by you"}</dt>
              <dd>{value(row.values[key], workoutMetricDefinitions[key].unit)}</dd>
            </div>)}</dl>{row.workout.rpe !== undefined && <p>Perceived effort: {row.workout.rpe}/10</p>}</details></td>
          </tr>)}</tbody>
        </table>
      </div>
      {pageCount > 1 && <div className="tk-inline" role="group" aria-label="Workout measurement pages">
        <button type="button" disabled={page === 0} onClick={() => setRequestedPage(page - 1)}>Previous 20</button>
        <span>Page {page + 1} of {pageCount} · {rows.length} workouts</span>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => setRequestedPage(page + 1)}>Next 20</button>
      </div>}
    </>}
  </section>;
}
