import { useState } from "react";
import type { Sport, Workout } from "../../types";
import { formatPace } from "../../lib/analytics";
import type { WorkoutDetail } from "./model";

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
  const rows = workouts.filter(workout => workout.sport === sport).map(workout => ({
    workout, ...workoutMeasurements(workout, details[workout.id]),
  }));
  const count = (field: "pace" | "heartRate" | "power" | "elevation" | "strokes" | "pool") => rows.filter(row => row[field] !== undefined).length;
  const pageCount = Math.max(1, Math.ceil(rows.length / 20));
  const page = Math.min(requestedPage, pageCount - 1);
  const shown = rows.slice(page * 20, (page + 1) * 20);
  return <section aria-label={`${labels[sport]} recorded measurements`}>
    <h4>Recorded workout measurements</h4>
    <p>
      {rows.length} included {labels[sport].toLowerCase()} activities · pace/speed {count("pace")}/{rows.length} · average heart rate {count("heartRate")}/{rows.length}
      {sport === "swim" ? ` · strokes ${count("strokes")}/${rows.length} · pool length ${count("pool")}/${rows.length}`
        : ` · average power ${count("power")}/${rows.length} · climbing ${count("elevation")}/${rows.length}`} recorded.
    </p>
    <p className="tiny muted">Pace or speed uses each recording’s total duration and distance. A blank reading means it was not recorded, was not shared by the source, or Health read access is limited. Source averages describe that workout; no fitness test result is inferred. Manual context is labeled separately.</p>
    {!rows.length ? <p>No recorded {labels[sport].toLowerCase()} workouts yet. Connect Apple Health or log/import an activity to see available measurements.</p> : <>
      <div className="tk-table-scroll" tabIndex={0} role="region" aria-label={`${labels[sport]} workout measurements table`}>
        <table>
          <thead><tr><th scope="col">Date & source</th><th scope="col">Duration / distance</th><th scope="col">{sport === "bike" ? "Speed" : "Pace"}</th><th scope="col">Average HR</th>
            {sport === "swim" ? <><th scope="col">Swim strokes</th><th scope="col">Pool length</th></> : <><th scope="col">Average power</th><th scope="col">Climbing</th></>}
          </tr></thead>
          <tbody>{shown.map(row => <tr key={row.workout.id}>
            <td>{row.workout.date}<small>{row.workout.sourceName || "Source not supplied"}{row.workout.source === "manual" ? " · manual log" : ""}</small></td>
            <td>{value(row.workout.durationMin, "min")}<small>{value(row.workout.distanceKm, "km")}</small></td>
            <td>{row.pace ?? "Not recorded"}</td><td>{value(row.heartRate, "bpm")}</td>
            {sport === "swim" ? <><td>{value(row.strokes, "strokes")}</td><td>{value(row.pool, "m")}{row.manualPool && <small>Manual context</small>}</td></>
              : <><td>{value(row.power, "W")}</td><td>{value(row.elevation, "m")}{row.manualElevation && <small>Manual context</small>}</td></>}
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
